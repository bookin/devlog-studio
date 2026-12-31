import { projectId } from "./context.js";
import { getProject } from "./projects.js";
import { madeBy } from "./agents.js";
import type { AgentKind } from "./config.js";
import { ADAPT_SCHEMA, EXAMPLES_SCHEMA, IDEAS_SCHEMA, RESEARCH_SCHEMA, runAgent, SAMPLES_SCHEMA, SOCIAL_PICTURES_SCHEMA, SOCIAL_TEXT_SCHEMA, VOICE_SCHEMA } from "./agent.js";
import { adaptPrompt, examplesPrompt, ideasPrompt, researchPrompt, samplesPrompt, textPicturesPrompt, translatePrompt, voiceBlock, voicePrompt } from "./prompts.js";
import { readSessionTalk, type TalkLine } from "./ingress/sessions.js";
import { fetchPosts } from "./ingress/posts.js";
import { logCost, sessionFacts, sessionsBehind, shortenTexts, writeEvidence, type WriteAgent } from "./pipeline.js";
import { query, tx } from "./db.js";
import { addProposedShots, listShotRequests } from "./shots.js";
import { getSuggestions, getTopics, listMaterials, newId, notFound, projectWrite } from "./store.js";
import { activityContext } from "./ingress/sync.js";
import { normalizeSocial } from "../shared/social.js";
import type { Suggestion } from "../shared/types.js";
import { adaptedSet, awaitsLearning, languageOf, pastedPosts, platformsToFit, type Example, type ExampleSet, type ExampleShape, type OwnText, type PostIdea, type TopicResearch, translationTarget, type Voice, type VoiceSample } from "../shared/writing.js";

type Log = (line: string) => void;
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });
const words = (v: unknown) => (typeof v === "string" ? v.trim() : "");

// ---------- the developer's texts ----------

const rows = async <T>(table: "own_texts" | "example_sets", pid: string) => (await query<{ data: T }>(`SELECT data FROM ${table} WHERE project_id = $1 ORDER BY created_at DESC`, [pid])).map((r) => r.data);
export const listOwnTexts = (pid: string) => rows<OwnText>("own_texts", pid);
export const listExampleSets = (pid: string) => rows<ExampleSet>("example_sets", pid);

/** The given materials that exist, each once, in the given order. */
const knownMaterials = async (pid: string, ids: unknown[]) => { const known = new Set((await listMaterials(pid)).map((m) => m.id)); return [...new Set(ids)].filter((id): id is string => known.has(id as string)); };

export async function addOwnText(pid: string, suggestionId: string, input: unknown, media?: unknown): Promise<OwnText> {
  const text = words(input);
  if (!text) throw bad("The text is empty");
  await getSuggestions(pid, [suggestionId]);
  const now = new Date().toISOString();
  const own: OwnText = { id: newId("text"), createdAt: now, updatedAt: now, suggestionId, text, ...(Array.isArray(media) && media.length ? { materialIds: await knownMaterials(pid, media) } : {}) };
  await projectWrite(pid, (c) => c.query("INSERT INTO own_texts (id, project_id, created_at, data) VALUES ($1, $2, $3, $4)", [own.id, pid, now, own]));
  return own;
}
async function changeOwnText(pid: string, id: string, fn: (t: OwnText) => void): Promise<OwnText> {
  return projectWrite(pid, async (c) => {
    const own = (await c.query<{ data: OwnText }>("SELECT data FROM own_texts WHERE id = $1 AND project_id = $2 FOR UPDATE", [id, pid])).rows[0]?.data;
    if (!own) throw notFound("Text");
    fn(own);
    await c.query("UPDATE own_texts SET data = $2 WHERE id = $1", [id, own]);
    return own;
  });
}
/** Saves the developer's edits: of the text itself, or of its versions for the platforms. */
export async function editOwnText(pid: string, id: string, body: { text?: unknown; set?: unknown; materialIds?: unknown }): Promise<OwnText> {
  const materialIds = Array.isArray(body.materialIds) ? await knownMaterials(pid, body.materialIds) : undefined;
  return changeOwnText(pid, id, (own) => {
    if (body.text !== undefined) {
      const text = words(body.text);
      if (!text) throw bad("The text is empty");
      own.text = text;
      own.updatedAt = new Date().toISOString();
    }
    if (materialIds) own.materialIds = materialIds;
    if (body.set !== undefined) {
      if (!own.adapted) throw bad("Fit the text to the platforms first");
      own.adapted.set = normalizeSocial({ ru: body.set }).ru;
    }
  });
}
async function drop(table: "own_texts" | "example_sets", pid: string, id: string) {
  await projectWrite(pid, async (c) => { if (!(await c.query(`DELETE FROM ${table} WHERE id = $1 AND project_id = $2`, [id, pid])).rowCount) throw notFound("Text"); });
}
/** Deletes a post. Its translation stays as a post of its own and keeps the pictures. */
export async function deleteOwnText(pid: string, id: string) {
  const all = await listOwnTexts(pid);
  const media = all.find((t) => t.id === id)?.materialIds, translation = all.find((t) => t.translation?.of === id);
  if (media?.length && translation) await changeOwnText(pid, translation.id, (t) => { t.materialIds = media; });
  await drop("own_texts", pid, id);
}

