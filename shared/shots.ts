/**
 * A picture or video a post still needs. Someone with the project at hand captures it, except an illustration,
 * which an image generator draws.
 */
export type ShotKind = "beforeAfter" | "image" | "video" | "illustration";
/** What a request is for. The video needs shots that fit its format, a feed needs still pictures. */
export type ShotUse = "video" | "social";
export type ShotStatus = "open" | "done" | "dismissed";
export const SHOT_KINDS: ShotKind[] = ["beforeAfter", "image", "video", "illustration"];
/** Social posts take one picture or a carousel, so nothing that moves. */
export const SOCIAL_SHOT_KINDS: ShotKind[] = ["image", "beforeAfter", "illustration"];
export const SHOT_KIND_LABEL: Record<ShotKind, string> = { beforeAfter: "Before and after", image: "Screenshot", video: "Video", illustration: "Illustration" };

export interface ShotFields {
  kind: ShotKind;
  title: string;
  /** What to show and how to reach it: page, screen size, state, steps. */
  instructions: string;
  /** Commit references as "sourceId:hash". Empty means the current state of the project. */
  before?: string;
  after?: string;
  /** Missing on a request for the video. */
  use?: "social";
  /** The slide of the Instagram carousel this picture is for, counted from 1. */
  slide?: number;
}
export interface ShotRequest extends ShotFields {
  id: string;
  createdAt: string;
  postId?: string;
  /** The post of the developer's own, on the Texts page, that the picture is for. */
  textId?: string;
  status: ShotStatus;
  materialIds: string[];
  /** What the one who captured it says: how it was made, or why it couldn't be. */
  note?: string;
}

/** Reads the fields a form or an agent sends. Undefined when the title or the instructions are missing. */
export function readShotFields(raw: unknown): ShotFields | undefined {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (key: string) => (typeof o[key] === "string" ? (o[key] as string).trim() : "");
  const title = text("title"), instructions = text("instructions");
  if (!title || !instructions) return undefined;
  const social = o.use === "social";
  const kind = (social ? SOCIAL_SHOT_KINDS : SHOT_KINDS).find((k) => k === o.kind) ?? "image";
  const slide = social && Number.isInteger(o.slide) && (o.slide as number) > 0 ? (o.slide as number) : undefined;
  const before = kind === "beforeAfter" ? text("before") : "", after = kind === "illustration" ? "" : text("after");
  return { kind, title, instructions, ...(before ? { before } : {}), ...(after ? { after } : {}), ...(social ? { use: "social" as const } : {}), ...(slide ? { slide } : {}) };
}
export const usedFor = (r: Pick<ShotFields, "use">, use: ShotUse) => (r.use ?? "video") === use;
