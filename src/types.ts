export type Kind = "idea" | "clip" | "set" | "reference" | "quote" | "question" | "note" | "section";
export type Status = "starred" | "rejected" | null;

export type Card = {
  id: string;
  kind: Kind;
  x: number;
  y: number;
  w?: number;
  h?: number;
  title?: string;
  body?: string;
  media?: string | null;
  time?: string;
  status?: Status;
  by?: "claude" | "you";
  round?: number;
  /** For a set: the ids of its takes, which are drawn inside it rather than on their own. */
  takes?: string[];
};

export type Edge = { id: string; from: string; to: string; kind?: "flow" | "variant" | "ref"; label?: string };
export type Comment = { id: string; node: string; by: "claude" | "you"; text: string; at: string; resolved?: boolean; /** On a draft: the moment, as m:ss. */ time?: string; seconds?: number };
export type Draft = { path: string; name: string; size: number; at: string; /** Where it is on disk, with ~ for home. */ full: string };

export type Board = { title: string; brief: string; sources: string[]; nodes: Card[]; edges: Edge[]; comments: Comment[] };

export type LogEvent = { kind: "text" | "tool" | "error"; text: string };
export type Round = { round: number; at: string; message: string; changes: string[]; events: LogEvent[]; done?: boolean; end?: string };
export type Meta = { round: number; log: Round[]; sessionId?: string };

export type Auth = { ok: boolean; plan?: string; tier?: string; email?: string; reason?: string };

declare global {
  interface Window {
    api: {
      auth(): Promise<Auth>;
      restore(): Promise<{ dir: string; board: Board; meta: Meta } | null>;
      open(): Promise<{ dir: string; board: Board; meta: Meta } | null>;
      pickSources(): Promise<string[]>;
      save(board: Board): Promise<void>;
      pending(): Promise<string[]>;
      importFile(file: File): Promise<string>;
      importData(name: string, bytes: Uint8Array): Promise<string>;
      reveal(): Promise<void>;
      drafts(): Promise<Draft[]>;
      revealFile(rel: string): Promise<void>;
      onDrafts(fn: (d: Draft[]) => void): () => void;
      ask(message: string, model?: string, effort?: string): Promise<{ ok: boolean; reason?: string; round?: number; changes?: string[]; message?: string; at?: string }>;
      stop(): Promise<void>;
      onBoard(fn: (b: Board) => void): () => void;
      onClaude(fn: (e: { round: number; kind: string; text?: string; ok?: boolean }) => void): () => void;
      onPending(fn: (lines: string[]) => void): () => void;
    };
  }
}

export const mediaUrl = (m: string) => (/^https?:/.test(m) ? m : `media://f/${m.split("/").map(encodeURIComponent).join("/")}`);
export const isVideo = (m: string) => /\.(mp4|mov|webm|m4v)(\?|$)/i.test(m);
export const isImage = (m: string) => /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(m);
export const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`;
