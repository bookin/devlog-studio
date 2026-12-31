import React, { useEffect, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { InstagramIcon, NewTwitterIcon, TelegramIcon, ThreadsIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { SegTabs } from "@/components/seg-tabs";
import { AgentPicker } from "./AgentPicker";
import { api, useJob } from "./api";
import { largeImage } from "./Materials";
import type { Material } from "../shared/types";
import { platformsToFit, type OwnText } from "../shared/writing";
import { SOCIAL_LIMIT, socialLength, TELEGRAM_CAPTION_LIMIT, type SocialPlatform, type SocialSet } from "../shared/social";

export const PLATFORMS: SocialPlatform[] = ["threads", "x", "telegram", "instagram"];
export const PLATFORM_NAME: Record<SocialPlatform, string> = { x: "X", threads: "Threads", instagram: "Instagram", telegram: "Telegram" };
const PLATFORM_ICON = { x: NewTwitterIcon, threads: ThreadsIcon, instagram: InstagramIcon, telegram: TelegramIcon };
export const PlatformMark = ({ platform, size = 15 }: { platform: SocialPlatform; size?: number }) => <HugeiconsIcon icon={PLATFORM_ICON[platform]} size={size} strokeWidth={1.8} aria-hidden="true" />;

/** A platform's tab: its icon and whether the post can go out there as it is. */
export function PlatformTab({ platform, text, ready }: { platform: SocialPlatform; text: string; ready: boolean }) {
  const over = socialLength(platform, text.trim()) - SOCIAL_LIMIT[platform];
  const state = over <= 0 ? "fits" : ready ? "ready" : "over";
  return <span className={`post-tab ${state}`} title={state === "fits" ? "Fits in one post" : state === "ready" ? "Has its own shorter version" : "Too long for one post"}><PlatformMark platform={platform} /><span>{PLATFORM_NAME[platform]}</span>{text.trim() ? state === "over" ? <small>−{over}</small> : <i aria-hidden="true" /> : null}</span>;
}

const Pictures = ({ pictures }: { pictures: Material[] }) => (pictures.length ? <div className={`feed-media n${Math.min(4, pictures.length)}`}>{pictures.slice(0, 4).map((m, i) => <span key={m.id}><img src={largeImage(m)} alt={m.title} loading="lazy" />{m.kind === "video" ? <b>▶</b> : i === 3 && pictures.length > 4 ? <b>+{pictures.length - 4}</b> : null}</span>)}</div> : null);

/** One post the way a feed shows it. Without `onChange` it is the developer's text, word for word. */
function FeedPost({ platform, label, value, onChange, pictures = [], follows, onRemove }: { platform: SocialPlatform; label: string; value: string; onChange?: (v: string) => void; pictures?: Material[]; /** Another part of the chain comes after this one. */ follows?: boolean; onRemove?: () => void }) {
  const [note, setNote] = useState("");
  const length = socialLength(platform, value), limit = SOCIAL_LIMIT[platform];
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setNote("Copied"); } catch { setNote("Select the text and copy it yourself"); }
    setTimeout(() => setNote(""), 2000);
  };
  return (
    <div className={`feed-post ${follows ? "follows" : ""}`}>
      <span className={`feed-avatar on-${platform}`}><PlatformMark platform={platform} size={18} /></span>
      <div className="feed-main">
        {platform === "instagram" ? <Pictures pictures={pictures} /> : null}
        {onChange ? <textarea className="feed-text" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} /> : <p className="feed-text">{value}</p>}
        {platform === "instagram" ? null : <Pictures pictures={pictures} />}
        <div className="row">
          <Button size="sm" variant={follows === undefined ? "default" : "outline"} disabled={!value.trim()} onClick={copy}>{note === "Copied" ? "Copied" : "Copy"}</Button>
          {onRemove ? <Button variant="ghost" size="sm" onClick={onRemove}>Remove</Button> : null}
          <span className={length > limit ? "social-over small" : "muted small"}>{length} / {limit}</span>
          {platform === "telegram" && pictures.length && length > TELEGRAM_CAPTION_LIMIT ? <span className="muted small">Too long for a caption, so send the pictures separately.</span> : null}
          {note && note !== "Copied" ? <span className="muted small" role="status">{note}</span> : null}
        </div>
      </div>
    </div>
  );
}

/**
 * The post as it goes out on one platform. Where the text fits, that is the text itself. Elsewhere it is the version
 * the agent made, which can be edited. Stays mounted while another tab shows, so unsaved edits survive.
 */