/** Has the agent propose pictures for one post, going by its text. They become open requests. */
export async function proposeTextPictures(id: string, log: Log, agent?: AgentKind, write: WriteAgent = runAgent) {
  const pid = projectId();
  const own = (await listOwnTexts(pid)).find((t) => t.id === id);
  if (!own) throw notFound("Text");
  const topics = await getTopics(pid, [own.suggestionId]);
  const ids = new Set([...(own.materialIds ?? []), ...topics.flatMap((t) => t.materialIds)]);
  const have = (await listMaterials(pid)).filter((m) => ids.has(m.id)).map((m) => `${m.kind}: ${m.title} (${m.date})`);
  const requested = (await listShotRequests(pid)).filter((r) => r.textId === id).map((r) => r.title);
  const { output, costUsd } = await write<{ requests: unknown[] }>({ prompt: textPicturesPrompt(own.text, topics, have, requested, (await researchOn(pid, own.suggestionId))?.facts.keepOut), schema: SOCIAL_PICTURES_SCHEMA, agent, log });
  logCost(log, costUsd);
  // Only a carousel plan numbers its pictures.
  if (!(await addProposedShots(id, output.requests.map((r) => ({ ...(r as object), slide: 0 })), log, "social", true))) log("No new shots needed.");
}
export const deleteExampleSet = (pid: string, id: string) => drop("example_sets", pid, id);

// ---------- research ----------

export const listResearch = (pid: string) => query<{ data: TopicResearch }>("SELECT data FROM topic_research WHERE project_id = $1", [pid]).then((found) => found.map((r) => r.data));
const researchOn = async (pid: string, suggestionId: string) => (await listResearch(pid)).find((r) => r.suggestionId === suggestionId);

const TALK_BUDGET = 400_000;
/** Words that place a message in a topic: its files, commits and the longer words of its title, without endings. */
export function topicKeys(s: Pick<Suggestion, "title" | "sources">): string[] {
  const files = s.sources.files.map((f) => f.split("/").pop()!.replace(/\.[^.]+$/, "")).filter((n) => n.length > 4);
  const commits = s.sources.commits.map((c) => c.split(":").pop()!.slice(0, 7));
  const title = (s.title.match(/[\p{L}\p{N}]{6,}/gu) ?? []).map((w) => w.slice(0, Math.max(5, w.length - 3)));
  return [...new Set([...files, ...commits, ...title].map((k) => k.toLowerCase()))];
}
/**
 * The part of the conversations worth reading for a topic: the sessions linked to it, and from other sessions only the
 * messages that name it, with their neighbours. Over the budget, linked sessions are cut down the same way.
 */
