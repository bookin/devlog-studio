import React, { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Layers01Icon, SmartPhone01Icon, Video01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { SegTabs } from "@/components/seg-tabs";
import { api, projectHref } from "./api";
import { usePersistent } from "./persistent";
import { canBeVideo, type Suggestion, type VideoFit } from "../shared/types";

export const VIDEO_LABEL: Record<VideoFit, string> = { none: "Posts only", short: "Reel", long: "Longer video" };

type Show = "all" | "video" | "sets";
/** Which topics the calendar and the Texts page show. Topics without a mark count as possible videos. */
export function useTopicFilter() {
  const [show, setShow] = usePersistent<Show>("topicShow", "all");
  return {
    shows: (s: Suggestion) => show === "all" || (show === "sets" ? !!s.parts : canBeVideo(s)),
    show,
    control: <SegTabs value={show} onChange={setShow} items={[{ value: "all", label: "All topics" }, { value: "video", label: "For video" }, { value: "sets", label: "Sets" }]} />,
  };
}

/** What a topic is good for beyond a post, and whether it joins several. */
export function TopicMarks({ s }: { s: Suggestion }) {
  return (
    <>
      {s.parts ? <span className="texts-badge tone-violet" title="Topics told together under one title"><HugeiconsIcon icon={Layers01Icon} size={13} strokeWidth={1.8} aria-hidden="true" /><span>Set: {s.parts.length}</span></span> : null}
      {s.video === "short" || s.video === "long" ? <span className="texts-badge tone-red" title="Has enough to show for a video"><HugeiconsIcon icon={s.video === "short" ? SmartPhone01Icon : Video01Icon} size={13} strokeWidth={1.8} aria-hidden="true" /><span>{VIDEO_LABEL[s.video]}</span></span> : null}
    </>
  );
}

/** The topics of a set, or the sets a topic is in. Each shows whether it has been told already. */
export function TopicLinks({ s, topics, written, onRemove }: { s: Suggestion; topics: Suggestion[]; written?: Map<string, number>; onRemove?: (parts: string[]) => void }) {
  const told = (t: Suggestion) => <>{t.postId ? <span className="tag small">used</span> : null}{written?.has(t.id) ? <span className="tag small">Written: {written.get(t.id)}</span> : null}</>;
  const link = (t: Suggestion) => <a href={projectHref(`/texts/${t.id}`)}>{t.title}</a>;
  if (s.parts) return (
    <div className="topic-links">
      <div className="label">Topics in this set</div>
      <ul>{s.parts.map((id) => {
        const t = topics.find((x) => x.id === id);
        return t ? <li key={id}>{link(t)} {told(t)}{onRemove && s.parts!.length > 2 ? <Button variant="link" size="xs" onClick={() => onRemove(s.parts!.filter((x) => x !== id))}>take out</Button> : null}</li> : null;
      })}</ul>
    </div>
  );
  const sets = topics.filter((t) => t.parts?.includes(s.id) && t.status !== "dismissed" && t.status !== "merged");
  return sets.length ? <div className="topic-links"><div className="label">Also told in a set</div><ul>{sets.map((t) => <li key={t.id}>{link(t)} {told(t)}</li>)}</ul></div> : null;
}

/** Opens the page where one post about the chosen topics is written. Several topics become a set and stay topics of their own. */
export async function writePostAbout(ids: string[], title: string, reload: () => unknown) {
  const id = ids.length === 1 ? ids[0] : (await api<Suggestion>("/api/suggestions/set", "POST", { ids, title })).id;
  await reload();
  location.hash = projectHref(`/texts/${id}`);
}
export async function makeVideoOf(ids: string[], title: string, outputs?: string[]) {
  const post = await api<{ id: string }>("/api/posts", "POST", { suggestionIds: ids, title, outputs });
  location.hash = projectHref(`/post/${post.id}`);
}

/** What to do with the topics ticked on the Texts page. */
export function JoinBar({ selected, setSelected, reload }: { selected: string[]; setSelected: (ids: string[]) => void; reload: () => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!selected.length) return null;
  const act = async (work: () => Promise<unknown>) => { setErr(""); setBusy(true); try { await work(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="selection join-bar">
      <strong>{selected.length} selected</strong>
      {selected.length > 1 ? <input placeholder="Shared title, optional" aria-label="Shared title" value={title} onChange={(e) => setTitle(e.target.value)} /> : null}
      <Button disabled={busy} onClick={() => act(() => writePostAbout(selected, title.trim(), reload))}>{selected.length > 1 ? "Write one post" : "Write a post"}</Button>
      <Button variant="outline" disabled={busy} onClick={() => act(async () => { await makeVideoOf(selected, title.trim()); await reload(); })}>{selected.length > 1 ? "Make one video" : "Make a video"}</Button>
      <Button variant="link" size="xs" onClick={() => setSelected([])}>clear</Button>
      {err ? <span className="error small">{err}</span> : null}
    </div>
  );
}
