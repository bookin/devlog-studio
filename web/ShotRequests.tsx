import React, { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SHOT_KIND_LABEL, SHOT_KINDS, SOCIAL_SHOT_KINDS, usedFor, type ShotKind, type ShotRequest, type ShotStatus, type ShotUse } from "../shared/shots";
import type { Material } from "../shared/types";
import { api, mediaUrl } from "./api";
import { JOB_FINISHED } from "./JobDock";
import { MaterialThumb, UploadForm } from "./Materials";

const BLANK = { kind: "beforeAfter" as ShotKind, title: "", instructions: "", before: "", after: "" };

function RequestForm({ postId, textId, use, onDone, onCancel }: { postId?: string; textId?: string; use?: ShotUse; onDone: () => void; onCancel: () => void }) {
  const [form, setForm] = useState(use === "social" ? { ...BLANK, kind: "image" as ShotKind } : BLANK);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true); setErr("");
    try { await api("/api/shot-requests", "POST", { ...form, postId, textId, use }); onDone(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="materials-box">
      <label>{use === "social" ? "Picture" : "Shot"}
        <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ShotKind })}>
          {(use === "social" ? SOCIAL_SHOT_KINDS : SHOT_KINDS).map((k) => <option key={k} value={k}>{SHOT_KIND_LABEL[k]}</option>)}
        </select>
      </label>
      <label>Title<input value={form.title} placeholder="The settings page on a phone" onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
      <label>What to show<textarea rows={3} value={form.instructions} placeholder="Which page or screen, its size, and what must be visible" onChange={(e) => setForm({ ...form, instructions: e.target.value })} /></label>
      {form.kind === "illustration" ? <p className="muted small">Describe the scene, not a screen: Codex draws it, and it is marked as generated.</p> : null}
      {form.kind === "beforeAfter" ? <label>Commit before the change<input value={form.before} placeholder="a1b2c3d" onChange={(e) => setForm({ ...form, before: e.target.value })} /></label> : null}
      {form.kind === "illustration" ? null : <label>{form.kind === "beforeAfter" ? "Commit after the change" : "Commit"} (optional)<input value={form.after} placeholder="Current state" onChange={(e) => setForm({ ...form, after: e.target.value })} /><span className="field-hint">A hash from the primary source, or sourceId:hash for another one.</span></label>}
      {err ? <div className="error">{err}</div> : null}
      <div className="row">
        <Button disabled={busy || !form.title.trim() || !form.instructions.trim() || (form.kind === "beforeAfter" && !form.before.trim())} onClick={add}>Add request</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

type RunFn = (url: string, body?: object) => Promise<void>;

function RequestCard({ r, materials, reload, onUploaded, run, busy }: { r: ShotRequest; materials: Material[]; reload: () => void; onUploaded: () => void; run?: RunFn; busy?: boolean }) {
  const [note, setNote] = useState("");
  const [task, setTask] = useState("");
  const [uploading, setUploading] = useState(false);
  const act = async (work: () => Promise<unknown>) => { setNote(""); try { await work(); reload(); } catch (e) { setNote((e as Error).message); } };
  const setStatus = (status: ShotStatus) => act(() => api(`/api/shot-requests/${r.id}`, "PATCH", { status }));
  const copyTask = async () => {
    try {
      const { task } = await api<{ task: string }>(`/api/shot-requests/${r.id}/task`);
      try { await navigator.clipboard.writeText(task); setNote("Copied. Paste it into a session of your coding agent."); } catch { setTask(task); }
    } catch (e) { setNote((e as Error).message); }
  };
  const got = r.materialIds.flatMap((id) => materials.filter((m) => m.id === id));
  const commit = (ref?: string) => ref?.split(":")[1]?.slice(0, 7);
  return (
    <div className="materials-box shot-request">
      <div><b>{r.title}</b> <span className="muted small">{[r.use === "social" ? (r.slide ? `Slide ${r.slide}` : "For the posts") : "", SHOT_KIND_LABEL[r.kind], r.before ? `${commit(r.before)} → ${commit(r.after) ?? "now"}` : commit(r.after), r.status === "open" ? "" : r.status === "done" ? "done" : "dismissed"].filter(Boolean).join(" · ")}</span></div>
      <p className="small">{r.instructions}</p>
      {r.note ? <p className="muted small">Note: {r.note}</p> : null}
      {got.length ? <div className="mgrid small">{got.map((m) => <MaterialThumb key={m.id} m={m} onClick={() => window.open(mediaUrl(m.key), "_blank")} />)}</div> : null}
      <div className="row">
        {r.status === "open" ? (
          <>
            {r.kind === "illustration"
              ? <Button variant="outline" size="sm" disabled={busy} title="Codex draws it, whichever agent writes the texts" onClick={() => void act(() => (run ? run(`/api/shot-requests/${r.id}/generate`) : api(`/api/shot-requests/${r.id}/generate`, "POST")))}>Generate with Codex</Button>
              : <Button variant="outline" size="sm" onClick={copyTask}>Copy task for agent</Button>}
            <Button variant="outline" size="sm" onClick={() => setUploading(!uploading)}>Add files myself</Button>
            <Button variant="ghost" size="sm" onClick={() => setStatus("done")}>Mark done</Button>
            <Button variant="ghost" size="sm" onClick={() => setStatus("dismissed")}>Dismiss</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={() => setStatus("open")}>Reopen</Button>
            <Button variant="ghost" size="sm" onClick={() => { if (confirm("Delete this request? Its materials stay.")) void act(() => api(`/api/shot-requests/${r.id}`, "DELETE")); }}>Delete</Button>
          </>
        )}
        <span className="muted small" role="status">{note}</span>
      </div>
      {task ? <textarea readOnly rows={8} value={task} aria-label="Task for the agent" onFocus={(e) => e.target.select()} /> : null}
      {uploading && r.status === "open" ? <UploadForm compact attach={{ shotRequestId: r.id }} onDone={() => { setUploading(false); reload(); onUploaded(); }} /> : null}
    </div>
  );
}