export function relevantTalk(talk: TalkLine[], linked: Set<string>, keys: string[], budget = TALK_BUDGET): TalkLine[] {
  const near = new Set<number>();
  const bySession = new Map<string, number[]>();
  talk.forEach((l, i) => { const list = bySession.get(l.recordId) ?? []; list.push(i); bySession.set(l.recordId, list); });
  for (const list of bySession.values()) list.forEach((at, k) => {
    const text = talk[at].text.toLowerCase();
    if (keys.some((key) => text.includes(key))) for (const n of [list[k - 1], at, list[k + 1]]) if (n !== undefined) near.add(n);
  });
  const size = (lines: TalkLine[]) => lines.reduce((sum, l) => sum + l.text.length, 0);
  const wide = talk.filter((l, i) => linked.has(l.recordId) || near.has(i));
  if (size(wide) <= budget) return wide;
  // The linked sessions' hits come first, then the newest of the rest.
  const hits = talk.filter((_, i) => near.has(i)).sort((a, b) => Number(linked.has(b.recordId)) - Number(linked.has(a.recordId)) || b.at.localeCompare(a.at));
  let left = budget;
  return hits.filter((l) => l.text.length <= left && ((left -= l.text.length), true)).sort((a, b) => a.at.localeCompare(b.at));
}

/** Has the agent collect the facts behind a topic and propose posts. A new run replaces the last one and keeps the developer's notes. */
export async function researchTopic(suggestionId: string, log: Log, agent?: AgentKind, write: WriteAgent = runAgent, readTalk = readSessionTalk, focus = "") {
  const pid = projectId();
  const sugs = await getTopics(pid, [suggestionId]);
  const sessions = await sessionsBehind(sugs);
  const settings = getProject().settings;
  const terms = (settings.activitySources ?? []).flatMap((s) => s.redactTerms ?? []);
  const talk = sessions.length ? relevantTalk(await readTalk(settings, sessions, terms), new Set(sugs.flatMap((s) => s.sources.sessions ?? [])), topicKeys(sugs[0])) : [];
  log(`${sessions.length} session day(s), ${talk.length} message(s) about this topic.`);
  const evidence = sessions.length ? writeEvidence(newId("run"), { sessions: sessions.map(sessionFacts), talk: talk.map((l) => `${l.at} ${l.who}: ${l.text}`) }) : undefined;
  // What the single topics of a set hold already doesn't have to be looked up again.
  const done = sugs[0].parts?.length ? (await listResearch(pid)).filter((r) => sugs[0].parts!.includes(r.suggestionId)) : [];
  const parts = (await getSuggestions(pid, done.map((r) => r.suggestionId))).map((s, i) => ({ title: s.title, research: done[i] }));
  const { output, costUsd, ...run } = await write<Pick<TopicResearch, "facts" | "ideas">>({
    prompt: researchPrompt(sugs, await activityContext(pid, { suggestionIds: [suggestionId] }), evidence, (await researchOn(pid, suggestionId))?.notes, focus, parts),
    schema: RESEARCH_SCHEMA, agent, log,
  });
  logCost(log, costUsd);
  const ideas = output.ideas.filter((i) => words(i.title));
  if (!ideas.length) throw new Error("The agent returned no post ideas");
  await projectWrite(pid, async (c) => {
    // The notes can change while the agent works.
    const notes = (await c.query<{ data: TopicResearch }>("SELECT data FROM topic_research WHERE suggestion_id = $1 FOR UPDATE", [suggestionId])).rows[0]?.data.notes;
    const research: TopicResearch = { suggestionId, writtenAt: new Date().toISOString(), facts: output.facts, ideas, by: madeBy(run.agent, run.model), ...(notes ? { notes } : {}) };
    await c.query("INSERT INTO topic_research (suggestion_id, project_id, created_at, data) VALUES ($1, $2, $3, $4) ON CONFLICT (suggestion_id) DO UPDATE SET created_at = EXCLUDED.created_at, data = EXCLUDED.data", [suggestionId, pid, research.writtenAt, research]);
  });
  log(`${output.facts.numbers.length} figure(s) and ${ideas.length} post idea(s) found.`);
}
/** Has the agent propose more posts from the facts, without reading the work again. New ideas come first, and earlier ones stay. */
export async function suggestIdeas(suggestionId: string, focus: string, log: Log, agent?: AgentKind, write: WriteAgent = runAgent) {
  const pid = projectId();
  const sugs = await getTopics(pid, [suggestionId]);
  const research = await researchOn(pid, suggestionId);
  if (!research) throw bad("Collect the facts first");
  const { output, costUsd } = await write<{ ideas: PostIdea[] }>({ prompt: ideasPrompt(sugs, research, getProject().settings.workingLanguage ?? "en", focus), schema: IDEAS_SCHEMA, agent, log });
  logCost(log, costUsd);
  let added = 0;
  await projectWrite(pid, async (c) => {
    const current = (await c.query<{ data: TopicResearch }>("SELECT data FROM topic_research WHERE suggestion_id = $1 AND project_id = $2 FOR UPDATE", [suggestionId, pid])).rows[0]?.data;
    if (!current) throw notFound("Research");
    // Examples find their idea by its title.
    const titles = new Set(current.ideas.map((i) => i.title));
    const fresh = output.ideas.filter((i) => words(i.title) && !titles.has(i.title) && titles.add(i.title));
    added = fresh.length;
    await c.query("UPDATE topic_research SET data = $2 WHERE suggestion_id = $1", [suggestionId, { ...current, ideas: [...fresh, ...current.ideas] }]);
  });
  if (!added) throw new Error("The agent returned no new ideas");
  log(`${added} new post idea(s).`);
}
export async function editResearchNotes(pid: string, suggestionId: string, notes: unknown) {
  await projectWrite(pid, async (c) => {
    const done = await c.query("UPDATE topic_research SET data = jsonb_set(data, '{notes}', to_jsonb($3::text)) WHERE suggestion_id = $1 AND project_id = $2", [suggestionId, pid, words(notes)]);
    if (!done.rowCount) throw notFound("Research");
  });
}

