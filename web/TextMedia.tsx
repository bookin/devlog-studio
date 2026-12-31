import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { mediaUrl, useJob } from "./api";
import { AgentPicker } from "./AgentPicker";
import { MaterialAttach, MaterialThumb } from "./Materials";
import { sessionPeriod } from "./SessionImages";
import { ShotRequests } from "./ShotRequests";
import type { Material, Suggestion } from "../shared/types";

/** The materials of a topic, and of the topics in a set. */
export const topicMaterials = (topic: Suggestion, topics: Suggestion[]) => [...new Set([topic, ...topics.filter((t) => topic.parts?.includes(t.id))].flatMap((t) => t.materialIds))];

const fileName = (m: Material, n: number) => `${n}-${m.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "file"}${/\.\w+$/.exec(m.key)?.[0] ?? ""}`;
const download = (m: Material, n: number) => { const a = document.createElement("a"); a.href = mediaUrl(m.key); a.download = fileName(m, n); document.body.append(a); a.click(); a.remove(); };

/** Pictures and videos of a post: what goes out with it and in which order, what else the topic has, and what is still to make. */
export function TextMedia({ topic, topics, materials, chosen, setChosen, textId, reloadState }: { topic: Suggestion; topics: Suggestion[]; materials: Material[]; chosen: string[]; setChosen: (ids: string[]) => Promise<void>; textId?: string; reloadState: () => Promise<void> }) {
  const [err, setErr] = useState("");
  const job = useJob((j) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reloadState(); });
  const act = async (work: () => Promise<unknown>) => { setErr(""); try { await work(); } catch (e) { setErr((e as Error).message); } };
  const run = (url: string, body?: object) => act(() => job.start(url, body));
  const set = (ids: string[]) => void act(() => setChosen(ids));
  const picked = chosen.flatMap((id) => materials.filter((m) => m.id === id));
  const others = topicMaterials(topic, topics).filter((id) => !chosen.includes(id)).flatMap((id) => materials.filter((m) => m.id === id));
  const move = (at: number, by: number) => { const ids = picked.map((m) => m.id); [ids[at], ids[at + by]] = [ids[at + by], ids[at]]; set(ids); };
  const saveAll = async () => { for (const [i, m] of picked.entries()) { download(m, i + 1); await new Promise((r) => setTimeout(r, 400)); } };
  return (
    <>
      {err ? <div className="error small">{err}</div> : null}
      <section>
        <h3>With this post</h3>
        <MaterialAttach attached={chosen} all={materials} onChange={set} attach={{ suggestionId: topic.id }} defaultDate={topic.workDate} sessions={{ records: topic.sources.sessions, ...sessionPeriod([topic.workDate]) }}
          onUploaded={(created) => void act(async () => { await reloadState(); await setChosen([...chosen, ...created.map((m) => m.id)]); })} onEdited={reloadState} />
        {picked.length ? (
          <>
            <ol className="text-media-order">
              {picked.map((m, i) => (
                <li key={m.id}>
                  <span className="grow">{m.title}</span>
                  <Button variant="ghost" size="xs" disabled={!i} title="Earlier" onClick={() => move(i, -1)}>↑</Button>
                  <Button variant="ghost" size="xs" disabled={i === picked.length - 1} title="Later" onClick={() => move(i, 1)}>↓</Button>
                  <Button variant="outline" size="xs" onClick={() => download(m, i + 1)}>Download</Button>
                </li>
              ))}
            </ol>
            {picked.length > 1 ? <div><Button variant="outline" size="sm" onClick={() => void saveAll()}>Download all</Button></div> : null}
          </>
        ) : null}
      </section>
      {others.length ? (
        <section>
          <h3>Also in this topic</h3>
          <p className="muted small">Click one to add it to the post.</p>
          <div className="mgrid small">{others.map((m) => <MaterialThumb key={m.id} m={m} selected={false} onClick={() => set([...chosen, m.id])} />)}</div>
        </section>
      ) : null}
      <section>
        <h3>Pictures to make</h3>
        {textId ? (
          <>
            <div className="row"><span className="muted small">Ideas come from:</span><AgentPicker task="pictures" /></div>
            <ShotRequests key={textId} textId={textId} use="social" materials={materials} run={run} busy={job.running} onPropose={() => void run(`/api/texts/${textId}/pictures`)} onUploaded={() => void reloadState()} />
          </>
        ) : <p className="muted small">Save the post first. Then the agent can suggest pictures for exactly this text.</p>}
      </section>
    </>
  );
}