/** Pictures to make: for the video or the social posts of one post, for one of the developer's own posts, or for the whole project when none is given. */
export function ShotRequests({ postId, textId, use, materials, onPropose, run, busy, onUploaded, picker }: { /** Chooses who suggests, next to the button that starts it. */ picker?: React.ReactNode; postId?: string; textId?: string; use?: ShotUse; materials: Material[]; onPropose?: () => void; run?: RunFn; busy?: boolean; onUploaded: () => void }) {
  const [list, setList] = useState<ShotRequest[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState("");
  const load = useCallback(() => { api<ShotRequest[]>("/api/shot-requests").then((all) => { setList(all.filter((r) => (!postId || r.postId === postId) && (!textId || r.textId === textId) && (!use || usedFor(r, use)))); setErr(""); }, (e) => setErr((e as Error).message)); }, [postId, textId, use]);
  useEffect(() => {
    load();
    // An agent hands files in from outside the app, so coming back to the page refreshes it.
    addEventListener(JOB_FINISHED, load);
    addEventListener("focus", load);
    return () => { removeEventListener(JOB_FINISHED, load); removeEventListener("focus", load); };
  }, [load]);
  const open = list?.filter((r) => r.status === "open") ?? [], closed = list?.filter((r) => r.status !== "open") ?? [];
  if (use === "social") open.sort((a, b) => (a.slide ?? 0) - (b.slide ?? 0));
  const card = (r: ShotRequest) => <RequestCard key={r.id} r={r} materials={materials} reload={load} onUploaded={onUploaded} run={run} busy={busy} />;
  return (
    <>
      <p className="muted small">{textId ? "The agent reads your text and suggests what to show with it. Your coding agent then makes a screenshot, and Codex draws an illustration right here." : use === "social" ? "One picture for the posts, or one for each slide of the carousel, vertical 4:5. For a screenshot, copy the request as a task for your coding agent: it hands the picture in here. Codex draws an illustration right here." : "Pictures and videos still to make. For a capture of the project, copy the request as a task for your coding agent: it makes the shot and hands it in here as a material. Codex draws an illustration right here."}</p>
      <div className="row">
        {onPropose ? <Button variant={textId ? "default" : "outline"} disabled={busy} onClick={onPropose}>{use === "social" ? "Suggest pictures" : "Suggest shots"}</Button> : null}
        {picker}
        <Button variant={textId ? "ghost" : "outline"} onClick={() => setAdding(!adding)}>New request</Button>
      </div>
      {err ? <div className="error">{err}</div> : null}
      {adding ? <RequestForm postId={postId} textId={textId} use={use} onDone={() => { setAdding(false); load(); }} onCancel={() => setAdding(false)} /> : null}
      {open.map(card)}
      {list && !open.length && !adding && !textId ? <p className="muted small">No open requests.</p> : null}
      {closed.length ? <details><summary>Done and dismissed ({closed.length})</summary>{closed.map(card)}</details> : null}
    </>
  );
}
