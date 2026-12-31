import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Alert02Icon, BubbleChatQuestionIcon, ChartBarBigIcon, Clock01Icon, Coins01Icon, GitCompareIcon, Idea01Icon, InstagramIcon, NewTwitterIcon, Note01Icon, PencilEdit02Icon, SquareLock02Icon, TelegramIcon, ThreadsIcon, Tick02Icon, Wrench01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { SegTabs } from "@/components/seg-tabs";
import { api, fmtDate, projectHref, shortTime, useJob, type AppState, type Job } from "./api";
import { usePersistent } from "./persistent";
import { interfaceLanguage } from "./interface-language";
import { JOB_FINISHED } from "./JobDock";
import { AgentPicker, byName, ModelPrices } from "./AgentPicker";
import { TEXT_TASKS, type TextTask } from "../shared/agents";
import { TextMedia, topicMaterials } from "./TextMedia";
import { MaterialThumb } from "./Materials";
import { WorkOnPost } from "./Calendar";
import { JoinBar, TopicLinks, TopicMarks, useTopicFilter } from "./TopicSets";
import { ChainCard, Piece } from "./SocialStep";
import type { Suggestion } from "../shared/types";
import { sortTopics, type TopicOrder, awaitsLearning, languageOf, platformsToFit, translationTarget, type ExampleSet, type ExampleShape, type OwnText, type TopicResearch, type Voice, type VoiceSample } from "../shared/writing";
import { SOCIAL_LIMIT, socialLength, type SocialPlatform, type SocialSet } from "../shared/social";

interface Texts { own: OwnText[]; examples: ExampleSet[]; research?: TopicResearch[] }
interface VoiceInfo { voice: Voice | null; samples?: VoiceSample[]; waiting: number; texts: Array<{ id: string; styleId?: string; text: string; createdAt: string }> }
type Filter = "open" | "written" | "all";

/** Topics to write about, with the developer's own posts, examples to start from and the voice learned from what they wrote. */
export function TextsPage({ state, path, reload }: { state: AppState; path: string; reload: () => Promise<void> }) {
  const [texts, setTexts] = useState<Texts | null>(null);
  const [voice, setVoice] = useState<VoiceInfo | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      const [t, v] = await Promise.all([api<Texts>("/api/texts"), api<VoiceInfo>("/api/texts/voice")]);
      setTexts(t); setVoice(v);
    } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => {
    void load();
    const on = () => void load();
    addEventListener(JOB_FINISHED, on);
    return () => removeEventListener(JOB_FINISHED, on);
  }, [load]);
  const onVoice = path === "/texts/voice";
  const onAgents = path === "/texts/agents";
  const id = onVoice || onAgents ? undefined : /^\/texts\/(.+)$/.exec(path)?.[1];
  const topic = state.suggestions.find((s) => s.id === id);
  return (
    <div className="panel pad texts-page">
      <div className="row">
        <SegTabs value={onVoice ? "voice" : onAgents ? "agents" : "topics"} onChange={(v) => { location.hash = projectHref(v === "topics" ? "/texts" : `/texts/${v}`); }} items={[{ value: "topics", label: "Topics" }, { value: "voice", label: "My voice" }, { value: "agents", label: "Who does what" }]} />
      </div>
      {err ? <div className="error">{err}</div> : null}
      {!texts || !voice ? (err ? null : <p className="muted">Loading…</p>) : onAgents ? <AgentsPanel /> : onVoice ? <VoicePanel info={voice} reload={load} /> : (
        topic
          ? <TopicDesk key={topic.id} topic={topic} topics={state.suggestions} media={state.materials} reloadTopics={reload} texts={texts} voice={voice.voice} hasVoice={!!voice.voice || !!voice.samples?.some((s) => s.analysis)} reload={load} />
          : <TopicList topics={state.suggestions} texts={texts} reload={reload} />
      )}
    </div>
  );
}

const TASK: Record<TextTask, { name: string; what: string }> = {
  research: { name: "Collect facts and ideas", what: "Reads the commits, the code and your conversations with agents. The longest run." },
  ideas: { name: "Suggest other ideas", what: "Proposes more posts from the collected facts. Reads no files." },
  examples: { name: "Write examples", what: "Writes posts from the collected facts, or from the code when there are none." },
  adapt: { name: "Fit to platforms", what: "Shortens or splits your post where it's too long." },
  translate: { name: "Translate a post", what: "Writes your post in the other language, Russian or English." },
  pictures: { name: "Suggest pictures", what: "Reads your post and the project, and says what to show with it. It draws nothing." },
  voice: { name: "Learn my voice", what: "Sorts your posts into styles." },
  samples: { name: "Read posts I like", what: "Works out what makes them good." },
};
/** Which agent and model does each task of this page. */
function AgentsPanel() {
  return (
    <div className="texts-topic-page">
      <p>Nothing here runs by itself. Each task starts only from its button and uses the agent chosen here, in every project.</p>
      {TEXT_TASKS.map((task) => (
        <div key={task} className="texts-agent">
          <div><b>{TASK[task].name}</b><p className="muted small">{TASK[task].what}</p></div>
          <div className="row"><AgentPicker task={task} /></div>
        </div>
      ))}
      <ModelPrices />
      <p className="muted small">The default agent and model for all of Studio are under <a href="#/settings">Global settings</a>.</p>
    </div>
  );
}

