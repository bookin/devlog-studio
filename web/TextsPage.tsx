import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SegTabs } from "@/components/seg-tabs";
import { api, fmtDate, projectHref, shortTime, useJob, type AppState, type Job } from "./api";
import { usePersistent } from "./persistent";
import { JOB_FINISHED } from "./JobDock";
import { ChainCard, Piece } from "./SocialStep";
import type { Suggestion } from "../shared/types";
import { awaitsLearning, platformsToFit, type ExampleSet, type ExampleShape, type MadeBy, type OwnText, TEXT_TASKS, type TextAgent, type TextAgentsInfo, type TextTask, type TopicResearch, type Voice, type VoiceSample } from "../shared/writing";
import type { SocialSet } from "../shared/social";

interface Texts { own: OwnText[]; examples: ExampleSet[]; research?: TopicResearch[] }
interface VoiceInfo { voice: Voice | null; samples?: VoiceSample[]; waiting: number; texts: Array<{ id: string; styleId?: string; text: string; createdAt: string }> }
const AGENT_NAME: Record<TextAgent, string> = { claude: "Claude", codex: "Codex" };
const byName = (by: MadeBy) => `${AGENT_NAME[by.agent]}${by.model ? ` ${by.model}` : ""}`;
const AgentsContext = React.createContext<TextAgentsInfo | null>(null);
/** Who will do a task, next to the button that starts it. Leads to where that is chosen. */
function Doer({ task }: { task: TextTask }) {
  const info = React.useContext(AgentsContext);
  return info ? <a className="tag small" href={projectHref("/texts/agents")} title="Choose who does this">{byName(info.resolved[task])}</a> : null;
}
type Filter = "open" | "written" | "all";

/** Topics to write about, with the developer's own posts, examples to start from and the voice learned from what they wrote. */
export function TextsPage({ state, path, reload }: { state: AppState; path: string; reload: () => Promise<void> }) {
  const [texts, setTexts] = useState<Texts | null>(null);
  const [voice, setVoice] = useState<VoiceInfo | null>(null);
  const [agents, setAgents] = useState<TextAgentsInfo | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      const [t, v, a] = await Promise.all([api<Texts>("/api/texts"), api<VoiceInfo>("/api/texts/voice"), api<TextAgentsInfo>("/api/texts/agents")]);
      setTexts(t); setVoice(v); setAgents(a);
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
    <AgentsContext.Provider value={agents}>
    <div className="panel pad texts-page">
      <div className="row">
        <SegTabs value={onVoice ? "voice" : onAgents ? "agents" : "topics"} onChange={(v) => { location.hash = projectHref(v === "topics" ? "/texts" : `/texts/${v}`); }} items={[{ value: "topics", label: "Topics" }, { value: "voice", label: "My voice" }, { value: "agents", label: "Who does what" }]} />
      </div>
      {err ? <div className="error">{err}</div> : null}
      {!texts || !voice || !agents ? (err ? null : <p className="muted">Loading…</p>) : onAgents ? <AgentsPanel info={agents} onSaved={setAgents} /> : onVoice ? <VoicePanel info={voice} reload={load} /> : (
        <div className="texts-columns">
          <TopicList topics={state.suggestions} texts={texts} current={id} reload={reload} />
          {topic ? <TopicTexts key={topic.id} topic={topic} texts={texts} voice={voice.voice} hasVoice={!!voice.voice || !!voice.samples?.some((s) => s.analysis)} reload={load} /> : <p className="muted">Choose a topic to write about it.</p>}
        </div>
      )}
    </div>
    </AgentsContext.Provider>
  );
}

