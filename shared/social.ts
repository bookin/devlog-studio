/** Texts for social platforms that the developer posts by hand. They need no connected account. */
export const SOCIAL_LANGUAGES = ["ru", "en"] as const;
export type SocialLanguage = (typeof SOCIAL_LANGUAGES)[number];
export const LANGUAGE_LABEL: Record<SocialLanguage, string> = { ru: "Русский", en: "English" };

/** Whether a Threads or X text also gets a chain of replies. The single post is always there. */
export type ChainChoice = "auto" | "always" | "never";
export interface ChainText {
  /** Complete on its own. */
  single: string;
  /** The longer version: a post and its replies. Empty when one post says it all. */
  chain: string[];
}
export interface SocialSet {
  threads: ChainText;
  x: ChainText;
  telegram: string;
  instagram: { caption: string; slides: string[] };
}
export interface SocialTexts {
  writtenAt: string;
  texts: Record<SocialLanguage, SocialSet>;
}

export const SOCIAL_LIMIT = { threads: 500, x: 280, telegram: 4096, instagram: 2200 } as const;
/** A Telegram message with a picture holds less text than one without. */
export const TELEGRAM_CAPTION_LIMIT = 1024;
export type SocialPlatform = keyof typeof SOCIAL_LIMIT;

const X_LINK_LENGTH = 23;
/** X counts most alphabets as one, and emoji and East Asian characters as two. A link has a fixed length. */
const xWeight = (code: number) => (code <= 4351 || (code >= 8192 && code <= 8205) || (code >= 8208 && code <= 8223) || (code >= 8242 && code <= 8247) ? 1 : 2);
export function socialLength(platform: SocialPlatform, text: string): number {
  if (platform !== "x") return [...text].length;
  let links = 0;
  const rest = text.replace(/https?:\/\/\S+/g, () => { links++; return ""; });
  return links * X_LINK_LENGTH + [...rest].reduce((n, c) => n + xWeight(c.codePointAt(0)!), 0);
}

/** One text that is posted as a unit, with the way to it inside a set. */
export interface SocialPiece { id: string; platform: SocialPlatform; text: string }
export function socialPieces(texts: SocialTexts["texts"]): SocialPiece[] {
  return SOCIAL_LANGUAGES.flatMap((lang) => {
    const t = texts[lang];
    return [
      ...(["threads", "x"] as const).flatMap((platform) => [
        { id: `${lang}.${platform}.single`, platform, text: t[platform].single },
        ...t[platform].chain.map((text, i) => ({ id: `${lang}.${platform}.chain.${i}`, platform, text })),
      ]),
      { id: `${lang}.telegram`, platform: "telegram" as const, text: t.telegram },
      { id: `${lang}.instagram.caption`, platform: "instagram" as const, text: t.instagram.caption },
    ];
  });
}
export const tooLong = (texts: SocialTexts["texts"]) => socialPieces(texts).filter((p) => socialLength(p.platform, p.text) > SOCIAL_LIMIT[p.platform]);

/** Replaces one piece. An ID that names no piece changes nothing. */
export function replacePiece(texts: SocialTexts["texts"], id: string, text: string): boolean {
  if (!socialPieces(texts).some((p) => p.id === id)) return false;
  const [lang, platform, part, index] = id.split(".") as [SocialLanguage, SocialPlatform, string?, string?];
  const set = texts[lang];
  if (platform === "telegram") set.telegram = text;
  else if (platform === "instagram") set.instagram.caption = text;
  else if (part === "single") set[platform].single = text;
  else set[platform].chain[Number(index)] = text;
  return true;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
/** A set in its stored form, from an agent or a browser: trimmed, without empty parts, and a chain of one is no chain. */
export function normalizeSocial(input: unknown): SocialTexts["texts"] {
  const all = (input ?? {}) as Record<string, any>;
  const chain = (v: any): ChainText => { const parts = list(v?.chain); return { single: str(v?.single), chain: parts.length > 1 ? parts : [] }; };
  return Object.fromEntries(SOCIAL_LANGUAGES.map((lang) => {
    const t = all[lang];
    return [lang, { threads: chain(t?.threads), x: chain(t?.x), telegram: str(t?.telegram), instagram: { caption: str(t?.instagram?.caption), slides: list(t?.instagram?.slides) } }];
  })) as SocialTexts["texts"];
}
