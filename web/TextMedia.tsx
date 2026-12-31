import React, { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon, Cancel01Icon, Download01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { mediaUrl, useJob } from "./api";
import { AgentPicker } from "./AgentPicker";
import { largeImage, MaterialAttach, MaterialThumb } from "./Materials";
import { sessionPeriod } from "./SessionImages";
import { ShotRequests } from "./ShotRequests";
import type { Material, Suggestion } from "../shared/types";

/** The materials of a topic, and of the topics in a set. */
export const topicMaterials = (topic: Suggestion, topics: Suggestion[]) => [...new Set([topic, ...topics.filter((t) => topic.parts?.includes(t.id))].flatMap((t) => t.materialIds))];

const fileName = (m: Material, n: number) => `${n}-${m.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "file"}${/\.\w+$/.exec(m.key)?.[0] ?? ""}`;
const download = (m: Material, n: number) => { const a = document.createElement("a"); a.href = mediaUrl(m.key); a.download = fileName(m, n); document.body.append(a); a.click(); a.remove(); };
const Tool = ({ icon, title, disabled, onClick }: { icon: React.ComponentProps<typeof HugeiconsIcon>["icon"]; title: string; disabled?: boolean; onClick: () => void }) => <button type="button" title={title} aria-label={title} disabled={disabled} onClick={onClick}><HugeiconsIcon icon={icon} size={16} strokeWidth={2} aria-hidden="true" /></button>;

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
      <section className={picked.length ? undefined : "empty"}>
        <div className="row"><h3>With this post</h3>{picked.length > 1 ? <Button className="texts-end" variant="ghost" size="sm" onClick={() => void saveAll()}>Download all</Button> : null}</div>
        <MaterialAttach attached={picked.map((m) => m.id)} all={materials} onChange={set} attach={{ suggestionId: topic.id }} defaultDate={topic.workDate} sessions={{ records: topic.sources.sessions, ...sessionPeriod([topic.workDate]) }}
          onUploaded={(created) => void act(async () => { await reloadState(); await setChosen([...chosen, ...created.map((m) => m.id)]); })} onEdited={reloadState}
          tile={(m, i, edit, remove) => (
            <figure key={m.id} className="media-tile">
              <button type="button" className="media-open" title="Open and edit" onClick={edit}><img src={largeImage(m)} alt={m.title} loading="lazy" />{m.kind === "video" ? <b>▶</b> : null}</button>
              <span className="media-number">{i + 1}</span>
              <div className="media-tools">
                {picked.length > 1 ? <><Tool icon={ArrowLeft01Icon} title="Earlier" disabled={!i} onClick={() => move(i, -1)} /><Tool icon={ArrowRight01Icon} title="Later" disabled={i === picked.length - 1} onClick={() => move(i, 1)} /></> : null}
                <Tool icon={Download01Icon} title="Download" onClick={() => download(m, i + 1)} />
                <Tool icon={Cancel01Icon} title="Take off this post" onClick={remove} />
              </div>
              <figcaption>{m.title}</figcaption>
            </figure>
          )} />
      </section>
      {others.length ? (
        <section>
          <h3>Also in this topic</h3>
          <p className="muted small">Click one to add it to the post.</p>
          <div className="mgrid small">{others.map((m) => <MaterialThumb key={m.id} m={m} selected={false} onClick={() => set([...picked.map((p) => p.id), m.id])} />)}</div>
        </section>
      ) : null}
      <section className="media-ideas">
        <h3>No picture yet?</h3>
        {textId ? <ShotRequests key={textId} textId={textId} use="social" materials={materials} run={run} busy={job.running} onPropose={() => void run(`/api/texts/${textId}/pictures`)} picker={<AgentPicker task="pictures" />} onUploaded={() => void reloadState()} />
          : <p className="muted">Save the post first. Then the agent can suggest pictures for exactly this text.</p>}
      </section>
    </>
  );
}
