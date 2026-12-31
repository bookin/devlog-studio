import { readShotFields, SHOT_KIND_LABEL, usedFor, type ShotFields, type ShotRequest, type ShotStatus, type ShotUse } from "../shared/shots.js";
import type { Post, Suggestion } from "../shared/types.js";
import { config, type AgentKind } from "./config.js";
import { projectId } from "./context.js";
import { runAgent, SHOT_REQUESTS_SCHEMA, SOCIAL_PICTURES_SCHEMA } from "./agent.js";
import { activeSources, commitRef, commitsByHash } from "./discovery.js";
import { getProject } from "./projects.js";
import { shotRequestsPrompt, socialPicturesPrompt } from "./prompts.js";
import { getTopics, getValue, listMaterials, loadPost, newId, notFound, updateValue } from "./store.js";

const KEY = "shotRequests";
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });
const change = (pid: string, fn: (list: ShotRequest[]) => ShotRequest[]) => updateValue<ShotRequest[]>(pid, KEY, (list = []) => fn(list));

/** Requests of the project, newest first. Materials deleted since are left out. */
export async function listShotRequests(pid: string): Promise<ShotRequest[]> {
  const list = (await getValue<ShotRequest[]>(pid, KEY)) ?? [];
  if (!list.length) return [];
  const known = new Set((await listMaterials(pid)).map((m) => m.id));
  return list.map((r) => ({ ...r, materialIds: r.materialIds.filter((id) => known.has(id)) }));
}
export async function getShotRequest(pid: string, id: string) {
  const found = (await listShotRequests(pid)).find((r) => r.id === id);
  if (!found) throw notFound("Shot request");
  return found;
}

/** The full reference of a commit in one of the project's sources. A bare hash is looked up in the primary source. */
async function resolveCommit(ref: string): Promise<string> {
  const full = ref.includes(":") ? ref : `${getProject().settings.primarySourceId}:${ref}`;
  const [commit] = await commitsByHash([full]);
  if (!commit) throw new Error("Commit not found");
  return commitRef(commit);
}
async function withCommits(fields: ShotFields): Promise<ShotFields> {
  const out = { ...fields };
  for (const side of ["before", "after"] as const) {
    if (!out[side]) continue;
    try { out[side] = await resolveCommit(out[side]); } catch { throw bad(`No commit ${out[side]} in this project's sources`); }
  }
  if (out.kind === "beforeAfter" && !out.before) throw bad("Give the commit that shows the state before");
  return out;
}

export async function addShotRequest(pid: string, raw: unknown, postId?: string, textId?: string): Promise<ShotRequest> {
  const fields = readShotFields(raw);
  if (!fields) throw bad("Give a title and say what to show");
  if (postId) await loadPost(pid, postId);
  const request: ShotRequest = { ...(await withCommits(fields)), id: newId("shot"), createdAt: new Date().toISOString(), ...(postId ? { postId } : {}), ...(textId ? { textId } : {}), status: "open", materialIds: [] };
  await change(pid, (list) => [request, ...list]);
  return request;
}

export async function updateShotRequest(pid: string, id: string, patch: { status?: unknown; note?: unknown; materialIds?: string[] }): Promise<ShotRequest> {
  let next: ShotRequest | undefined;
  await change(pid, (list) => list.map((r) => {
    if (r.id !== id) return r;
    const status = (["open", "done", "dismissed"] as ShotStatus[]).find((s) => s === patch.status) ?? r.status;
    next = {
      ...r, status,
      ...(typeof patch.note === "string" ? { note: patch.note.trim() || undefined } : {}),
      materialIds: [...new Set([...r.materialIds, ...(patch.materialIds ?? [])])],
    };
    return next;
  }));
  if (!next) throw notFound("Shot request");
  return next;
}

/** Removes a request. Its materials stay. */
export async function deleteShotRequest(pid: string, id: string) {
  await getShotRequest(pid, id);
  await change(pid, (list) => list.filter((r) => r.id !== id));
}

/** Asks the agent what the video or the social posts of a post still need, and stores them as open requests. */
export async function proposeShotRequests(epId: string, log: (line: string) => void, agent?: AgentKind, write: typeof runAgent = runAgent, use: ShotUse = "video") {
  const pid = projectId();
  const ep = await loadPost(pid, epId);
  const topics = await getTopics(pid, ep.suggestionIds);
  const { have, requested } = await postPictures(ep, topics, use);
  const social = use === "social";
  const { output, costUsd } = await write<{ requests: unknown[] }>({ prompt: (social ? socialPicturesPrompt : shotRequestsPrompt)(ep, topics, have, requested), schema: social ? SOCIAL_PICTURES_SCHEMA : SHOT_REQUESTS_SCHEMA, agent, log });
  if (costUsd) log(`API-equivalent cost $${costUsd.toFixed(2)}`);
  const added = await addProposedShots(epId, output.requests, log, use);
  if (!added) log("No new shots needed.");
}

