/**
 * A picture or video a post still needs. Someone with the project at hand captures it, except an illustration,
 * which an image generator draws.
 */
export type ShotKind = "beforeAfter" | "image" | "video" | "illustration";
export type ShotStatus = "open" | "done" | "dismissed";
export const SHOT_KINDS: ShotKind[] = ["beforeAfter", "image", "video", "illustration"];
export const SHOT_KIND_LABEL: Record<ShotKind, string> = { beforeAfter: "Before and after", image: "Screenshot", video: "Video", illustration: "Illustration" };

export interface ShotFields {
  kind: ShotKind;
  title: string;
  /** What to show and how to reach it: page, screen size, state, steps. */
  instructions: string;
  /** Commit references as "sourceId:hash". Empty means the current state of the project. */
  before?: string;
  after?: string;
}
export interface ShotRequest extends ShotFields {
  id: string;
  createdAt: string;
  postId?: string;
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
  const kind = SHOT_KINDS.find((k) => k === o.kind) ?? "image";
  const before = kind === "beforeAfter" ? text("before") : "", after = kind === "illustration" ? "" : text("after");
  return { kind, title, instructions, ...(before ? { before } : {}), ...(after ? { after } : {}) };
}
