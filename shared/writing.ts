import { normalizeSocial, socialLength, SOCIAL_LIMIT, type SocialLanguage, type SocialPlatform, type SocialSet } from "./social.js";

/** The agent runs of the Texts page. Each can have its own agent and model. */
export const TEXT_TASKS = ["research", "ideas", "examples", "adapt", "translate", "voice", "samples"] as const;
export type TextTask = (typeof TEXT_TASKS)[number];
export type TextAgent = "claude" | "codex";
/** Without an agent, the task uses the one from the global settings. A model belongs to the chosen agent. */
export interface AgentChoice { agent?: TextAgent; model?: string }
export type TextAgents = Record<TextTask, AgentChoice>;
/** Who made a result. Without a model, the CLI used its own default. */
export interface MadeBy { agent: TextAgent; model?: string }
export interface TextAgentsInfo { tasks: TextAgents; /** Who does each task now, after the global settings. */ resolved: Record<TextTask, MadeBy>; defaultBy: MadeBy; models: Record<TextAgent, string[]> }

const MODEL_NAME = /^[a-z0-9][\w.:/[\]-]{0,99}$/i;
export function normalizeTextAgents(input: unknown): TextAgents {
  const all = (input ?? {}) as Record<string, any>;
  return Object.fromEntries(TEXT_TASKS.map((task) => {
    const { agent, model } = all[task] ?? {};
    if (agent !== "claude" && agent !== "codex") return [task, {}];
    return [task, { agent, ...(typeof model === "string" && MODEL_NAME.test(model) ? { model } : {}) }];
  })) as TextAgents;
}

/** How a set of examples hangs together: separate takes on the topic, or posts that continue one another. */
export type ExampleShape = "variants" | "series";
export interface Example { angle: string; text: string }
/** Posts the agent wrote to show how a topic could be told. */
export interface ExampleSet {
  id: string;
  createdAt: string;
  suggestionId: string;
  shape: ExampleShape;
  examples: Example[];
  /** The idea the examples follow, by its title. */
  idea?: string;
  /** What the developer asked the posts to be about. */
  focus?: string;
  by?: MadeBy;
}

/** A figure behind a topic, and how far it can be trusted. */
export interface TopicNumber { what: string; value: string; basis: "measured" | "calculated" | "estimated" | "claimed"; source: string }
/** A post that could be written about a topic. */
export interface PostIdea { title: string; angle: string; opening: string; facts: string[] }
/** What the agent found out about a topic: enough to write from without reading the work again. */
export interface TopicFacts {
  before: string;
  steps: Array<{ date: string; text: string; source: string }>;
  how: string[];
  numbers: TopicNumber[];
  cost: string[];
  setbacks: string[];
  after: string;
  /** Contradictions and gaps that only the developer can settle. */
  unknowns: string[];
  /** True, but not for a post: addresses, names, details of a weakness. */
  keepOut: string[];
}
export interface TopicResearch { suggestionId: string; writtenAt: string; facts: TopicFacts; ideas: PostIdea[]; /** The developer's additions and corrections. They outrank the facts. */ notes?: string; by?: MadeBy }

/** Posts by someone else that the developer likes, and what the agent saw in them. */
export interface VoiceSample {
  id: string;
  createdAt: string;
  url?: string;
  title: string;
  /** What the developer likes about them. */
  note: string;
  posts: string[];
  analysis?: { readAt: string; summary: string; habits: string[] };
}
/** A line of dashes separates pasted posts. */
export const pastedPosts = (text: string) => text.split(/^\s*-{3,}\s*$/m).map((p) => p.trim()).filter(Boolean);
/** A text made to fit each platform. `from` is the developer's text it was made from. */
export interface AdaptedText { writtenAt: string; from: string; set: SocialSet }
/** A post the developer wrote. A topic can have several. */
export interface OwnText {
  id: string;
  createdAt: string;
  updatedAt: string;
  suggestionId: string;
  text: string;
  adapted?: AdaptedText;
  /** The style the voice files this text under, and the text as it was when it was read for that. */
  styleId?: string;
  learnedFrom?: string;
  /** Set on a translation: the post it was made from, and that post's text at the time. The voice never learns from it. */
  translation?: { of: string; from: string; by?: MadeBy };
}

export interface VoiceStyle { id: string; name: string; description: string; habits: string[] }
/** How the developer writes, learned from their own texts in every project. */
export interface Voice { learnedAt: string; common: string[]; styles: VoiceStyle[] }

/** Whether the voice has yet to read this text, or read an earlier version of it. */
export const awaitsLearning = (t: OwnText) => t.learnedFrom !== t.text;

/** A post is translated into the other one of the two languages. */
export const translationTarget = (text: string): SocialLanguage => (languageOf(text) === "ru" ? "en" : "ru");

/** Texts are grouped by language when a length limit has them shortened. */
export const languageOf = (text: string): SocialLanguage => (/[а-яё]/i.test(text) ? "ru" : "en");

const PLATFORMS = Object.keys(SOCIAL_LIMIT) as SocialPlatform[];
/** The platforms whose limit the text exceeds. On all others it goes out word for word. */
export const platformsToFit = (text: string) => PLATFORMS.filter((p) => socialLength(p, text) > SOCIAL_LIMIT[p]);

/** The developer's text wherever it fits, and the agent's shorter versions elsewhere. */
export function adaptedSet(text: string, shorter: Record<string, unknown> = {}): SocialSet {
  const fit = platformsToFit(text);
  const long = normalizeSocial({ ru: { threads: shorter.threads, x: shorter.x, telegram: shorter.telegram, instagram: { caption: shorter.instagram } } }).ru;
  const chain = (p: "threads" | "x") => (fit.includes(p) ? long[p] : { single: text, chain: [] });
  return {
    threads: chain("threads"),
    x: chain("x"),
    telegram: fit.includes("telegram") ? long.telegram : text,
    instagram: { caption: fit.includes("instagram") ? long.instagram.caption : text, slides: [] },
  };
}