// ---------- examples ----------

/** Has the agent write example posts about a topic, or about one of its ideas. Earlier sets stay. After research, the run reads no files. */
export async function writeExamples(suggestionId: string, shape: ExampleShape, log: Log, agent?: AgentKind, write: WriteAgent = runAgent, options: { idea?: string; voice?: boolean; focus?: string } = {}) {
  const pid = projectId();
  const sugs = await getTopics(pid, [suggestionId]);
  const research = await researchOn(pid, suggestionId);
  const idea = options.idea ? research?.ideas.find((i) => i.title === options.idea) : undefined;
  if (options.idea && !idea) throw bad("This idea is no longer in the topic");
  const voice = options.voice ? voiceBlock(await getVoiceProfile(), await listSamples()) : "";
  const sessions = research ? [] : await sessionsBehind(sugs);
  const earlier = (await listExampleSets(pid)).filter((s) => s.suggestionId === suggestionId).flatMap((s) => s.examples.map((e) => e.angle));
  const evidence = sessions.length ? writeEvidence(newId("run"), { sessions: sessions.map(sessionFacts) }) : undefined;
  const { output, costUsd, ...run } = await write<{ examples: Example[] }>({
    prompt: examplesPrompt(sugs, research ? "" : await activityContext(pid, { suggestionIds: [suggestionId] }), shape, getProject().settings.workingLanguage ?? "en", earlier, evidence, { research, idea, voice, focus: options.focus }),
    schema: EXAMPLES_SCHEMA, agent, log,
  });
  logCost(log, costUsd);
  const examples = output.examples.map((e) => ({ angle: words(e.angle), text: words(e.text) })).filter((e) => e.text);
  if (!examples.length) throw new Error("The agent returned no examples");
  const set: ExampleSet = { id: newId("examples"), createdAt: new Date().toISOString(), suggestionId, shape, examples, by: madeBy(run.agent, run.model), ...(idea ? { idea: idea.title } : {}), ...(options.focus ? { focus: options.focus } : {}) };
  await projectWrite(pid, (c) => c.query("INSERT INTO example_sets (id, project_id, created_at, data) VALUES ($1, $2, $3, $4)", [set.id, pid, set.createdAt, set]));
  log(`${examples.length} example(s) written.`);
}

