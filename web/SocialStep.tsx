import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SegTabs } from "@/components/seg-tabs";
import { api, mediaUrl } from "./api";
import { MaterialThumb } from "./Materials";
import { ShotRequests } from "./ShotRequests";
import { LANGUAGE_LABEL, SOCIAL_LANGUAGES, SOCIAL_LIMIT, socialLength, TELEGRAM_CAPTION_LIMIT, type ChainChoice, type ChainText, type SocialLanguage, type SocialPlatform, type SocialSet, type SocialTexts } from "../shared/social";
import type { Material, Post } from "../shared/types";

type RunFn = (url: string, body?: object) => Promise<void>;

/** One text that is posted as a unit: editable, with its length and a copy button. */
export function Piece({ label, platform, value, onChange, onRemove, rows = 4 }: { label: string; platform: SocialPlatform; value: string; onChange: (v: string) => void; onRemove?: () => void; rows?: number }) {
  const [note, setNote] = useState("");
  const length = socialLength(platform, value);
  const limit = SOCIAL_LIMIT[platform];
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setNote("Copied"); } catch { setNote("Select the text and copy it yourself"); }
    setTimeout(() => setNote(""), 2000);
  };
  return (
    <div className="social-piece">
      <label>{label}<textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} /></label>
      <div className="row">
        <Button variant="outline" size="sm" disabled={!value.trim()} onClick={copy}>Copy</Button>
        {onRemove ? <Button variant="ghost" size="sm" onClick={onRemove}>Remove</Button> : null}
        <span className={length > limit ? "social-over small" : "muted small"}>{length} of {limit} characters{length > limit ? ", too long" : platform === "telegram" ? length > TELEGRAM_CAPTION_LIMIT ? ", post it without a picture" : ", fits under a picture" : ""}</span>
        <span className="muted small" role="status">{note}</span>
      </div>
    </div>
  );
}

/** `noChain` replaces the hint on getting a longer version, where the reader can't ask for one. */
export function ChainCard({ title, platform, value, onChange, noChain }: { title: string; platform: "threads" | "x"; value: ChainText; onChange: (v: ChainText) => void; noChain?: string }) {
  const setPart = (i: number, text: string) => onChange({ ...value, chain: value.chain.map((t, k) => (k === i ? text : t)) });
  return (
    <div className="materials-box">
      <div className="label">{title}</div>
      <Piece label="Single post" platform={platform} value={value.single} onChange={(single) => onChange({ ...value, single })} />
      {value.chain.length ? (
        <details>
          <summary>Longer version: a post and {value.chain.length - 1} {value.chain.length === 2 ? "reply" : "replies"}</summary>
          <p className="muted small">Use it instead of the single post. Post the first part, then add each next one as a reply to the one before.</p>
          {value.chain.map((text, i) => (
            <Piece key={i} label={i ? `Reply ${i}` : "Post"} platform={platform} value={text} onChange={(v) => setPart(i, v)} onRemove={value.chain.length > 2 ? () => onChange({ ...value, chain: value.chain.filter((_, k) => k !== i) }) : undefined} />
          ))}
        </details>
      ) : noChain ? <p className="muted small">{noChain}</p> : <p className="muted small">No longer version: one post says it all. To get one anyway, choose <b>Always</b> under <b>Longer version</b> and rewrite.</p>}
    </div>
  );
}

/** Texts for Threads, X, Telegram and Instagram. The developer copies and posts them. */
export function SocialStep({ ep, run, busy, reload, materials, epMaterials, onUploaded }: { ep: Post; run: RunFn; busy: boolean; reload: () => Promise<Post>; materials: Material[]; epMaterials: Material[]; onUploaded: () => void }) {
  const [texts, setTexts] = useState<SocialTexts["texts"] | undefined>(ep.social?.texts);
  const [dirty, setDirty] = useState(false);
  const [lang, setLang] = useState<SocialLanguage>("ru");
  const [chains, setChains] = useState<ChainChoice>("auto");
  const [err, setErr] = useState("");
  // New texts from the agent replace what's shown, and a reload for another reason keeps unsaved edits.
  useEffect(() => { setTexts(ep.social?.texts); setDirty(false); }, [ep.social?.writtenAt]);
  useEffect(() => { if (!dirty) setTexts(ep.social?.texts); }, [ep]);
  const set = (patch: Partial<SocialSet>) => { if (texts) { setTexts({ ...texts, [lang]: { ...texts[lang], ...patch } }); setDirty(true); } };
  const save = async () => { setErr(""); try { await api(`/api/posts/${ep.id}/social`, "PUT", { texts }); setDirty(false); await reload(); } catch (e) { setErr((e as Error).message); } };
  const write = () => {
    if (texts && !confirm("Write new texts in both languages? They replace the current ones, with your edits.")) return;
    void run(`/api/posts/${ep.id}/social/write`, { chains });
  };
  const t = texts?.[lang];
  return (
    <div className="panel">
      <div className="row">
        <Button disabled={busy} onClick={write}>{texts ? "Rewrite social texts" : "Write social texts"}</Button>
        <Button variant="outline" disabled={!dirty} onClick={save}>Save edits</Button>
        <label className="inline-field">
          Longer version
          <select value={chains} onChange={(e) => setChains(e.target.value as ChainChoice)} title="Whether Threads and X also get a post with replies">
            <option value="auto">Agent decides</option>
            <option value="always">Always</option>
            <option value="never">Never</option>
          </select>
        </label>
        {texts ? <div className="article-view"><SegTabs value={lang} onChange={setLang} items={SOCIAL_LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABEL[l] }))} /></div> : null}
      </div>
      {err ? <div className="error">{err}</div> : null}
      {!t ? <p className="muted">No texts yet. The agent writes them in Russian and English from this post's topics, answers and materials. It also suggests pictures to go with them. You copy and post them yourself, so no account is needed.</p> : (
        <>
          <ChainCard key={`threads-${lang}`} title="Threads" platform="threads" value={t.threads} onChange={(threads) => set({ threads })} />
          <ChainCard key={`x-${lang}`} title="X (Twitter)" platform="x" value={t.x} onChange={(x) => set({ x })} />
          <div className="materials-box">
            <div className="label">Telegram</div>
            <Piece label="Post" platform="telegram" rows={9} value={t.telegram} onChange={(telegram) => set({ telegram })} />
          </div>
          <div className="materials-box">
            <div className="label">Instagram</div>
            <Piece label="Caption" platform="instagram" rows={8} value={t.instagram.caption} onChange={(caption) => set({ instagram: { ...t.instagram, caption } })} />
            {t.instagram.slides.length ? (
              <>
                <div className="label">Carousel plan</div>
                <ol className="social-slides">{t.instagram.slides.map((s, i) => <li key={i}>{s}</li>)}</ol>
              </>
            ) : <p className="muted small">One picture is enough for this post.</p>}
          </div>
        </>
      )}
      <div className="materials-box">
        <div className="label">Pictures for these posts</div>
        {epMaterials.length ? (
          <>
            <p className="muted small">Ready to use. Click one to open the full size and save it.</p>
            <div className="mgrid small">{epMaterials.map((m) => <MaterialThumb key={m.id} m={m} onClick={() => window.open(mediaUrl(m.key), "_blank")} />)}</div>
          </>
        ) : null}
        <ShotRequests postId={ep.id} use="social" materials={materials} run={run} busy={busy} onPropose={() => void run(`/api/posts/${ep.id}/shot-requests/propose`, { use: "social" })} onUploaded={onUploaded} />
      </div>
    </div>
  );
}
