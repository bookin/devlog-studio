import { test } from "node:test";
import assert from "node:assert/strict";
import { sortTopics, adaptedSet, awaitsLearning, pastedPosts, platformsToFit, translationTarget, type OwnText } from "../shared/writing.js";
import { modelInfo, modelLabel, normalizeAgentChoices } from "../shared/agents.js";
import { adaptPrompt, translatePrompt, voiceBlock, voicePrompt } from "../server/prompts.js";
import { relevantTalk, topicKeys } from "../server/writing.js";
import type { TalkLine } from "../server/ingress/sessions.js";

const own = (extra: Partial<OwnText> = {}): OwnText => ({ id: "text-1", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", suggestionId: "s1", text: "Hello", ...extra });

test("a text goes out word for word wherever it fits", () => {
  assert.deepEqual(platformsToFit("Short."), []);
  assert.deepEqual(adaptedSet("Short."), { threads: { single: "Short.", chain: [] }, x: { single: "Short.", chain: [] }, telegram: "Short.", instagram: { caption: "Short.", slides: [] } });
  const text = "a".repeat(300);
  assert.deepEqual(platformsToFit(text), ["x"]);
  const set = adaptedSet(text, { x: { single: "cut", chain: ["one", "two"] }, threads: { single: "not asked for", chain: [] }, telegram: "not asked for" });
  assert.deepEqual(set.x, { single: "cut", chain: ["one", "two"] });
  assert.equal(set.threads.single, text);
  assert.equal(set.telegram, text);
});

test("the agent is asked only for the platforms that need it", () => {
  const prompt = adaptPrompt("My own words", ["x"]);
  assert.match(prompt, /x\.single/);
  assert.doesNotMatch(prompt, /threads|telegram|instagram/);
});

test("the voice reads a text again after it changed", () => {
  assert.equal(awaitsLearning(own()), true);
  assert.equal(awaitsLearning(own({ learnedFrom: "Hello" })), false);
  assert.equal(awaitsLearning(own({ text: "Hello!", learnedFrom: "Hello" })), true);
  assert.match(voicePrompt([own()], { learnedAt: "", common: [], styles: [{ id: "style-1", name: "Dry", description: "", habits: [] }] }), /every earlier style with its id/);
});

test("pasted posts are split at a line of dashes", () => {
  assert.deepEqual(pastedPosts("One\n\nstill one - and --- here\n---\nTwo\n  -----  \n"), ["One\n\nstill one - and --- here", "Two"]);
  assert.deepEqual(pastedPosts(" "), []);
});

test("only samples that were read shape the examples", () => {
  const sample = { id: "a", createdAt: "", title: "A", note: "dry", posts: ["x"] };
  assert.equal(voiceBlock(undefined, [sample]), "");
  assert.match(voiceBlock(undefined, [{ ...sample, analysis: { readAt: "", summary: "Calm.", habits: ["short"] } }]), /Calm\. short \(The developer likes: dry\)/);
});

test("a topic's conversation keeps its sessions, and from others what names it", () => {
  const keys = topicKeys({ title: "Миниатюры стали легче", sources: { commits: ["s1:08f871bcafe"], files: ["ops/make-thumbs.py", "a.ts"], notes: [] } });
  assert.ok(keys.includes("make-thumbs") && keys.includes("08f871b") && keys.includes("миниат"));
  assert.ok(!keys.includes("a"), "a short name would match everything");
  const line = (recordId: string, n: number, text: string): TalkLine => ({ recordId, at: `2026-01-01T00:00:0${n}Z`, who: "agent", text });
  const talk = [line("linked", 0, "hello"), line("other", 1, "far"), line("other", 2, "before"), line("third", 3, "between"), line("other", 4, "Ran make-thumbs"), line("other", 5, "after"), line("other", 6, "far again")];
  assert.deepEqual(relevantTalk(talk, new Set(["linked"]), keys).map((l) => l.text), ["hello", "before", "Ran make-thumbs", "after"]);
  const long = [line("other", 1, `make-thumbs ${"x".repeat(50)}`), line("linked", 2, `make-thumbs ${"y".repeat(50)}`), line("linked", 3, "z".repeat(90))];
  assert.deepEqual(relevantTalk(long, new Set(["linked"]), keys, 100).map((l) => l.recordId), ["linked"], "over the budget, the linked session's hits come first");
});

test("a task's agent and model are kept only when they make sense", () => {
  const t = normalizeAgentChoices({ research: { agent: "claude", model: "opus" }, examples: { agent: "codex", model: "--dangerous" }, adapt: { model: "opus" }, voice: { agent: "other" }, extra: {} });
  assert.deepEqual(t, { research: { agent: "claude", model: "opus" }, ideas: {}, examples: { agent: "codex" }, adapt: {}, translate: {}, pictures: {}, voice: {}, samples: {}, discover: {}, backfill: {}, review: {}, story: {}, post: {} });
});

test("a model shows its price, and an unknown one only its name", () => {
  assert.equal(modelLabel("opus"), "opus · $4 / $20");
  assert.equal(modelLabel("opus[1m]"), "opus[1m] · $4 / $20");
  assert.equal(modelLabel("haiku"), "haiku · $0.10 / $0.50");
  assert.equal(modelLabel("model-x"), "model-x");
  assert.equal(modelInfo(undefined), undefined);
});

test("topics go by work, by when they were found, or by appeal", () => {
  const topic = (id: string, workDate: string, createdAt: string, appeal: number) => ({ id, workDate, createdAt, appeal });
  const all = [topic("old", "2025-12-30", "2026-12-30T23:13:00Z", 5), topic("new", "2026-12-25", "2026-12-25T22:24:00Z", 2), topic("top", "2026-12-25", "2026-12-25T22:24:05Z", 4)];
  const ids = (order: Parameters<typeof sortTopics>[1]) => sortTopics(all, order).map((t) => t.id);
  assert.deepEqual(ids("newest"), ["top", "new", "old"]);
  assert.deepEqual(ids("oldest"), ["old", "top", "new"]);
  assert.deepEqual(ids("found"), ["old", "top", "new"]);
  assert.deepEqual(ids("appeal"), ["old", "top", "new"]);
});

test("a post is translated into the other language", () => {
  assert.equal(translationTarget("Ура, один клик"), "en");
  assert.equal(translationTarget("Yay, one click"), "ru");
  assert.match(translatePrompt("Ура", "en"), /Write it in English/);
  assert.match(translatePrompt("Yay", "ru"), /Write it in Russian/);
});