// ---------- fitting a text to the platforms ----------

/** Makes a version of the developer's text for each platform. Only platforms it is too long for need an agent. */
export async function adaptOwnText(id: string, log: Log, agent?: AgentKind, write: WriteAgent = runAgent) {
  const pid = projectId();
  const own = (await listOwnTexts(pid)).find((t) => t.id === id);
  if (!own) throw notFound("Text");
  const long = platformsToFit(own.text);
  let set = adaptedSet(own.text);
  if (long.length) {
    const { output, costUsd } = await write<Record<string, unknown>>({ prompt: adaptPrompt(own.text, long), schema: ADAPT_SCHEMA(long), agent, log });
    logCost(log, costUsd);
    const lang = languageOf(own.text);
    const texts = normalizeSocial({ [lang]: adaptedSet(own.text, output) });
    await shortenTexts(texts, log, agent, write);
    set = texts[lang];
  } else log("The text fits every platform as it is. No agent needed.");
  await changeOwnText(pid, id, (t) => { t.adapted = { writtenAt: new Date().toISOString(), from: own.text, set }; });
  log("Versions for the platforms are ready.");
}

/** Writes the developer's post in the other language, as a text of its own. Translating again replaces that text. */
export async function translateOwnText(id: string, log: Log, agent?: AgentKind, write: WriteAgent = runAgent) {
  const pid = projectId();
  const own = (await listOwnTexts(pid)).find((t) => t.id === id);
  if (!own) throw notFound("Text");
  if (own.translation) throw bad("This is a translation already. Translate the original post.");
  const { output, costUsd, ...run } = await write<{ text: string }>({ prompt: translatePrompt(own.text, translationTarget(own.text)), schema: SOCIAL_TEXT_SCHEMA, agent, log });
  logCost(log, costUsd);
  const text = words(output.text);
  if (!text) throw new Error("The agent returned no translation");
  const translation = { of: own.id, from: own.text, by: madeBy(run.agent, run.model) };
  const before = (await listOwnTexts(pid)).find((t) => t.translation?.of === own.id);
  if (before) await changeOwnText(pid, before.id, (t) => { t.text = text; t.translation = translation; t.updatedAt = new Date().toISOString(); });
  else {
    const added = await addOwnText(pid, own.suggestionId, text);
    await changeOwnText(pid, added.id, (t) => { t.translation = translation; });
  }
  log("Translation ready.");
}

// ---------- voice ----------

const VOICE = "voice";
export const getVoiceProfile = async () => (await query<{ value: Voice }>("SELECT value FROM settings WHERE key = $1", [VOICE]))[0]?.value;
/** The developer's texts of every project, because the voice is one person's. A translation is the agent's wording. */
const allOwnTexts = async () => (await query<{ data: OwnText }>("SELECT data FROM own_texts ORDER BY created_at DESC")).map((r) => r.data).filter((t) => !t.translation);
export async function voiceOverview() {
  const texts = await allOwnTexts();
  return {
    voice: (await getVoiceProfile()) ?? null,
    samples: await listSamples(),
    waiting: texts.filter(awaitsLearning).length,
    texts: texts.map((t) => ({ id: t.id, styleId: t.styleId, text: t.text, createdAt: t.createdAt })),
  };
}

