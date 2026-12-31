export type AgentName = "claude" | "codex";
/** The agent runs of the Texts page. */
export const TEXT_TASKS = ["research", "ideas", "examples", "adapt", "translate", "pictures", "voice", "samples"] as const;
/** Every task whose agent and model can be chosen: also the ones that find topics, the draft of a described post, and the work on a post. */
export const AGENT_TASKS = [...TEXT_TASKS, "discover", "backfill", "review", "story", "post"] as const;
export type TextTask = (typeof TEXT_TASKS)[number];
export type AgentTask = (typeof AGENT_TASKS)[number];
/** Without an agent, the task uses the one from the global settings. A model belongs to the chosen agent. */
export interface AgentChoice { agent?: AgentName; model?: string }
export type AgentChoices = Record<AgentTask, AgentChoice>;
/** Who made a result. Without a model, the CLI used its own default. */
export interface MadeBy { agent: AgentName; model?: string }
export interface AgentsInfo {
  tasks: AgentChoices;
  /** Who does each task now, after the global settings. */
  resolved: Record<AgentTask, MadeBy>;
  defaultBy: MadeBy;
  models: Record<AgentName, string[]>;
  /** The model in each CLI's own settings, which it uses when Studio names none. */
  cliModels: Partial<Record<AgentName, string>>;
}

const MODEL_NAME = /^[a-z0-9][\w.:/[\]-]{0,99}$/i;
export const isModelName = (v: unknown): v is string => typeof v === "string" && MODEL_NAME.test(v);
export function normalizeAgentChoices(input: unknown): AgentChoices {
  const all = (input ?? {}) as Record<string, any>;
  return Object.fromEntries(AGENT_TASKS.map((task) => {
    const { agent, model } = all[task] ?? {};
    if (agent !== "claude" && agent !== "codex") return [task, {}];
    return [task, { agent, ...(isModelName(model) ? { model } : {}) }];
  })) as AgentChoices;
}

/** US dollars per million tokens, from the providers' price lists on the day below. */
export const PRICES_CHECKED = "2026-12-31";
export const PRICE_SOURCES: Record<AgentName, string> = { claude: "https://platform.claude.com/docs/en/about-claude/pricing", codex: "https://developers.openai.com/api/docs/pricing" };
export interface ModelInfo { input: number; output: number; note: string }
const STRONGEST = "The strongest and most expensive. For what the others can't do.";
const EVERYDAY = "A good balance for ideas, examples and translations.";
const EARLIER = "An earlier version.";
const MODELS: Record<string, ModelInfo> = {
  fable: { input: 8, output: 40, note: STRONGEST },
  opus: { input: 4, output: 20, note: "For finding topics and collecting facts, where a lot is read and weighed." },
  sonnet: { input: 2, output: 10, note: EVERYDAY },
  haiku: { input: 0.1, output: 0.5, note: "The cheapest, for simple tasks. It can miss things when it reads a lot." },
  "gpt-6.3-astra": { input: 8, output: 40, note: STRONGEST },
  "gpt-6.2-astra": { input: 8, output: 40, note: EARLIER },
  "gpt-6.2-sol": { input: 2, output: 10, note: EVERYDAY },
  "gpt-6.1-terra": { input: 1, output: 5, note: "Cheaper, and good with pictures." },
  "gpt-6.1-sol": { input: 2, output: 10, note: EARLIER },
  "gpt-6-astra": { input: 10, output: 50, note: EARLIER },
  "gpt-6-sol": { input: 2, output: 10, note: EARLIER },
  "gpt-6-luna": { input: 0.1, output: 0.5, note: "The cheapest, for simple tasks. It can miss things when it reads a lot." },
  "gpt-5.6-luna": { input: 0.2, output: 1.2, note: EARLIER },
};
/** What is known about a model. A context size in brackets doesn't change which model it is. */
export const modelInfo = (model?: string): ModelInfo | undefined => (model ? MODELS[model.replace(/\[.*\]$/, "").toLowerCase()] : undefined);
const dollars = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
export const priceOf = (model?: string) => { const m = modelInfo(model); return m ? `${dollars(m.input)} / ${dollars(m.output)}` : ""; };
/** "opus · $4 / $20", or the name alone when the price isn't known. */
export const modelLabel = (model: string) => [model, priceOf(model)].filter(Boolean).join(" · ");
