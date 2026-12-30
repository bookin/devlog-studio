import dns from "node:dns/promises";
import net from "node:net";

/** Reads public posts behind a link, only where the site offers them to programs. Other sites need the text pasted. */
export interface FoundPosts { title: string; posts: string[] }

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 3 * 1024 * 1024;
const MIN_PAGE_TEXT = 200;
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", laquo: "«", raquo: "»" };
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
export const plainText = (html: string) => html
  .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, " ")
  .replace(/\s*\n\s*/g, " ")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|h[1-6]|li|blockquote|section)>/gi, "\n\n")
  .replace(/<[^>]+>/g, "")
  .replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (all, hex, dec, name) => (hex ? codePoint(parseInt(hex, 16)) : dec ? codePoint(Number(dec)) : ENTITIES[name.toLowerCase()] ?? all))
  .replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** The texts of a public Telegram preview page, newest first. */
export const telegramPosts = (html: string) => [...html.matchAll(/<div class="tgme_widget_message_text js-message_text"[^>]*>([\s\S]*?)<\/div>/g)].map((m) => plainText(m[1])).filter(Boolean).reverse();

const attribute = (tag: string, name: string) => new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)?.slice(1).find((v) => v !== undefined) ?? "";
export function pagePost(html: string): FoundPosts {
  const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
  const meta = (key: string) => plainText(attribute(metas.find((t) => attribute(t, "property") === key || attribute(t, "name") === key) ?? "", "content"));
  const body = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html)?.[1] ?? /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1] ?? "";
  const text = plainText(body);
  return { title: meta("og:title") || plainText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ""), posts: text.length >= MIN_PAGE_TEXT ? [text] : [] };
}

const blocked = new net.BlockList();
for (const [address, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) blocked.addSubnet(address, prefix, "ipv6");
export const isPrivateAddress = (address: string) => {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  return mapped ? blocked.check(mapped, "ipv4") : blocked.check(address, net.isIPv6(address) ? "ipv6" : "ipv4");
};

/** Loads a public page. Each redirect is checked too, so a link can't reach a service on this computer or its network. */
async function load(start: string): Promise<string> {
  let url = new URL(start);
  for (let hop = 0; hop < 5; hop++) {
    if (url.protocol !== "https:") throw bad("Only https links work here");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
    if (!addresses.length) throw bad("This address doesn't exist");
    if (addresses.some(isPrivateAddress)) throw bad("This link leads to a private network");
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "User-Agent": "Mozilla/5.0 (compatible; link-preview)", "Accept-Language": "en" } })
      .catch(() => { throw bad("The site didn't answer. Paste the text of the post instead."); });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (next) { await res.body?.cancel(); url = new URL(next, url); continue; }
    if (!res.ok || !res.body) throw bad(`The site answered ${res.status}. Paste the text of the post instead.`);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body) { parts.push(part); if ((size += part.length) > MAX_BYTES) break; }
    return Buffer.concat(parts).toString("utf8");
  }
  throw bad("The link redirects too often");
}

/** A site that offers its posts, by the kind of link. */
export function postSource(link: string): { kind: "telegram" | "x" | "bluesky" | "page"; url: string; title: string; post?: string } {
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`); } catch { throw bad("This isn't a link"); }
  const host = url.hostname.toLowerCase().replace(/^(www|mobile|m)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (/^(threads\.(net|com)|instagram\.com|facebook\.com|linkedin\.com)$/.test(host)) throw bad("This site doesn't let programs read posts. Paste the text of the posts you like instead.");
  if (host === "t.me" || host === "telegram.me") {
    if (parts[0] === "s") parts.shift();
    if (!/^[a-z]\w{3,}$/i.test(parts[0] ?? "")) throw bad("Only public Telegram channels can be read. Paste the text instead.");
    const single = /^\d+$/.test(parts[1] ?? "");
    return { kind: "telegram", title: `Telegram: ${parts[0]}`, url: single ? `https://t.me/${parts[0]}/${parts[1]}?embed=1` : `https://t.me/s/${parts[0]}` };
  }
  if (host === "x.com" || host === "twitter.com") {
    if (parts[1] !== "status" || !/^\d+$/.test(parts[2] ?? "")) throw bad("X shows only single posts to programs. Add links to the posts you like, or paste their text.");
    return { kind: "x", title: `X: ${parts[0]}`, url: `https://publish.twitter.com/oembed?omit_script=1&url=${encodeURIComponent(`https://twitter.com/${parts[0]}/status/${parts[2]}`)}` };
  }
  if (host === "bsky.app" && parts[0] === "profile" && parts[1]) {
    const api = "https://public.api.bsky.app/xrpc/app.bsky.feed.";
    const actor = encodeURIComponent(decodeURIComponent(parts[1]));
    return parts[2] === "post" && parts[3]
      ? { kind: "bluesky", title: `Bluesky: ${parts[1]}`, post: parts[3], url: `${api}getPostThread?depth=0&parentHeight=0&uri=${encodeURIComponent(`at://${decodeURIComponent(parts[1])}/app.bsky.feed.post/${parts[3]}`)}` }
      : { kind: "bluesky", title: `Bluesky: ${parts[1]}`, url: `${api}getAuthorFeed?limit=30&filter=posts_no_replies&actor=${actor}` };
  }
  return { kind: "page", title: "", url: url.href };
}

export function postsIn(kind: ReturnType<typeof postSource>["kind"], body: string): FoundPosts {
  if (kind === "telegram") return { title: "", posts: telegramPosts(body) };
  if (kind === "page") return pagePost(body);
  const data = JSON.parse(body);
  if (kind === "x") return { title: "", posts: [plainText(/<p\b[^>]*>([\s\S]*?)<\/p>/.exec(data.html ?? "")?.[1] ?? "")].filter(Boolean) };
  type Item = { post?: { record?: { text?: string } }; reason?: unknown };
  // A repost is someone else's writing.
  const items: Item[] = data.feed ?? [data.thread ?? {}];
  return { title: "", posts: items.filter((i) => !i.reason).map((i) => i.post?.record?.text?.trim() ?? "").filter(Boolean) };
}

export async function fetchPosts(link: string): Promise<FoundPosts> {
  const source = postSource(link);
  const found = postsIn(source.kind, await load(source.url));
  if (!found.posts.length) throw bad("No posts found behind this link. Paste the text instead.");
  return { title: source.title || found.title, posts: found.posts };
}
