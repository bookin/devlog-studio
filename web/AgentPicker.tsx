import React, { useEffect, useState } from "react";
import { api } from "./api";
import { modelInfo, modelLabel, PRICE_SOURCES, PRICES_CHECKED, priceOf, type AgentChoice, type AgentName, type AgentsInfo, type AgentTask, type MadeBy } from "../shared/agents";

export const AGENT_NAME: Record<AgentName, string> = { claude: "Claude", codex: "Codex" };
const AGENTS = ["claude", "codex"] as const;

// One copy for the page, so a choice made in one place shows in all others.
let shared: AgentsInfo | null = null;
const listeners = new Set<(info: AgentsInfo) => void>();
const publish = (info: AgentsInfo) => { shared = info; for (const tell of listeners) tell(info); };
/** Reads who does what again, for example after the global settings changed. */
export const reloadAgents = () => api<AgentsInfo>("/api/agents").then(publish);
export function useAgents(): AgentsInfo | null {
  const [info, setInfo] = useState(shared);
  useEffect(() => {
    listeners.add(setInfo);
    void reloadAgents().catch(() => {});
    return () => void listeners.delete(setInfo);
  }, []);
  return info;
}

/** "Claude opus", with the model from the CLI's own settings when Studio names none. */
export const byName = (by: MadeBy, info?: AgentsInfo | null) => [AGENT_NAME[by.agent], by.model ?? info?.cliModels[by.agent]].filter(Boolean).join(" ");

const code = ({ agent, model }: AgentChoice) => (agent ? `${agent}|${model ?? ""}` : "");
const label = (by: MadeBy, info: AgentsInfo) => { const model = by.model ?? info.cliModels[by.agent]; return `${AGENT_NAME[by.agent]} ${model ? modelLabel(model) : "(its own model)"}`; };

/** Chooses the agent and model of a task in place. The choice is saved at once and applies to every project. */
export function AgentPicker({ task }: { task: AgentTask }) {
  const info = useAgents();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!info) return null;
  const choice = info.tasks[task];
  const pick = async (value: string) => {
    const [agent, model] = value.split("|") as [AgentName | "", string?];
    setErr(""); setBusy(true);
    try { publish(await api<AgentsInfo>("/api/agents", "PUT", { [task]: agent ? { agent, ...(model ? { model } : {}) } : {} })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <select className="agent-picker" aria-label="Agent and model" title="Agent and model. The price is in dollars per million tokens, read / written." disabled={busy} value={code(choice)} onChange={(e) => void pick(e.target.value)}>
        <option value="">{`Default: ${label(info.defaultBy, info)}`}</option>
        {AGENTS.map((agent) => {
          const models = [...new Set([...info.models[agent], ...(choice.agent === agent && choice.model ? [choice.model] : [])])];
          return (
            <optgroup key={agent} label={AGENT_NAME[agent]}>
              {models.map((m) => <option key={m} value={`${agent}|${m}`}>{`${AGENT_NAME[agent]} ${modelLabel(m)}`}</option>)}
              {choice.agent === agent && !choice.model ? <option value={`${agent}|`}>{label(info.resolved[task], info)}</option> : null}
            </optgroup>
          );
        })}
      </select>
      {err ? <span className="error small">{err}</span> : null}
    </>
  );
}

/** The model Studio asks a CLI for when a task names none. */
export function ModelSelect({ agent, value, onChange }: { agent: AgentName; value?: string; onChange: (model?: string) => void }) {
  const info = useAgents();
  const own = info?.cliModels[agent];
  const models = [...new Set([...(info?.models[agent] ?? []), ...(value ? [value] : [])])];
  const pick = (v: string) => {
    if (v !== "other") return onChange(v || undefined);
    const name = prompt("Name of the model, as the CLI takes it")?.trim();
    if (name) onChange(name);
  };
  return (
    <select value={value ?? ""} onChange={(e) => pick(e.target.value)}>
      <option value="">{own ? `From the CLI's settings: ${modelLabel(own)}` : "The CLI's own default"}</option>
      {models.map((m) => <option key={m} value={m}>{modelLabel(m)}</option>)}
      <option value="other">Another name…</option>
    </select>
  );
}

/** Every model with its price and what it suits. */
export function ModelPrices() {
  const info = useAgents();
  if (!info) return null;
  return (
    <details className="model-prices">
      <summary>Models and prices</summary>
      <table>
        <thead><tr><th>Model</th><th>Reading</th><th>Writing</th><th>Good for</th></tr></thead>
        <tbody>
          {AGENTS.flatMap((agent) => info.models[agent].map((m) => {
            const known = modelInfo(m);
            const [input, output] = priceOf(m).split(" / ");
            return <tr key={`${agent}-${m}`}><td className="nowrap">{AGENT_NAME[agent]} <b>{m}</b></td><td className="nowrap">{input || "—"}</td><td className="nowrap">{output || "—"}</td><td>{known ? known.note : null}</td></tr>;
          }))}
        </tbody>
      </table>
      <p className="muted small">API prices in dollars per million tokens. Very long requests can cost more. With a Claude or ChatGPT subscription you don't pay these prices, but a more expensive model uses up its limits faster.</p>
      <p className="muted small"><span>Checked:</span> {PRICES_CHECKED}. <a href={PRICE_SOURCES.claude} target="_blank" rel="noreferrer">Anthropic</a>, <a href={PRICE_SOURCES.codex} target="_blank" rel="noreferrer">OpenAI</a></p>
    </details>
  );
}