interface RawVoice {
  common: string[];
  styles: Array<{ id: string; name: string; description: string; habits: string[] }>;
  texts: Array<{ textId: string; style: string }>;
}
/** Sorts the developer's new texts into styles and brings the voice up to date, in one agent run. `all` starts it over from every text. */
export async function learnVoice(all: boolean, log: Log, agent?: AgentKind, write: WriteAgent = runAgent) {
  const before = all ? undefined : await getVoiceProfile();
  const texts = (await allOwnTexts()).filter((t) => all || awaitsLearning(t));
  if (!texts.length) { log("No new texts to learn from."); return; }
  const { output, costUsd } = await write<RawVoice>({ prompt: voicePrompt(texts, before), schema: VOICE_SCHEMA, agent, log });
  logCost(log, costUsd);
  const clean = (list: string[]) => list.map(words).filter(Boolean);
  const known = new Set(before?.styles.map((s) => s.id));
  const styles = output.styles.filter((s) => words(s.name)).map((s) => ({ id: known.delete(s.id) ? s.id : newId("style"), name: words(s.name), description: words(s.description), habits: clean(s.habits) }));
  // A style the agent left out still has texts filed under it.
  styles.push(...(before?.styles ?? []).filter((s) => known.has(s.id)));
  if (!styles.length) throw new Error("The agent returned no styles");
  const byName = new Map(styles.map((s) => [s.name.toLowerCase(), s.id]));
  const voice: Voice = { learnedAt: new Date().toISOString(), common: clean(output.common), styles };
  let filed = 0;
  await tx(async (c) => {
    await c.query("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [VOICE, voice]);
    for (const text of texts) {
      const styleId = byName.get(words(output.texts.find((t) => t.textId === text.id)?.style).toLowerCase());
      if (!styleId) continue;
      const current = (await c.query<{ data: OwnText }>("SELECT data FROM own_texts WHERE id = $1 FOR UPDATE", [text.id])).rows[0]?.data;
      if (!current) continue;
      await c.query("UPDATE own_texts SET data = $2 WHERE id = $1", [text.id, { ...current, styleId, learnedFrom: text.text }]);
      filed++;
    }
  });
  log(`${filed} text(s) sorted into ${styles.length} style(s).`);
}

// ---------- samples: other people's posts the developer likes ----------

export const listSamples = async () => (await query<{ data: VoiceSample }>("SELECT data FROM voice_samples ORDER BY created_at DESC")).map((r) => r.data);

const MAX_POSTS = 20;
const MAX_POST_LENGTH = 6000;
/** Adds posts from a link, or pasted ones. Pasted text wins, and the link then only says where it is from. */
export async function addSample(input: { url?: unknown; text?: unknown; note?: unknown }, load = fetchPosts): Promise<VoiceSample> {
  const url = words(input.url), pasted = pastedPosts(words(input.text));
  if (!url && !pasted.length) throw bad("Add a link or paste a post");
  const found = pasted.length ? { title: "", posts: pasted } : await load(url);
  const posts = found.posts.slice(0, MAX_POSTS).map((p) => p.slice(0, MAX_POST_LENGTH));
  const sample: VoiceSample = { id: newId("sample"), createdAt: new Date().toISOString(), ...(url ? { url } : {}), title: found.title || url.replace(/^https?:\/\/(www\.)?/, "") || posts[0].split("\n")[0].slice(0, 70), note: words(input.note), posts };
  await query("INSERT INTO voice_samples (id, created_at, data) VALUES ($1, $2, $3)", [sample.id, sample.createdAt, sample]);
  return sample;
}
export async function deleteSample(id: string) {
  if (!(await query("DELETE FROM voice_samples WHERE id = $1 RETURNING id", [id])).length) throw notFound("Example");
}
/** Works out what makes the new samples work, in one agent run. */
export async function readSamples(log: Log, agent?: AgentKind, write: WriteAgent = runAgent) {
  const waiting = (await listSamples()).filter((s) => !s.analysis);
  if (!waiting.length) { log("No new examples to read."); return; }
  const { output, costUsd } = await write<{ samples: Array<{ id: string; summary: string; habits: string[] }> }>({ prompt: samplesPrompt(waiting), schema: SAMPLES_SCHEMA, agent, log });
  logCost(log, costUsd);
  let read = 0;
  for (const s of waiting) {
    const found = output.samples.find((o) => o.id === s.id);
    if (!found || !words(found.summary)) continue;
    await query("UPDATE voice_samples SET data = $2 WHERE id = $1", [s.id, { ...s, analysis: { readAt: new Date().toISOString(), summary: words(found.summary), habits: found.habits.map(words).filter(Boolean) } }]);
    read++;
  }
  log(`${read} example(s) read.`);
}