export function PostVersions({ own, text, dirty, platform, pictures, reload }: { own?: OwnText; text: string; dirty: boolean; platform: SocialPlatform | null; pictures: Material[]; reload: () => Promise<void> }) {
  const [set, setSet] = useState<SocialSet | undefined>(own?.adapted?.set);
  const [long, setLong] = useState(false);
  const [err, setErr] = useState("");
  const saved = JSON.stringify(own?.adapted?.set);
  useEffect(() => setSet(own?.adapted?.set), [saved, own?.adapted?.writtenAt]);
  const job = useJob((j) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reload(); });
  if (!platform) return null;
  const act = async (work: () => Promise<unknown>) => { setErr(""); try { await work(); await reload(); } catch (e) { setErr((e as Error).message); } };
  const fit = () => {
    if (!own || (own.adapted && !confirm("Make the versions again? They replace the current ones, with your edits."))) return;
    void act(() => job.start(`/api/texts/${own.id}/adapt`));
  };
  const change = (patch: Partial<SocialSet>) => set && setSet({ ...set, ...patch });
  const over = socialLength(platform, text.trim()) - SOCIAL_LIMIT[platform];
  const chain = set && (platform === "threads" || platform === "x") ? set[platform] : undefined;
  const stale = !!own?.adapted && own.adapted.from !== text.trim();
  if (!text.trim()) return <div className="feed-empty"><p>{`Write your text first. Here you will see how it looks on ${PLATFORM_NAME[platform]}.`}</p></div>;
  return (
    <div className="post-version">
      {err ? <div className="error small">{err}</div> : null}
      {!set ? over <= 0 ? <FeedPost platform={platform} label="Post" value={text.trim()} pictures={pictures} /> : (
        <div className="feed-empty">
          <p><b>{`Too long by ${over} characters.`}</b></p>
          <p>The agent shortens the post in your own words and also splits the whole text into a post with replies where the platform has them.</p>
          {own && !dirty ? <div className="row"><Button disabled={job.running} onClick={fit}>{job.running ? "Fitting…" : "Fit to platforms"}</Button><AgentPicker task="adapt" /></div> : <p className="muted">Save the post first.</p>}
        </div>
      ) : (
        <>
          {stale ? <p className="feed-stale">You changed the post after these versions were made.</p> : null}
          {chain?.chain.length ? <SegTabs value={long ? "long" : "short"} onChange={(v) => setLong(v === "long")} items={[{ value: "short", label: "One post" }, { value: "long", label: <><span>With replies</span> <span className="texts-count">{chain.chain.length}</span></> }]} /> : null}
          {chain && (platform === "threads" || platform === "x") ? long && chain.chain.length ? chain.chain.map((part, i) => (
            <FeedPost key={i} platform={platform} label={i ? `Reply ${i}` : "Post"} value={part} pictures={i ? [] : pictures} follows={i < chain.chain.length - 1}
              onChange={(v) => change({ [platform]: { ...chain, chain: chain.chain.map((t, k) => (k === i ? v : t)) } })} onRemove={chain.chain.length > 2 ? () => change({ [platform]: { ...chain, chain: chain.chain.filter((_, k) => k !== i) } }) : undefined} />
          )) : <FeedPost platform={platform} label="Post" value={chain.single} pictures={pictures} onChange={(single) => change({ [platform]: { ...chain, single } })} /> : null}
          {platform === "telegram" ? <FeedPost platform="telegram" label="Post" value={set.telegram} pictures={pictures} onChange={(telegram) => change({ telegram })} /> : null}
          {platform === "instagram" ? <FeedPost platform="instagram" label="Caption" value={set.instagram.caption} pictures={pictures} onChange={(caption) => change({ instagram: { ...set.instagram, caption } })} /> : null}
          <div className="row post-foot">
            {JSON.stringify(set) !== saved ? <Button size="sm" onClick={() => act(() => api(`/api/texts/${own!.id}`, "PUT", { set }))}>Save versions</Button> : null}
            <Button variant={stale ? "outline" : "ghost"} size="sm" disabled={job.running || dirty} title={dirty ? "Save your changes first." : "Your text goes out word for word where it fits. The agent only shortens or splits it for platforms with a smaller limit."} onClick={fit}>{job.running ? "Fitting…" : "Fit to platforms again"}</Button>
            {platformsToFit(text).length ? <AgentPicker task="adapt" /> : null}
          </div>
        </>
      )}
    </div>
  );
}
