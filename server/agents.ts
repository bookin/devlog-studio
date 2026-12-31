import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runAgent } from "./agent.js";
import { config } from "./config.js";
import { inContext } from "./context.js";
import { query } from "./db.js";
import type { WriteAgent } from "./pipeline.js";
import { AGENT_TASKS, isModelName, normalizeAgentChoices, type AgentChoice, type AgentChoices, type AgentsInfo, type AgentTask, type MadeBy } from "../shared/agents.js";

const KEY = "textAgents";
const readChoices = async () => normalizeAgentChoices((await query<{ value: AgentChoices }>("SELECT value FROM settings WHERE key = $1", [KEY]))[0]?.value);
export const madeBy = (agent: MadeBy["agent"], model?: string): MadeBy => ({ agent, ...(model ? { model } : {}) });
const resolve = ({ agent, model }: AgentChoice): MadeBy => { const by = agent ?? config().agent.default; return madeBy(by, model ?? config().agent[by].model); };

const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
/** The models the installed Codex CLI lists. Claude's CLI has no list, but it takes these names for the latest of each. */
function knownModels(): AgentsInfo["models"] {
  let codex: string[] = [];
  try {
    const { models } = JSON.parse(fs.readFileSync(path.join(codexHome(), "models_cache.json"), "utf8")) as { models: Array<{ slug: string; visibility?: string }> };
    codex = models.filter((m) => m.visibility === "list").map((m) => m.slug);
  } catch { /* Codex isn't installed, or keeps no list */ }
  return { claude: ["fable", "opus", "sonnet", "haiku"], codex };
}
/** Only the model's name is taken from the CLIs' settings files. */
function cliModels(): AgentsInfo["cliModels"] {
  const read = (find: () => unknown) => { try { const model = find(); return isModelName(model) ? model : undefined; } catch { return undefined; } };
  const claude = read(() => process.env.ANTHROPIC_MODEL || JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "settings.json"), "utf8")).model);
  // The setting stands before the first [section] of the file.
  const codex = read(() => /^model\s*=\s*"([^"]+)"/m.exec(fs.readFileSync(path.join(codexHome(), "config.toml"), "utf8").split(/^\[/m)[0])?.[1]);
  return { ...(claude ? { claude } : {}), ...(codex ? { codex } : {}) };
}

export async function agentsInfo(): Promise<AgentsInfo> {
  const tasks = await readChoices();
  return { tasks, resolved: Object.fromEntries(AGENT_TASKS.map((t) => [t, resolve(tasks[t])])) as AgentsInfo["resolved"], defaultBy: resolve({}), models: knownModels(), cliModels: cliModels() };
}
/** Saves the choices for the given tasks. The others stay. */
export async function saveAgentChoices(input: unknown) {
  const next = normalizeAgentChoices({ ...(await readChoices()), ...(input as object) });
  await query("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [KEY, next]);
  return agentsInfo();
}
/** Runs a task's prompts with the agent and model chosen for it. */
export async function agentFor(task: AgentTask, run: WriteAgent = runAgent): Promise<WriteAgent> {
  const by = resolve((await readChoices())[task]);
  return (opts) => run({ ...opts, ...by });
}
/** Every agent run inside `work` uses the agent and model chosen for the task, unless the run names its own. */
export async function withAgent<T>(task: AgentTask, work: () => Promise<T>): Promise<T> {
  const by = resolve((await readChoices())[task]);
  return inContext({ by }, work);
}