/** A picture for a slide that nobody made yet. It belongs to one carousel plan and goes when the texts are rewritten. */
const planned = (r: ShotRequest) => usedFor(r, "social") && !!r.slide && !r.materialIds.length;

/** Dismisses the pictures planned for the slides of an earlier carousel. They can be reopened. */
export async function dropPlannedSlides(epId: string) {
  await change(projectId(), (list) => list.map((r) => (r.postId === epId && r.status === "open" && planned(r) ? { ...r, status: "dismissed" } : r)));
}

/** What a post has to show already, and what was asked for before. A new carousel plan replaces the slides of the old one. */
export async function postPictures(ep: Post, topics: Suggestion[], use: ShotUse, newPlan = false) {
  const pid = projectId();
  const ids = new Set([...ep.materialIds, ...topics.flatMap((s) => s.materialIds)]);
  return {
    have: (await listMaterials(pid)).filter((m) => ids.has(m.id)).map((m) => `${m.kind}: ${m.title} (${m.date})`),
    requested: (await listShotRequests(pid)).filter((r) => r.postId === ep.id && usedFor(r, use) && !(newPlan && planned(r))).map((r) => `${r.slide ? `slide ${r.slide}: ` : ""}${r.title}`),
  };
}

/** Stores the requests an agent proposes for a post, or with `own` for one of the developer's own posts. One that can't be used or repeats a title is left out. */
export async function addProposedShots(epId: string, requests: unknown[], log: (line: string) => void, use: ShotUse = "video", own = false) {
  const pid = projectId();
  const titles = new Set((await listShotRequests(pid)).filter((r) => (own ? r.textId : r.postId) === epId && usedFor(r, use) && !(r.status === "dismissed" && planned(r))).map((r) => r.title.toLowerCase()));
  let added = 0;
  // The newest request comes first, so the most telling one is added last.
  for (const item of [...requests].reverse()) {
    const raw = { ...(item as object), use };
    const title = readShotFields(raw)?.title.toLowerCase();
    if (title && titles.has(title)) continue;
    try { await (own ? addShotRequest(pid, raw, undefined, epId) : addShotRequest(pid, raw, epId)); added++; if (title) titles.add(title); } catch (err) { log(`Left out one request: ${(err as Error).message}`); }
  }
  if (added) log(`${added} shot request(s) added.`);
  return added;
}

const pathOf = (ref: string) => {
  const [sourceId, hash] = ref.split(":");
  const source = activeSources().find((s) => s.id === sourceId);
  return `commit ${hash}${source ? ` of ${source.path}` : ""}`;
};

/** The request as a task for a coding agent with access to the project on this computer. */
export async function shotTask(pid: string, id: string): Promise<string> {
  const r = await getShotRequest(pid, id);
  const project = getProject(pid);
  const base = `http://localhost:${config().port}/api/projects/${pid}`;
  const after = r.after ? pathOf(r.after) : "the current state of the project";
  return `Capture this shot of ${project.settings.name} for Devlog Studio.

${SHOT_KIND_LABEL[r.kind]}: ${r.title}
${r.instructions}
${r.kind === "beforeAfter" ? `Before: ${pathOf(r.before!)}\nAfter: ${after}` : `Show: ${after}`}
Working copies: ${activeSources().map((s) => s.path).join(", ")}

Rules:
- Don't change the working copies: no checkout, stash or worktree there. Take an older state with "git archive <commit>" into a temporary folder outside the project, run it from there, and delete the folder afterwards.
- Don't open or copy files with secrets (.env, keys, certificates). Use test data, and keep names, addresses and other private data out of the picture.
- ${r.kind === "beforeAfter" ? "Make both pictures the same way: same screen size, same place in the app, same data. Only the change may differ." : "Show the real project. Don't stage something it can't do."}
${project.settings.workingLanguage === "ru" ? "- Write the titles, annotations and the note in Russian.\n" : ""}${r.use === "social" ? "- The picture is for a social feed, seen on a phone. Hand in a still picture, vertical 4:5, at least 1080 px wide. Crop to the part that matters rather than shrinking a whole page, add no text or frames, and never stretch it.\n" : ""}- Look at every capture before you hand it in. If the shot can't be made honestly, say why instead of making something up.
- Stop the servers you started.

Hand in each file on its own, with the day its state is from:
curl -F "date=YYYY-MM-DD" -F "title=${r.kind === "beforeAfter" ? "Before: …" : "…"}" -F "annotation=What it shows and how it was made" -F "group=${r.title.replace(/["`$\\]/g, "")}" -F "file=@/path/to/file.png" "${base}/materials?shotRequestId=${r.id}"

When every file is in, close the request:
curl -X PATCH -H "Content-Type: application/json" -d '{"status":"done","note":"How it was made"}' "${base}/shot-requests/${r.id}"
If it can't be made, send only the note with the reason and leave the status out.`;
}
