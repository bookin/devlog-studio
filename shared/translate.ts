/** Exact strings and patterns with {0}, {1}… for values, from English to the reader's language. */
export type Dictionary = Record<string, string>;

const HOLE = /\{(\d+)\}/g;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** What can stand before a text: the time of a log line or the number of a step. */
const LEAD = /^(\d{1,2}:\d{2}:\d{2}(?:\s[AP]M)?\s|\d{1,2}\. )([\s\S]+)$/;

/**
 * Translates whole strings of the interface. A string the dictionary doesn't have stays as it is, which
 * keeps the developer's own text untouched.
 */
export function createTranslator(dictionary: Dictionary): (text: string) => string {
  const exact = new Map<string, string>();
  const patterns: Array<{ test: RegExp; holes: string[]; to: string; weight: number; short: boolean }> = [];
  for (const [from, to] of Object.entries(dictionary)) {
    const holes = [...from.matchAll(HOLE)].map((m) => m[1]);
    if (!holes.length) { exact.set(from, to); continue; }
    const literal = from.split(HOLE).filter((_, i) => i % 2 === 0);
    patterns.push({ test: new RegExp(`^${literal.map(escape).join(from.includes("\n") ? "([\\s\\S]*?)" : "(.*?)")}$`), holes, to, weight: literal.join("").length, short: literal.join("").length < 12 && !from.includes(":") });
  }
  // The most specific pattern first.
  patterns.sort((a, b) => b.weight - a.weight);
  const cache = new Map<string, string>();
  const lookup = (text: string, depth: number): string | undefined => {
    const direct = exact.get(text);
    if (direct !== undefined) return direct;
    const lead = LEAD.exec(text);
    if (lead) { const rest = lookup(lead[2].trim(), depth); return rest === undefined ? undefined : lead[1] + rest; }
    for (const p of patterns) {
      const match = p.test.exec(text);
      if (!match) continue;
      // "Day {0}" is for "Day 24", not for a title that starts with "Day".
      if (p.short && !match.slice(1).every((value) => /\d/.test(value) && value.length <= 24)) continue;
      const values = new Map(p.holes.map((hole, i) => [hole, depth ? lookup(match[i + 1], depth - 1) ?? match[i + 1] : match[i + 1]]));
      return p.to.replace(HOLE, (_, hole: string) => values.get(hole) ?? "");
    }
    if (text.includes(" · ")) {
      const parts = text.split(" · ");
      const translated = parts.map((part) => lookup(part, 0) ?? part);
      if (translated.some((part, i) => part !== parts[i])) return translated.join(" · ");
    }
    if (text.includes(", ") && text.length < 80) {
      // A list of labels. A sentence has parts the dictionary doesn't know.
      const parts = text.split(", ").map((part) => exact.get(part));
      if (parts.every((part) => part !== undefined)) return parts.join(", ");
    }
    return undefined;
  };
  const translate = (text: string): string => {
    // Logs and confirmations hold one message per line.
    if (text.trim().includes("\n") && lookup(text.trim(), 1) === undefined) return text.split("\n").map(translate).join("\n");
    const core = text.trim();
    if (!/[A-Za-z]{2}/.test(core)) return text;
    const known = cache.get(core);
    const translated = known ?? lookup(core, 1) ?? core;
    if (known === undefined) { if (cache.size > 5000) cache.clear(); cache.set(core, translated); }
    if (translated === core) return text;
    const start = text.indexOf(core);
    return text.slice(0, start) + translated + text.slice(start + core.length);
  };
  return translate;
}