const TASK: Record<TextTask, { name: string; what: string }> = {
  research: { name: "Collect facts and ideas", what: "Reads the commits, the code and your conversations with agents. The longest run." },
  examples: { name: "Write examples", what: "Writes posts from the collected facts, or from the code when there are none." },
  adapt: { name: "Fit to platforms", what: "Shortens or splits your post where it's too long." },
  voice: { name: "Learn my voice", what: "Sorts your posts into styles." },
  samples: { name: "Read posts I like", what: "Works out what makes them good." },
};
/** Which agent and model does each task of this page. */
function AgentsPanel({ info, onSaved }: { info: TextAgentsInfo; onSaved: (info: TextAgentsInfo) => void }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = async (task: TextTask, choice: TextAgentsInfo["tasks"][TextTask]) => {
    setErr(""); setBusy(true);
    try { onSaved(await api<TextAgentsInfo>("/api/texts/agents", "PUT", { ...info.tasks, [task]: choice })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="texts-topic-page">
      <p>Nothing here runs by itself. Each task starts only from its button and uses the agent chosen here, in every project.</p>
      {err ? <div className="error">{err}</div> : null}
      {TEXT_TASKS.map((task) => {
        const { agent, model } = info.tasks[task];
        const models = agent ? [...new Set([...info.models[agent], ...(model ? [model] : [])])] : [];
        return (
          <div key={task} className="materials-box">
            <div><b>{TASK[task].name}</b><p className="muted small">{TASK[task].what}</p></div>
            <div className="row">
              <label className="inline-field">Agent
                <select disabled={busy} value={agent ?? ""} onChange={(e) => set(task, e.target.value ? { agent: e.target.value as TextAgent } : {})}>
                  <option value="">From global settings</option>
                  <option value="claude">Claude</option>
                  <option value="codex">Codex</option>
                </select>
              </label>
              {agent ? (
                <label className="inline-field">Model
                  <select disabled={busy} value={model ?? ""} onChange={(e) => set(task, { agent, ...(e.target.value ? { model: e.target.value } : {}) })}>
                    <option value="">Not chosen</option>
                    {models.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
              ) : null}
              <span className="muted small">Runs with: <b>{byName(info.resolved[task])}</b>{info.resolved[task].model ? null : <span>, the CLI's own default model</span>}</span>
            </div>
          </div>
        );
      })}
      <p className="muted small">The default agent and model for all of Studio are under <a href="#/settings">Global settings</a>.</p>
    </div>
  );
}

function TopicList({ topics, texts, current, reload }: { topics: Suggestion[]; texts: Texts; current?: string; reload: () => Promise<void> }) {
  const [filter, setFilter] = usePersistent<Filter>("textsFilter", "open");
  const [q, setQ] = useState("");
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  const written = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of texts.own) counts.set(t.suggestionId, (counts.get(t.suggestionId) ?? 0) + 1);
    return counts;
  }, [texts]);
  const shown = topics
    .filter((s) => (written.has(s.id) ? filter !== "open" : filter !== "written" && s.status !== "dismissed" && s.status !== "merged") || s.id === current)
    .filter((s) => !q || `${s.title} ${s.hook} ${s.summary}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.workDate.localeCompare(a.workDate) || b.appeal - a.appeal);
  const add = async () => {
    setErr("");
    try {
      const s = await api<Suggestion>("/api/suggestions", "POST", { title: title.trim(), workDate: fmtDate(new Date()) });
      setTitle("");
      await reload();
      location.hash = projectHref(`/texts/${s.id}`);
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="texts-topics">
      <SegTabs value={filter} onChange={setFilter} items={[{ value: "open", label: "To write" }, { value: "written", label: "Written" }, { value: "all", label: "All" }]} />
      <input placeholder="Search" aria-label="Search topics" value={q} onChange={(e) => setQ(e.target.value)} />
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (title.trim()) void add(); }}>
        <input className="grow" placeholder="A topic of your own" aria-label="A topic of your own" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Button variant="outline" size="sm" type="submit" disabled={!title.trim()}>Add</Button>
      </form>
      {err ? <div className="error small">{err}</div> : null}
      {shown.map((s) => (
        <a key={s.id} className={`texts-topic ${s.id === current ? "current" : ""}`} aria-current={s.id === current ? "page" : undefined} href={projectHref(`/texts/${s.id}`)}>
          <span>{s.title}</span>
          <span className="muted small">{s.workDate}{written.has(s.id) ? <span className="tag texts-written">Written: {written.get(s.id)}</span> : null}</span>
        </a>
      ))}
      {!shown.length ? <p className="muted">No topics here. The Calendar finds them in your work, or add your own above.</p> : null}
    </div>
  );
}

function TopicTexts({ topic, texts, voice, hasVoice, reload }: { topic: Suggestion; texts: Texts; voice: Voice | null; hasVoice: boolean; reload: () => Promise<void> }) {
  // Kept in the browser, so closing the page doesn't lose an unfinished post.
  const [draft, setDraft] = usePersistent(`textDraft.${topic.id}`, "");
  const [shape, setShape] = usePersistent<ExampleShape>("exampleShape", "variants");
  const [inVoice, setInVoice] = usePersistent("examplesInVoice", true);
  const [err, setErr] = useState("");
  const research = texts.research?.find((r) => r.suggestionId === topic.id);
  const job = useJob((j: Job) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reload(); });
  const act = async (work: () => Promise<unknown>) => { setErr(""); try { await work(); } catch (e) { setErr((e as Error).message); } };
  const own = texts.own.filter((t) => t.suggestionId === topic.id);
  const sets = texts.examples.filter((s) => s.suggestionId === topic.id);
  const write = (idea?: string) => act(() => job.start("/api/texts/examples", { suggestionId: topic.id, shape, idea, voice: hasVoice && inVoice }));
  const start = (text: string) => {
    if (draft.trim() && !confirm("Replace the text you are writing with this example?")) return;
    setDraft(text);
    document.getElementById("own-draft")?.focus();
  };
  return (
    <div className="texts-topic-page">
      <div>
        <h2>{topic.title}</h2>
        {topic.summary ? <p>{topic.summary}</p> : null}
        {topic.whyItMatters ? <p className="muted">{topic.whyItMatters}</p> : null}
      </div>
      {err ? <div className="error">{err}</div> : null}
      <Research topic={topic} research={research} examples={sets} writing={job.running} onWrite={write} reload={reload} />
      <div className="materials-box">
        <label>{own.length ? "Write another post" : "Write your post"}<textarea id="own-draft" rows={9} value={draft} placeholder="In your own words. One topic can have several posts." onChange={(e) => setDraft(e.target.value)} /></label>
        <div className="row">
          <Button disabled={!draft.trim()} onClick={() => act(async () => { await api("/api/texts", "POST", { suggestionId: topic.id, text: draft }); setDraft(""); await reload(); })}>Save post</Button>
          <span className="muted small">An unsaved text stays in this browser.</span>
        </div>
      </div>
      {own.length ? <h3>My posts</h3> : null}
      {own.map((t) => <OwnTextCard key={t.id} own={t} style={voice?.styles.find((s) => s.id === t.styleId)?.name} reload={reload} />)}
      <h3>Examples</h3>
      <div className="row">
        <Button variant="outline" disabled={job.running} onClick={() => write()}>{job.running ? "Writing examples…" : sets.length ? "Write more examples" : "Write examples"}</Button>
        <Doer task="examples" />
        <label className="inline-field">As
          <select value={shape} onChange={(e) => setShape(e.target.value as ExampleShape)}>
            <option value="variants">separate posts</option>
            <option value="series">a series</option>
          </select>
        </label>
        {hasVoice ? <label className="inline-field"><input type="checkbox" checked={inVoice} onChange={(e) => setInVoice(e.target.checked)} />In my voice</label> : null}
        <span className="muted small">{research ? "One agent run. It uses the collected facts." : "Collect the facts first, or the examples stay thin."}</span>
      </div>
      {sets.map((set) => (
        <div key={set.id} className="materials-box">
          <div className="row">
            <span className="muted small grow">{set.idea ? <span>{set.idea}</span> : set.shape === "series" ? "Series" : "Separate posts"} · {shortTime(set.createdAt)}{set.by ? <> · <span>{byName(set.by)}</span></> : null}</span>
            <Button variant="ghost" size="sm" onClick={() => { if (confirm("Delete these examples?")) void act(async () => { await api(`/api/texts/examples/${set.id}`, "DELETE"); await reload(); }); }}>Delete examples</Button>
          </div>
          {set.examples.map((e, i) => (
            <div key={i} className="texts-example">
              <div className="label">{i + 1}. <span>{e.angle}</span></div>
              <p className="texts-body">{e.text}</p>
              <div><Button variant="outline" size="xs" onClick={() => start(e.text)}>Start from this</Button></div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const BASIS: Record<TopicResearch["facts"]["numbers"][number]["basis"], string> = { measured: "measured", calculated: "calculated", estimated: "estimate", claimed: "not checked" };

/** What is known about a topic, and the posts it could become. */
function Research({ topic, research, examples, writing, onWrite, reload }: { topic: Suggestion; research?: TopicResearch; examples: ExampleSet[]; writing: boolean; onWrite: (idea: string) => void; reload: () => Promise<void> }) {
  const [err, setErr] = useState("");
  const [notes, setNotes] = useState(research?.notes ?? "");
  useEffect(() => setNotes(research?.notes ?? ""), [research?.notes]);
  const job = useJob((j) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reload(); });
  const collect = async () => {
    if (research && !confirm("Collect again? The new facts and ideas replace these. Your notes stay.")) return;
    setErr("");
    try { await job.start("/api/texts/research", { suggestionId: topic.id }); } catch (e) { setErr((e as Error).message); }
  };
  const saveNotes = async () => { setErr(""); try { await api(`/api/texts/research/${topic.id}`, "PUT", { notes }); await reload(); } catch (e) { setErr((e as Error).message); } };
  const f = research?.facts;
  const list = (title: string, items: string[]) => (items.length ? <div><div className="label">{title}</div><ul className="social-slides">{items.map((t, i) => <li key={i}>{t}</li>)}</ul></div> : null);
  return (
    <>
      <div className="row">
        <Button variant={research ? "outline" : "default"} disabled={job.running} onClick={collect}>{job.running ? "Collecting facts…" : research ? "Collect again" : "Collect facts and post ideas"}</Button>
        <Doer task="research" />
        <span className="muted small">{research ? <>Collected: {shortTime(research.writtenAt)}{research.by ? <> · <span>{byName(research.by)}</span></> : null}</> : "The agent reads the commits, the code and your conversations with agents about this work. One longer run."}</span>
      </div>
      {err ? <div className="error small">{err}</div> : null}
      {research && f ? (
        <>
          <h3>What you could post</h3>
          {research.ideas.map((idea, i) => (
            <div key={i} className="materials-box">
              <div className="label">{i + 1}. <span>{idea.title}</span></div>
              <p>{idea.angle}</p>
              {idea.opening ? <p className="muted">{idea.opening}</p> : null}
              <ul className="social-slides">{idea.facts.map((t, k) => <li key={k}>{t}</li>)}</ul>
              <div className="row">
                <Button variant="outline" size="sm" disabled={writing} onClick={() => onWrite(idea.title)}>Write this post</Button>
                <Doer task="examples" />
                {examples.some((s) => s.idea === idea.title) ? <span className="muted small">Its examples are below.</span> : null}
              </div>
            </div>
          ))}
          <details className="materials-box" open>
            <summary>All facts</summary>
            <div className="texts-facts">
              {f.before ? <div><div className="label">Before</div><p>{f.before}</p></div> : null}
              {f.steps.length ? <div><div className="label">What happened</div><ul className="social-slides">{f.steps.map((s, i) => <li key={i}><span className="muted">{s.date}</span> <span>{s.text}</span> <span className="muted small">{s.source}</span></li>)}</ul></div> : null}
              {list("How it works", f.how)}
              {f.numbers.length ? <div><div className="label">Figures</div><div className="texts-numbers">{f.numbers.map((n, i) => <React.Fragment key={i}><span>{n.what}</span><b>{n.value}</b><span className="muted small"><span>{BASIS[n.basis]}</span> · <span>{n.source}</span></span></React.Fragment>)}</div></div> : null}
              {list("Cost", f.cost)}
              {list("What went wrong", f.setbacks)}
              {f.after ? <div><div className="label">Now</div><p>{f.after}</p></div> : null}
              {list("Only you know", f.unknowns)}
              {list("Keep out of posts", f.keepOut)}
            </div>
          </details>
          <div className="materials-box">
            <label>Add or correct<textarea rows={3} value={notes} placeholder="Answers to the open questions, details the agent couldn't know, mistakes in the facts." onChange={(e) => setNotes(e.target.value)} /></label>
            <div className="row"><Button variant="outline" size="sm" disabled={notes.trim() === (research.notes ?? "")} onClick={saveNotes}>Save notes</Button><span className="muted small">Your notes outrank the facts above.</span></div>
          </div>
        </>
      ) : null}
    </>
  );
}

/** One post the developer wrote, with its versions for the platforms. */
function OwnTextCard({ own, style, reload }: { own: OwnText; style?: string; reload: () => Promise<void> }) {
  const [text, setText] = useState(own.text);
  const [set, setSet] = useState<SocialSet | undefined>(own.adapted?.set);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => setText(own.text), [own.text]);
  const saved = JSON.stringify(own.adapted?.set);
  useEffect(() => setSet(own.adapted?.set), [saved, own.adapted?.writtenAt]);
  const setDirty = JSON.stringify(set) !== saved;
  const dirty = text !== own.text;
  const job = useJob((j) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); else if (j.status === "done") setOpen(true); void reload(); });
  const act = async (work: () => Promise<unknown>) => { setErr(""); try { await work(); await reload(); } catch (e) { setErr((e as Error).message); } };
  const save = () => api(`/api/texts/${own.id}`, "PUT", { text });
  const fit = () => {
    if (own.adapted && !confirm("Make the versions again? They replace the current ones, with your edits.")) return;
    void act(async () => { if (dirty) await save(); await job.start(`/api/texts/${own.id}/adapt`); });
  };
  const change = (patch: Partial<SocialSet>) => set && setSet({ ...set, ...patch });
  return (
    <div className="materials-box">
      <div className="muted small">{shortTime(own.createdAt)}{style ? <span className="tag texts-written">{style}</span> : null}{awaitsLearning(own) ? <span className="tag texts-written">Not in the voice yet</span> : null}</div>
      <textarea aria-label="My post" rows={Math.min(16, Math.max(4, text.split("\n").length + 2))} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row">
        <Button variant="outline" size="sm" disabled={!dirty || !text.trim()} onClick={() => act(save)}>Save changes</Button>
        <Button variant="outline" size="sm" disabled={job.running || !text.trim()} title="Your text goes out word for word where it fits. The agent only shortens or splits it for platforms with a smaller limit." onClick={fit}>{job.running ? "Fitting…" : own.adapted ? "Fit to platforms again" : "Fit to platforms"}</Button>
        {platformsToFit(text.trim()).length ? <Doer task="adapt" /> : null}
        {own.adapted ? <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide versions" : "Show versions"}</Button> : null}
        <Button variant="ghost" size="sm" onClick={() => { if (confirm("Delete this post? This can't be undone.")) void act(() => api(`/api/texts/${own.id}`, "DELETE")); }}>Delete post</Button>
      </div>
      {err ? <div className="error small">{err}</div> : null}
      {open && set && own.adapted ? (
        <>
          {own.adapted.from !== own.text ? <p className="social-over small">You changed the post after these versions were made.</p> : null}
          <ChainCard title="Threads" platform="threads" value={set.threads} onChange={(threads) => change({ threads })} noChain="Your text fits in one post." />
          <ChainCard title="X (Twitter)" platform="x" value={set.x} onChange={(x) => change({ x })} noChain="Your text fits in one post." />
          <div className="materials-box"><div className="label">Telegram</div><Piece label="Post" platform="telegram" rows={8} value={set.telegram} onChange={(telegram) => change({ telegram })} /></div>
          <div className="materials-box"><div className="label">Instagram</div><Piece label="Caption" platform="instagram" rows={8} value={set.instagram.caption} onChange={(caption) => change({ instagram: { ...set.instagram, caption } })} /></div>
          <div className="row"><Button variant="outline" size="sm" disabled={!setDirty} onClick={() => act(() => api(`/api/texts/${own.id}`, "PUT", { set }))}>Save versions</Button></div>
        </>
      ) : null}
    </div>
  );
}

function VoicePanel({ info, reload }: { info: VoiceInfo; reload: () => Promise<void> }) {
  const [err, setErr] = useState("");
  const job = useJob((j) => { if (j.status === "failed") setErr(j.error ?? "The task failed"); void reload(); });
  const learn = async (all: boolean) => { setErr(""); try { await job.start("/api/texts/voice/learn", { all }); } catch (e) { setErr((e as Error).message); } };
  const { voice, waiting, texts } = info;
  return (
    <div className="texts-topic-page">
      <Samples samples={info.samples ?? []} reload={reload} />
      <h3>How I write</h3>
      <p>Studio sorts the posts you write into styles and keeps them as your voice. It covers all projects.</p>
      <div className="row">
        <Button disabled={job.running || !waiting} onClick={() => learn(false)}>{job.running ? "Reading your posts…" : "Learn from new posts"}</Button>
        <Doer task="voice" />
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
      <form className="materials-box" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api("/api/texts/samples", "POST", { url, text, note }); setUrl(""); setText(""); setNote(""); }); }}>
        <label>Link to a channel or a post<input value={url} placeholder="https://t.me/channel" onChange={(e) => setUrl(e.target.value)} /></label>
        <p className="muted small">Studio reads public Telegram channels, Bluesky, single posts on X and blog pages. Threads, Instagram, Facebook and LinkedIn don't allow it, so paste the text.</p>
        <label>Or the text itself<textarea rows={4} value={text} placeholder="Separate several posts with a line of ---" onChange={(e) => setText(e.target.value)} /></label>
        <label>What I like about it<input value={note} placeholder="Optional: the tone, the detail, how it starts" onChange={(e) => setNote(e.target.value)} /></label>
        <div className="row"><Button type="submit" disabled={busy || (!url.trim() && !text.trim())}>{busy ? "Adding…" : "Add example"}</Button></div>
      </form>
      {err ? <div className="error">{err}</div> : null}
      {samples.length ? (
        <div className="row">
          <Button variant="outline" disabled={job.running || !waiting} onClick={() => { setErr(""); job.start("/api/texts/samples/read").catch((e: Error) => setErr(e.message)); }}>{job.running ? "Reading the examples…" : "Work out what makes them good"}</Button>
          <Doer task="samples" />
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