type IconData = React.ComponentProps<typeof HugeiconsIcon>["icon"];
const Icon = ({ icon, size = 16 }: { icon: IconData; size?: number }) => <HugeiconsIcon icon={icon} size={size} strokeWidth={1.8} aria-hidden="true" />;
/** What a kind of material looks like: its colour and its icon. */
type Tone = "blue" | "red" | "violet" | "green" | "sand" | "amber" | "grey";
const Badge = ({ tone, icon, children }: { tone: Tone; icon: IconData; children: React.ReactNode }) => <span className={`texts-badge tone-${tone}`}><Icon icon={icon} size={13} /><span>{children}</span></span>;

const draftKey = (topicId: string) => `textDraft.${topicId}`;
const hasDraft = (topicId: string) => { try { return !!JSON.parse(localStorage.getItem(`devlog.${draftKey(topicId)}`) ?? '""').trim(); } catch { return false; } };

const PAGE = 20;

function TopicList({ topics, texts, reload }: { topics: Suggestion[]; texts: Texts; reload: () => Promise<void> }) {
  const [filter, setFilter] = usePersistent<Filter>("textsFilter", "open");
  const [q, setQ] = useState("");
  const show = useTopicFilter();
  const [selected, setSelected] = useState<string[]>([]);
  const titleOf = useMemo(() => new Map(topics.map((s) => [s.id, s.title])), [topics]);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  const work = useMemo(() => {
    const count = <T extends { suggestionId: string }>(items: T[], size: (item: T) => number) => {
      const counts = new Map<string, number>();
      for (const t of items) counts.set(t.suggestionId, (counts.get(t.suggestionId) ?? 0) + size(t));
      return counts;
    };
    return { written: count(texts.own.filter((t) => !t.translation), () => 1), examples: count(texts.examples, (s) => s.examples.length), ideas: count(texts.research ?? [], (r) => r.ideas.length) };
  }, [texts]);
  const [order, setOrder] = usePersistent<TopicOrder>("textsOrder", "newest");
  const [page, setPage] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const match = (s: Suggestion) => show.shows(s) && (!q || `${s.title} ${s.hook} ${s.summary}`.toLowerCase().includes(q.toLowerCase()));
  const hidden = topics.filter((s) => match(s) && !work.written.has(s.id) && (s.status === "dismissed" || s.status === "merged")).length;
  const found = sortTopics(topics
    .filter(match)
    .filter((s) => (work.written.has(s.id) ? filter !== "open" : filter !== "written" && s.status !== "dismissed" && s.status !== "merged")), order);
  useEffect(() => setPage(0), [filter, show.show, q, order]);
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = found.slice(at * PAGE, (at + 1) * PAGE);
  const turn = (to: number) => { setPage(to); top.current?.scrollIntoView({ block: "start" }); };
  /** Only a list in the order of the work can be split into months. */
  const byDate = order === "newest" || order === "oldest";
  const month = (date: string) => { const name = day(date, { month: "long", year: "numeric" }).replace(/\s*г\.$/, ""); return name[0].toUpperCase() + name.slice(1); };
  const add = async () => {
    setErr("");
    try {
      const s = await api<Suggestion>("/api/suggestions", "POST", { title: title.trim(), workDate: fmtDate(new Date()) });
      setTitle("");
      await reload();
      location.hash = projectHref(`/texts/${s.id}`);
    } catch (e) { setErr((e as Error).message); }
  };
  const day = (date: string, part: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00`).toLocaleDateString(interfaceLanguage(), part);
  return (
    <div className="texts-list" ref={top}>
      <div className="texts-list-tools">
        <SegTabs value={filter} onChange={setFilter} items={[{ value: "open", label: "To write" }, { value: "written", label: "Written" }, { value: "all", label: "All" }]} />
        {show.control}
        <input type="search" placeholder="Search" aria-label="Search topics" value={q} onChange={(e) => setQ(e.target.value)} />
        <form onSubmit={(e) => { e.preventDefault(); if (title.trim()) void add(); }}>
          <input placeholder="A topic of your own" aria-label="A topic of your own" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Button variant="outline" type="submit" disabled={!title.trim()}>Add</Button>
        </form>
      </div>
      <div className="row">
        <span className="muted small">{found.length ? `Topics ${at * PAGE + 1}–${at * PAGE + shown.length} of ${found.length}` : "Topics: 0"}</span>
        {hidden ? <span className="muted small" title="Dismissed and merged topics are in the Calendar, under Triage list">{`Hidden, dismissed or merged: ${hidden}`}</span> : null}
        <label className="inline-field texts-end">Order
          <select value={order} onChange={(e) => setOrder(e.target.value as TopicOrder)}>
            <option value="newest">Newest work first</option>
            <option value="oldest">Oldest work first</option>
            <option value="found">Found last first</option>
            <option value="appeal">Most interesting first</option>
          </select>
        </label>
      </div>
      {err ? <div className="error small">{err}</div> : null}
      <div>
        {shown.map((s, i) => { const sameDay = byDate && s.workDate === shown[i - 1]?.workDate; return (
          <React.Fragment key={s.id}>
          {byDate && s.workDate.slice(0, 7) !== shown[i - 1]?.workDate.slice(0, 7) ? <h3 className="texts-month">{month(s.workDate)}</h3> : null}
          <div className={`texts-row-line ${sameDay ? "" : "first"} ${s.parts ? "set" : ""}`}>
          <label className="texts-row-pick"><input type="checkbox" aria-label={s.title} checked={selected.includes(s.id)} onChange={(e) => setSelected((x) => (e.target.checked ? [...x, s.id] : x.filter((id) => id !== s.id)))} /></label>
          <a className="texts-row" href={projectHref(`/texts/${s.id}`)}>
            <span className="texts-row-date" title={s.workDate}>{sameDay ? null : <><b>{day(s.workDate, { day: "numeric" })}</b>{day(s.workDate, { month: "short" }).replace(".", "")}{byDate ? null : <span>{s.workDate.slice(0, 4)}</span>}</>}</span>
            <span className="texts-row-main">
              <span className="texts-row-title">{s.title} <span className={`texts-kind k-${s.kind}`}>{s.kind}</span></span>
              {s.hook || s.summary ? <span className="texts-row-hook">{s.hook || s.summary}</span> : null}
              {s.parts ? <span className="texts-row-parts">{s.parts.map((id) => titleOf.get(id)).filter(Boolean).map((t, k) => <span key={k}>{t}</span>)}</span> : null}
            </span>
            <span className="texts-row-state">
              <TopicMarks s={s} />
              {work.written.has(s.id) ? <Badge tone="green" icon={Tick02Icon}>Written: {work.written.get(s.id)}</Badge> : null}
              {hasDraft(s.id) ? <Badge tone="amber" icon={PencilEdit02Icon}>Draft</Badge> : null}
              {work.ideas.has(s.id) ? <Badge tone="violet" icon={Idea01Icon}>Ideas: {work.ideas.get(s.id)}</Badge> : null}
              {work.examples.has(s.id) ? <Badge tone="blue" icon={Note01Icon}>Examples: {work.examples.get(s.id)}</Badge> : null}
            </span>
          </a>
          </div>
          </React.Fragment>
        ); })}
      </div>
      {pages > 1 ? (
        <nav className="texts-pages" aria-label="Pages">
          <Button variant="outline" size="sm" disabled={!at} onClick={() => turn(at - 1)}>Back</Button>
          {Array.from({ length: pages }, (_, n) => <Button key={n} variant={n === at ? "default" : "ghost"} size="sm" aria-current={n === at ? "page" : undefined} onClick={() => turn(n)}>{n + 1}</Button>)}
          <Button variant="outline" size="sm" disabled={at === pages - 1} onClick={() => turn(at + 1)}>Next</Button>
        </nav>
      ) : null}
      <JoinBar selected={selected} setSelected={setSelected} reload={reload} />
      {!shown.length ? <p className="muted">No topics here. The Calendar finds them in your work, or add your own above.</p> : null}
    </div>
  );
}

const PLATFORM_NAME: Record<SocialPlatform, string> = { x: "X", threads: "Threads", instagram: "Instagram", telegram: "Telegram" };
const PLATFORM_ICON: Record<SocialPlatform, IconData> = { x: NewTwitterIcon, threads: ThreadsIcon, instagram: InstagramIcon, telegram: TelegramIcon };
type Material = "ideas" | "facts" | "examples" | "media";

/** Where one topic's posts are written: the text on one side, everything known about the topic on the other. */
function TopicDesk({ topic, topics, media, reloadTopics, texts, voice, hasVoice, reload }: { topic: Suggestion; topics: Suggestion[]; media: AppState["materials"]; reloadTopics: () => Promise<void>; texts: Texts; voice: Voice | null; hasVoice: boolean; reload: () => Promise<void> }) {
  const mine = texts.own.filter((t) => t.suggestionId === topic.id);
  const isTranslation = (t: OwnText) => mine.some((o) => o.id === t.translation?.of);
  // A translation stands right after its post.
  const originals = mine.filter((t) => !isTranslation(t));
  const own = originals.flatMap((t) => [t, ...mine.filter((x) => x.translation?.of === t.id)]);
  const nameOf = (t: OwnText) => { const at = originals.findIndex((o) => o.id === (isTranslation(t) ? t.translation!.of : t.id)); return `Post ${originals.length - at}${isTranslation(t) ? ` ${languageOf(t.text).toUpperCase()}` : ""}`; };
  const sets = texts.examples.filter((s) => s.suggestionId === topic.id);
  const research = texts.research?.find((r) => r.suggestionId === topic.id);
  // Kept in the browser, so closing the page doesn't lose an unfinished post or edit.
  const [draft, setDraft] = usePersistent(draftKey(topic.id), "");
  const [edits, setEdits] = usePersistent<Record<string, string>>(`textEdits.${topic.id}`, {});
  const [draftMedia, setDraftMedia] = usePersistent<string[]>(`textMedia.${topic.id}`, []);
  const [active, setActive] = useState(() => (draft.trim() || !own.length ? "new" : own[0].id));
  const [material, setMaterial] = useState<Material>("ideas");
  const [err, setErr] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const placed = useRef(false);
  const act = async (work: () => Promise<unknown>) => { setErr(""); try { await work(); } catch (e) { setErr((e as Error).message); } };

  const post = own.find((t) => t.id === active);
  const text = post ? edits[post.id] ?? post.text : draft;
  const forget = (id: string) => setEdits(({ [id]: _, ...rest }) => rest);
  const setText = (value: string) => { if (!post) setDraft(value); else if (value === post.text) forget(post.id); else setEdits((e) => ({ ...e, [post.id]: value })); };
  const show = (id: string) => { placed.current = false; setActive(id); };

  /** Puts a fact on its own line after the line with the cursor, or at the end. */
  const insert = (piece: string) => {
    const el = field.current;
    if (!el) return;
    const lineEnd = placed.current ? el.value.indexOf("\n", el.selectionEnd) : -1;
    const at = lineEnd < 0 ? el.value.length : lineEnd;
    el.setSelectionRange(at, at);
    const before = el.value.slice(0, at);
    const added = `${before && !before.endsWith("\n") ? "\n" : ""}${piece}`;
    el.focus({ preventScroll: true });
    // Typed in rather than set, so that undo takes it back.
    if (!document.execCommand("insertText", false, added)) setText(before + added + el.value.slice(at));
    placed.current = true;
  };
  const start = (example: string) => {
    if (draft.trim() && !confirm("Replace the text you are writing with this example?")) return;
    setDraft(example);
    show("new");
    field.current?.focus();
  };
  const save = () => act(async () => {
    if (post) { await api(`/api/texts/${post.id}`, "PUT", { text }); await reload(); forget(post.id); return; }
    const saved = await api<OwnText>("/api/texts", "POST", { suggestionId: topic.id, text: draft, materialIds: draftMedia });
    await reload();
    setDraft("");
    setDraftMedia([]);
    show(saved.id);
  });
  const translation = post && mine.find((t) => t.translation?.of === post.id);
  const source = post?.translation && mine.find((t) => t.id === post.translation!.of);
  // A post and its translation go out with the same pictures.
  const withMedia = source ?? post;
  const chosen = withMedia ? withMedia.materialIds ?? [] : draftMedia;
  const setChosen = async (ids: string[]) => { if (!withMedia) return setDraftMedia(ids); await api(`/api/texts/${withMedia.id}`, "PUT", { materialIds: ids }); await reload(); };
  const reloadMedia = async () => { await Promise.all([reload(), reloadTopics()]); };
  const translating = useJob((j) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reload(); });
  const translate = () => {
    if (!post || (translation && !confirm("Translate again? It replaces the translation, with your edits."))) return;
    if (translation) forget(translation.id);
    void act(() => translating.start(`/api/texts/${post.id}/translate`));
  };
  const written = useMemo(() => { const n = new Map<string, number>(); for (const t of texts.own) if (!t.translation) n.set(t.suggestionId, (n.get(t.suggestionId) ?? 0) + 1); return n; }, [texts]);
  const about = [topic.summary, topic.whyItMatters].filter(Boolean);
  const dirty = !!post && text !== post.text;

  return (
    <div className="texts-desk-page">
      <div className="texts-desk-head">
        <a className="texts-back" href={projectHref("/texts")}>← <span>All topics</span></a>
        <h2>{topic.title}</h2>
        <div className="row"><TopicMarks s={topic} /><WorkOnPost s={topic} variant="outline" label="Make a video" reload={() => void reloadTopics()} /></div>
        <TopicLinks s={topic} topics={topics} written={written} />
        {about.length ? <details open={!research}><summary>What the topic is about</summary>{about.map((p, i) => <p key={i}>{p}</p>)}</details> : null}
      </div>
      <div className="texts-desk">
        <section className="texts-write" aria-label="My post">
          {own.length ? <SegTabs value={post ? post.id : "new"} onChange={show} items={[...own.map((t) => ({ value: t.id, label: <><span>{nameOf(t)}</span>{edits[t.id] !== undefined ? <span title="Not saved">•</span> : null}</> })), { value: "new", label: <>+ <span>New post</span></> }]} /> : null}
          <textarea ref={field} className="texts-field" aria-label={post ? "My post" : "Write your post"} value={text} placeholder="In your own words. One topic can have several posts." onSelect={() => { placed.current = true; }} onChange={(e) => setText(e.target.value)} />
          {chosen.length ? <div className="mgrid text-media-strip">{chosen.flatMap((id) => media.filter((m) => m.id === id)).map((m) => <MaterialThumb key={m.id} m={m} onClick={() => setMaterial("media")} />)}</div> : null}
          <Fits text={text} />
          <div className="row">
            <Button disabled={!text.trim() || (!!post && !dirty)} onClick={save}>{post ? "Save changes" : "Save post"}</Button>
            {post ? null : <span className="muted small">An unsaved text stays in this browser.</span>}
            {post && dirty ? <Button variant="ghost" onClick={() => forget(post.id)}>Undo changes</Button> : null}
            {post ? <Button variant="ghost" className="texts-end" onClick={() => { if (confirm("Delete this post? This can't be undone.")) void act(async () => { await api(`/api/texts/${post.id}`, "DELETE"); forget(post.id); show("new"); await reload(); }); }}>Delete post</Button> : null}
          </div>
          {post && !post.translation ? (
            <div className="row">
              <Button variant="outline" size="sm" disabled={translating.running || dirty} title={dirty ? "Save your changes first." : undefined} onClick={translate}>{translating.running ? "Translating…" : translationTarget(post.text) === "en" ? "Translate into English" : "Translate into Russian"}</Button>
              <AgentPicker task="translate" />
              {translation ? <Button variant="link" size="sm" onClick={() => show(translation.id)}>See the translation</Button> : null}
            </div>
          ) : null}
          {source && source.text !== post?.translation?.from ? <p className="social-over small">You changed the post after this translation was made.</p> : null}
          {err ? <div className="error">{err}</div> : null}
          {post ? <Versions key={post.id} own={post} dirty={dirty} style={voice?.styles.find((s) => s.id === post.styleId)?.name} reload={reload} /> : null}
        </section>
        <MaterialPanel topic={topic} research={research} sets={sets} hasVoice={hasVoice} tab={material} setTab={setMaterial} text={text} insert={insert} start={start} reload={reload} mediaCount={new Set([...chosen, ...topicMaterials(topic, topics)]).size}
          media={<TextMedia key={withMedia?.id ?? "new"} topic={topic} topics={topics} materials={media} chosen={chosen} setChosen={setChosen} textId={withMedia?.id} reloadState={reloadMedia} />} />
      </div>
    </div>
  );
}

/** How the text stands against every platform's limit while it is being written. */
function Fits({ text }: { text: string }) {
  const trimmed = text.trim();
  return (
    <div className="texts-fits">
      {(Object.keys(PLATFORM_NAME) as SocialPlatform[]).map((p) => {
        const length = socialLength(p, trimmed), over = length > SOCIAL_LIMIT[p];
        return <span key={p} className={over ? "over" : undefined} title={over ? "Too long for one post" : "Fits in one post"}><span className="texts-fit-name"><Icon icon={PLATFORM_ICON[p]} size={14} />{PLATFORM_NAME[p]}</span><span className="texts-fit-bar"><span style={{ transform: `scaleX(${Math.min(1, length / SOCIAL_LIMIT[p])})` }} /></span><span><b>{length}</b> / {SOCIAL_LIMIT[p]}</span></span>;
      })}
    </div>
  );
}

/** A saved post's versions for the platforms, one at a time. */
function Versions({ own, dirty, style, reload }: { own: OwnText; dirty: boolean; style?: string; reload: () => Promise<void> }) {
  const [set, setSet] = useState<SocialSet | undefined>(own.adapted?.set);
  const [platform, setPlatform] = usePersistent<SocialPlatform>("versionPlatform", "threads");
  const [err, setErr] = useState("");
  const saved = JSON.stringify(own.adapted?.set);
  useEffect(() => setSet(own.adapted?.set), [saved, own.adapted?.writtenAt]);
  const job = useJob((j) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reload(); });
  const act = async (work: () => Promise<unknown>) => { setErr(""); try { await work(); await reload(); } catch (e) { setErr((e as Error).message); } };
  const fit = () => {
    if (own.adapted && !confirm("Make the versions again? They replace the current ones, with your edits.")) return;
    void act(() => job.start(`/api/texts/${own.id}/adapt`));
  };
  const change = (patch: Partial<SocialSet>) => set && setSet({ ...set, ...patch });
  const needsAgent = platformsToFit(own.text).length > 0;
  return (
    <div className="texts-versions">
      <div className="row">
        <h3>For the platforms</h3>
        {needsAgent ? <AgentPicker task="adapt" /> : null}
        <Button variant="outline" size="sm" className="texts-end" disabled={job.running || dirty} title="Your text goes out word for word where it fits. The agent only shortens or splits it for platforms with a smaller limit." onClick={fit}>{job.running ? "Fitting…" : own.adapted ? "Fit to platforms again" : "Fit to platforms"}</Button>
      </div>
      {err ? <div className="error small">{err}</div> : null}
      {dirty ? <p className="muted small">Save your changes first.</p> : own.adapted && own.adapted.from !== own.text ? <p className="social-over small">You changed the post after these versions were made.</p> : null}
      {set ? (
        <>
          <SegTabs value={platform} onChange={setPlatform} items={(["threads", "x", "telegram", "instagram"] as const).map((p) => ({ value: p, label: <><Icon icon={PLATFORM_ICON[p]} size={14} />{PLATFORM_NAME[p]}</> }))} />
          {platform === "threads" ? <ChainCard title="Threads" platform="threads" value={set.threads} onChange={(threads) => change({ threads })} noChain="Your text fits in one post." /> : null}
          {platform === "x" ? <ChainCard title="X (Twitter)" platform="x" value={set.x} onChange={(x) => change({ x })} noChain="Your text fits in one post." /> : null}
          {platform === "telegram" ? <Piece label="Post" platform="telegram" rows={8} value={set.telegram} onChange={(telegram) => change({ telegram })} /> : null}
          {platform === "instagram" ? <Piece label="Caption" platform="instagram" rows={8} value={set.instagram.caption} onChange={(caption) => change({ instagram: { ...set.instagram, caption } })} /> : null}
          {JSON.stringify(set) !== saved ? <div><Button variant="outline" size="sm" onClick={() => act(() => api(`/api/texts/${own.id}`, "PUT", { set }))}>Save versions</Button></div> : null}
        </>
      ) : <p className="muted small">Nothing yet. Where your text fits, it goes out word for word.</p>}
      <p className="muted small">{style ? <><span>Style in your voice:</span> <b>{style}</b></> : null}{own.translation ? <span>A translation. The voice doesn't learn from it.</span> : awaitsLearning(own) ? <span>Not in the voice yet</span> : null}</p>
    </div>
  );
}

/** A piece of the material that goes into the post with one click. */
function Take({ value, text, insert, className = "", children }: { value: string; text: string; insert: (piece: string) => void; className?: string; children?: React.ReactNode }) {
  const used = text.includes(value);
  return <button type="button" className={`texts-take ${className} ${used ? "used" : ""}`} title={used ? "Already in your post" : "Put it into your post"} onClick={() => insert(value)}><span aria-hidden="true" className="texts-take-mark">{used ? "✓" : "+"}</span><span className="texts-take-body">{children ?? value}</span></button>;
}

const BASIS: Record<TopicResearch["facts"]["numbers"][number]["basis"], string> = { measured: "measured", calculated: "calculated", estimated: "estimate", claimed: "not checked" };

/** Ideas, facts, examples and media of a topic, beside the post. */
function MaterialPanel({ topic, research, sets, hasVoice, tab, setTab, text, insert, start, reload, media, mediaCount }: { media: React.ReactNode; mediaCount: number; topic: Suggestion; research?: TopicResearch; sets: ExampleSet[]; hasVoice: boolean; tab: Material; setTab: (tab: Material) => void; text: string; insert: (piece: string) => void; start: (example: string) => void; reload: () => Promise<void> }) {
  const [shape, setShape] = usePersistent<ExampleShape>("exampleShape", "variants");
  const [inVoice, setInVoice] = usePersistent("examplesInVoice", true);
  const [focus, setFocus] = usePersistent(`textFocus.${topic.id}`, "");
  const [err, setErr] = useState("");
  const failed = (j: Job) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reload(); };
  const collecting = useJob(failed);
  const writing = useJob((j) => { failed(j); if (j.status === "done") setTab("examples"); });
  const act = async (work: () => Promise<unknown>) => { setErr(""); try { await work(); } catch (e) { setErr((e as Error).message); } };
  const collect = () => {
    if (research && !confirm("Collect again? The new facts and ideas replace these. Your notes stay.")) return;
    void act(() => collecting.start("/api/texts/research", { suggestionId: topic.id, focus }));
  };
  const write = (idea?: string) => act(() => writing.start("/api/texts/examples", { suggestionId: topic.id, shape, idea, focus, voice: hasVoice && inVoice }));
  const thinking = useJob(failed);
  const suggest = () => act(() => thinking.start("/api/texts/ideas", { suggestionId: topic.id, focus }));
  const focusField = <label>What to write about<textarea className="texts-focus" rows={2} value={focus} placeholder="Optional. For example: one post for each service, with what it is, what it offers, its price and what went wrong" onChange={(e) => setFocus(e.target.value)} /></label>;
  const total = sets.reduce((n, s) => n + s.examples.length, 0);
  const tabLabel = (name: string, count: number) => <><span>{name}</span>{count ? <span className="texts-count">{count}</span> : null}</>;
  const invite = (
    <div className="texts-invite">
      <p>The agent reads the commits, the code and your conversations with agents about this work. It returns facts with figures and several posts you could write.</p>
      {focusField}
      <div className="row"><Button disabled={collecting.running} onClick={collect}>{collecting.running ? "Collecting facts…" : "Collect facts and post ideas"}</Button><AgentPicker task="research" /></div>
      <p className="muted small">One longer run.</p>
    </div>
  );
  return (
    <aside className="texts-material" aria-label="Material">
      <div className="texts-material-tabs">
        <SegTabs variant="line" value={tab} onChange={setTab} items={[{ value: "ideas", label: tabLabel("Ideas", research?.ideas.length ?? 0) }, { value: "facts", label: tabLabel("Facts", 0) }, { value: "examples", label: tabLabel("Examples", total) }, { value: "media", label: tabLabel("Media", mediaCount) }]} />
      </div>
      <div className="texts-material-body" key={tab}>
        {err ? <div className="error small">{err}</div> : null}
        {tab === "ideas" && research ? (
          <div className="texts-example-tools">
            {focusField}
            <div className="row"><Button variant="outline" size="sm" disabled={thinking.running} onClick={suggest}>{thinking.running ? "Looking for ideas…" : "Suggest other ideas"}</Button><AgentPicker task="ideas" /></div>
          </div>
        ) : null}
        {tab === "ideas" ? research ? research.ideas.map((idea, i) => {
          const made = sets.filter((s) => s.idea === idea.title).length;
          return (
            <details key={`${research.writtenAt}-${idea.title}`} className="texts-fold" name="texts-idea" open={i === 0}>
              <summary><span className="texts-mark tone-violet">{i + 1}</span><span className="texts-fold-title">{idea.title}</span></summary>
              <p>{idea.angle}</p>
              {idea.opening ? <div><div className="label">First line</div><Take className="texts-opening" value={idea.opening} text={text} insert={insert} /></div> : null}
              <div><div className="label">What to put in</div>{idea.facts.map((f, k) => <Take key={k} value={f} text={text} insert={insert} />)}</div>
              <div className="row">
                <Button variant="outline" size="sm" disabled={writing.running} onClick={() => write(idea.title)}>{writing.running ? "Writing examples…" : "Show me an example"}</Button>
                <AgentPicker task="examples" />
                {made ? <Button variant="link" size="sm" onClick={() => setTab("examples")}>See its examples</Button> : null}
              </div>
            </details>
          );
        }) : invite : null}
        {tab === "facts" ? research ? <Facts topic={topic} research={research} text={text} insert={insert} reload={reload} act={act} footer={<><Button variant="outline" size="sm" disabled={collecting.running} onClick={collect}>{collecting.running ? "Collecting facts…" : "Collect again"}</Button><AgentPicker task="research" /></>} /> : invite : null}
        {tab === "media" ? <div className="text-media">{media}</div> : null}
        {tab === "examples" ? (
          <>
            <div className="texts-example-tools">
              {focusField}
              <div className="row">
                <Button variant={total ? "outline" : "default"} size="sm" disabled={writing.running} onClick={() => write()}>{writing.running ? "Writing examples…" : total ? "Write more examples" : "Write examples"}</Button>
                <AgentPicker task="examples" />
              </div>
              <div className="row">
                <label className="inline-field">As
                  <select value={shape} onChange={(e) => setShape(e.target.value as ExampleShape)}>
                    <option value="variants">separate posts</option>
                    <option value="series">a series</option>
                  </select>
                </label>
                {hasVoice ? <label className="inline-field"><input type="checkbox" checked={inVoice} onChange={(e) => setInVoice(e.target.checked)} />In my voice</label> : null}
              </div>
              {research ? null : <p className="muted small">Collect the facts first, or the examples stay thin.</p>}
            </div>
            {sets.map((set, k) => (
              <div key={set.id} className="texts-set">
                <div className="row">
                  <span className="muted small grow">{set.idea ? <span>{set.idea}</span> : set.shape === "series" ? "Series" : "Separate posts"} · {shortTime(set.createdAt)}{set.by ? <> · <span>{byName(set.by)}</span></> : null}</span>
                  <Button variant="ghost" size="xs" title="Delete examples" onClick={() => { if (confirm("Delete these examples?")) void act(async () => { await api(`/api/texts/examples/${set.id}`, "DELETE"); await reload(); }); }}>Delete</Button>
                </div>
                {set.focus ? <p className="muted small">{set.focus}</p> : null}
                {set.examples.map((e, i) => (
                  <details key={i} className="texts-fold" name="texts-example" open={k === 0 && i === 0}>
                    <summary><span className="texts-mark tone-blue">{i + 1}</span><span className="texts-fold-title">{e.angle}</span><span className="texts-count">{[...e.text].length}</span></summary>
                    <p className="texts-body">{e.text}</p>
                    <div><Button variant="outline" size="sm" onClick={() => start(e.text)}>Start from this</Button></div>
                  </details>
                ))}
              </div>
            ))}
          </>
        ) : null}
      </div>
    </aside>
  );
}

function Facts({ topic, research, text, insert, reload, act, footer }: { topic: Suggestion; research: TopicResearch; text: string; insert: (piece: string) => void; reload: () => Promise<void>; act: (work: () => Promise<unknown>) => Promise<void>; footer: React.ReactNode }) {
  // Kept in the browser until saved, because the other tabs take this one off the page.
  const [unsaved, setNotes] = usePersistent<string | null>(`notesDraft.${topic.id}`, null);
  const notes = unsaved ?? research.notes ?? "";
  const notesField = useRef<HTMLTextAreaElement>(null);
  const f = research.facts;
  const take = (value: string, children?: React.ReactNode, key?: React.Key) => <Take key={key ?? value} value={value} text={text} insert={insert}>{children}</Take>;
  const fold = (title: string, tone: Tone, icon: IconData, count: number, body: React.ReactNode, open = false) => (count ? <details className={`texts-fold tone-${tone}`} open={open}><summary><span className={`texts-mark tone-${tone}`}><Icon icon={icon} /></span><span className="texts-fold-title">{title}</span><span className="texts-count">{count}</span></summary>{body}</details> : null);
  const list = (items: string[]) => <div>{items.map((t, i) => take(t, undefined, i))}</div>;
  const answer = (question: string) => {
    setNotes(`${notes.trim() ? `${notes.trim()}\n\n` : ""}${question}\n`);
    requestAnimationFrame(() => { const el = notesField.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); el?.scrollIntoView({ block: "center" }); });
  };
  return (
    <>
      {fold("Figures", "blue", ChartBarBigIcon, f.numbers.length, <div className="texts-figures">{f.numbers.map((n, i) => <Take key={i} className={`texts-figure basis-${n.basis} ${n.value.length > 12 ? "long" : ""}`} value={`${n.what}: ${n.value}`} text={text} insert={insert}><b>{n.value}</b><span>{n.what}</span><small title={n.source}>{BASIS[n.basis]}</small></Take>)}</div>, true)}
      {fold("What went wrong", "red", Alert02Icon, f.setbacks.length, list(f.setbacks))}
      {fold("How it works", "violet", Wrench01Icon, f.how.length, list(f.how))}
      {fold("Cost", "green", Coins01Icon, f.cost.length, list(f.cost))}
      {fold("What happened", "sand", Clock01Icon, f.steps.length, <div className="texts-steps">{f.steps.map((s, i) => <React.Fragment key={i}>{s.date === f.steps[i - 1]?.date ? null : <div className="texts-step-date">{s.date}</div>}<Take value={s.text} text={text} insert={insert}><span title={s.source}>{s.text}</span></Take></React.Fragment>)}</div>)}
      {fold("Before and now", "sand", GitCompareIcon, Number(!!f.before) + Number(!!f.after), <div>{f.before ? take(f.before, <><span className="label">Before</span><br /><span>{f.before}</span></>, "before") : null}{f.after ? take(f.after, <><span className="label">Now</span><br /><span>{f.after}</span></>, "after") : null}</div>)}
      {fold("Only you know", "amber", BubbleChatQuestionIcon, f.unknowns.length, <ul className="texts-questions">{f.unknowns.map((q, i) => <li key={i}><span>{q}</span><Button variant="outline" size="xs" onClick={() => answer(q)}>Answer</Button></li>)}</ul>)}
      {fold("Keep out of posts", "grey", SquareLock02Icon, f.keepOut.length, <ul className="social-slides">{f.keepOut.map((t, i) => <li key={i}>{t}</li>)}</ul>)}
      <div className="texts-notes">
        <label>Add or correct<textarea ref={notesField} rows={4} value={notes} placeholder="Answers to the open questions, details the agent couldn't know, mistakes in the facts." onChange={(e) => setNotes(e.target.value)} /></label>
        <div className="row"><Button variant="outline" size="sm" disabled={notes.trim() === (research.notes ?? "")} onClick={() => act(async () => { await api(`/api/texts/research/${topic.id}`, "PUT", { notes }); await reload(); setNotes(null); })}>Save notes</Button><span className="muted small">Your notes outrank the facts above.</span></div>
      </div>
      <div className="row texts-notes">{footer}<span className="muted small">Collected: {shortTime(research.writtenAt)}{research.by ? <> · <span>{byName(research.by)}</span></> : null}</span></div>
    </>
  );
}

function VoicePanel({ info, reload }: { info: VoiceInfo; reload: () => Promise<void> }) {
  const [err, setErr] = useState("");
  const job = useJob((j) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reload(); });
  const learn = async (all: boolean) => { setErr(""); try { await job.start("/api/texts/voice/learn", { all }); } catch (e) { setErr((e as Error).message); } };
  const { voice, waiting, texts } = info;
  return (
    <div className="texts-voice">
      <section className="texts-topic-page">
      <h3>How I write</h3>
      <p>Studio sorts the posts you write into styles and keeps them as your voice. It covers all projects.</p>
      <div className="row">
        <Button disabled={job.running || !waiting} onClick={() => learn(false)}>{job.running ? "Reading your posts…" : "Learn from new posts"}</Button>
        <AgentPicker task="voice" />
        <span className="muted small">New posts: {waiting}</span>
        {voice && texts.length ? <Button variant="ghost" size="sm" disabled={job.running} onClick={() => { if (confirm("Read all your posts again and replace the styles?")) void learn(true); }}>Start over from all posts</Button> : null}
      </div>
      {err ? <div className="error">{err}</div> : null}
      {!voice ? <p className="muted">{texts.length ? "No styles yet. All new posts are read in one agent run, so you can collect several first." : "No posts of yours yet. Write the first one under Topics."}</p> : (
        <>
          <p className="muted small">Last learned: {shortTime(voice.learnedAt)}</p>
          {voice.common.length ? <div className="materials-box"><div className="label">In every style</div><ul className="social-slides">{voice.common.map((h, i) => <li key={i}>{h}</li>)}</ul></div> : null}
          {voice.styles.map((s) => {
            const mine = texts.filter((t) => t.styleId === s.id);
            return (
              <div key={s.id} className="materials-box">
                <h3>{s.name}</h3>
                <p>{s.description}</p>
                <ul className="social-slides">{s.habits.map((h, i) => <li key={i}>{h}</li>)}</ul>
                {mine.length ? <details><summary>Posts in this style: {mine.length}</summary>{mine.map((t) => <p key={t.id} className="texts-body texts-example">{t.text}</p>)}</details> : null}
              </div>
            );
          })}
        </>
      )}
      </section>
      <section className="texts-topic-page"><Samples samples={info.samples ?? []} reload={reload} /></section>
    </div>
  );
}

/** Other people's posts the developer likes. */
function Samples({ samples, reload }: { samples: VoiceSample[]; reload: () => Promise<void> }) {
  const [url, setUrl] = usePersistent("sampleUrl", "");
  const [text, setText] = usePersistent("sampleText", "");
  const [note, setNote] = usePersistent("sampleNote", "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const job = useJob((j) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reload(); });
  const act = async (work: () => Promise<unknown>) => { setErr(""); setBusy(true); try { await work(); await reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const waiting = samples.filter((s) => !s.analysis).length;
  return (
    <>
      <h3>Posts I like</h3>
      <details className="materials-box" open={!samples.length}>
      <summary>Add a channel or a post</summary>
      <form className="texts-topic-page" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api("/api/texts/samples", "POST", { url, text, note }); setUrl(""); setText(""); setNote(""); }); }}>
        <label>Link to a channel or a post<input value={url} placeholder="https://t.me/channel" onChange={(e) => setUrl(e.target.value)} /></label>
        <p className="muted small">Studio reads public Telegram channels, Bluesky, single posts on X and blog pages. Threads, Instagram, Facebook and LinkedIn don't allow it, so paste the text.</p>
        <label>Or the text itself<textarea rows={4} value={text} placeholder="Separate several posts with a line of ---" onChange={(e) => setText(e.target.value)} /></label>
        <label>What I like about it<input value={note} placeholder="Optional: the tone, the detail, how it starts" onChange={(e) => setNote(e.target.value)} /></label>
        <div className="row"><Button type="submit" disabled={busy || (!url.trim() && !text.trim())}>{busy ? "Adding…" : "Add example"}</Button></div>
      </form>
      </details>
      {err ? <div className="error">{err}</div> : null}
      {samples.length ? (
        <div className="row">
          <Button variant="outline" disabled={job.running || !waiting} onClick={() => { setErr(""); job.start("/api/texts/samples/read").catch((e: Error) => setErr(e.message)); }}>{job.running ? "Reading the examples…" : "Work out what makes them good"}</Button>
          <AgentPicker task="samples" />
          <span className="muted small">New examples: {waiting}</span>
        </div>
      ) : null}
      {samples.map((s) => (
        <div key={s.id} className="materials-box">
          <div className="row">
            <div className="label grow">{s.url ? <a href={/^https?:/i.test(s.url) ? s.url : `https://${s.url}`} target="_blank" rel="noreferrer">{s.title}</a> : <span>{s.title}</span>}</div>
            <Button variant="ghost" size="sm" onClick={() => { if (confirm("Delete this example?")) void act(() => api(`/api/texts/samples/${s.id}`, "DELETE")); }}>Delete example</Button>
          </div>
          {s.note ? <p>{s.note}</p> : null}
          {s.analysis ? <><p>{s.analysis.summary}</p><ul className="social-slides">{s.analysis.habits.map((h, i) => <li key={i}>{h}</li>)}</ul></> : <p className="muted small">Not worked out yet.</p>}
          <details><summary>Posts: {s.posts.length}</summary>{s.posts.map((p, i) => <p key={i} className="texts-body texts-example">{p}</p>)}</details>
        </div>
      ))}
    </>
  );
}
