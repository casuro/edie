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
  /** The picture's shape; 16:9 unless said. A vertical short's frames are 9:16. */
  aspect?: "16:9" | "9:16" | "1:1";
};

export type Edge = { id: string; from: string; to: string; kind?: "flow" | "variant" | "ref"; label?: string };
export type Comment = { id: string; node: string; by: "claude" | "you"; text: string; at: string; resolved?: boolean; /** On a draft: the moment, as m:ss. */ time?: string; seconds?: number; /** Kept, but not sent to Claude ("Don't send"). */ held?: boolean };
export type Recent = { dir: string; at: string; /** A board, or a style: one HTML page reused across boards. */ kind: "board" | "style"; tags: string[]; /** A style's page, once written. */ html: { path: string; at: number } | null; status: "draft" | "published"; /** A web picture for a board with no video yet (from its inspiration). */ cover?: string | null; /** Its first line of script, or its brief. */ line?: string; title: string; cards: number; renders: number; thumb: string | null; full: string };
export type Draft = { path: string; name: string; size: number; at: string; /** Where it is on disk, with ~ for home. */ full: string };

export type Board = { /** A style is kept as a board folder holding one index.html. */ kind?: "style"; tags?: string[]; /** Folders of the styles attached to this board. */ styles?: string[]; title: string; brief: string; sources: string[]; nodes: Card[]; edges: Edge[]; comments: Comment[]; /** Draft until the person marks it published. */ status?: "draft" | "published"; script?: Script; directions?: Direction[] };
export type Beat = { id: string; title: string; time?: string; vo?: string; screen?: string };
export type Script = { logline?: string; length?: string; beats: Beat[] };
export type Ref = { kind?: "video" | "image" | "link"; title?: string; url: string; thumb?: string; source?: string; why?: string; /** Liked or rejected by the person. */ status?: Status };
export type Direction = { id: string; title: string; summary?: string; palette?: string[]; status?: Status; refs?: Ref[] };

/** One thing Claude or a helper did. `parent` names the helper (its Task call) a step belongs to. */
export type LogEvent = { kind: "text" | "tool" | "error" | "done-step"; text: string; tool?: string; id?: string; parent?: string; at?: number; agent?: string; task?: string };
export type Round = { /** Which agent ran it; rounds from before Codex have none and are Claude's. */ provider?: "claude" | "codex"; model?: string; round: number; at: string; message: string; changes: string[]; events: LogEvent[]; done?: boolean; end?: string };
export type Meta = { round: number; log: Round[]; sessionId?: string };

export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number };
export type UsageRange = "24h" | "7d" | "30d" | "90d";
/** What Edie's rounds used in a period: tokens by type, their API list price, and when. */
export type Usage = { range: UsageRange; hourly: boolean; rounds: number; ms: number; tokens: Tokens; cost: Tokens; totalTokens: number; totalCost: number; /** What cache reads saved against uncached input. */ savings: number; /** Tokens of models with no list price. */ unpriced: number; buckets: { t: number; tokens: number; cost: number }[]; providers: { id: "claude" | "codex"; tokens: number; cost: number }[]; models: { id: string; provider: "claude" | "codex"; tokens: number; cost: number }[] };
export type LimitWindow = { id: string; label: string; note: string; percent: number; resetsAt: string | null };
export type Limits = { ok: boolean; reason?: string; plan?: string; windows?: LimitWindow[]; extra?: { enabled: boolean; percent: number | null }; checkedAt?: string };
export type UsageData = { on: boolean; locked: string | null };
export type Settings = { version: string; boardsDir: string; usageData: UsageData; /** Claude may use the person's Chrome. */ chrome: boolean; claude: Auth; codex: { installed: boolean; signedIn: boolean; plan: string | null } };
/** A model as its agent lists it for this plan. */
export type AgentModel = { id: string; name: string; description: string; efforts: string[]; defaultEffort?: string | null };
export type Auth = { ok: boolean; plan?: string; tier?: string; email?: string; reason?: string };

declare global {
  interface Window {
    api: {
      auth(): Promise<Auth>;
      codexAuth(): Promise<Auth>;
      models(): Promise<{ claude: AgentModel[]; codex: AgentModel[] }>;
      settings(): Promise<Settings>;
      setUsageData(on: boolean): Promise<UsageData>;
      setChrome(on: boolean): Promise<boolean>;
      revealBoards(): Promise<void>;
      usage(range: UsageRange): Promise<Usage>;
      limits(fresh?: boolean): Promise<{ claude: Limits; codex: Limits | null }>;
      previewImage(url: string): Promise<string | null>;
      theme(source: "system" | "light" | "dark"): Promise<boolean>;
      restore(): Promise<{ dir: string; board: Board; meta: Meta } | null>;
      open(): Promise<{ dir: string; board: Board; meta: Meta } | null>;
      recent(): Promise<Recent[]>;
      openDir(dir: string): Promise<{ dir: string; board: Board; meta: Meta } | null>;
      forget(dir: string): Promise<void>;
      revealDir(dir: string): Promise<void>;
      trashBoard(dir: string): Promise<{ ok: boolean; reason?: string }>;
      close(): Promise<boolean>;
      newStyle(): Promise<{ dir: string; board: Board; meta: Meta } | null>;
      onStyleSaved(fn: (at: number) => void): () => void;
      /** Edie's browser showed the agent something. */
      onBrowser(fn: (use: { tool: string; image: string }) => void): () => void;
      /** The person took Edie's browser over (true) or handed it back (false). */
      onBrowserHeld(fn: (held: boolean) => void): () => void;
      browserTakeOver(): Promise<boolean>;
      browserHandBack(): Promise<boolean>;
      browserHeld(): Promise<boolean>;
      newBoard(name: string, brief?: string, sources?: string[]): Promise<{ dir: string; board: Board; meta: Meta } | null>;
      pathOf(file: File): string;
      pickSources(): Promise<string[]>;
      save(board: Board): Promise<void>;
      pending(): Promise<string[]>;
      discardPending(): Promise<void>;
      importFile(file: File): Promise<string>;
      importData(name: string, bytes: Uint8Array): Promise<string>;
      reveal(): Promise<void>;
      drafts(): Promise<Draft[]>;
      revealFile(rel: string): Promise<void>;
      onDrafts(fn: (d: Draft[]) => void): () => void;
      ask(message: string, model?: string, effort?: string): Promise<{ ok: boolean; reason?: string; round?: number; changes?: string[]; message?: string; at?: string }>;
      stop(): Promise<void>;
      /** Allow or deny what the agent asked for mid-round; `always` stops it asking for the session. */
      answer(id: string, yes: boolean, always: boolean): Promise<boolean>;
      onBoard(fn: (b: Board) => void): () => void;
      onClaude(fn: (e: { round: number; kind: string; text?: string; ok?: boolean }) => void): () => void;
      onPending(fn: (lines: string[]) => void): () => void;
      /** The newer version that is downloaded and ready to install, if one is. */
      update(): Promise<string | null>;
      installUpdate(): Promise<boolean>;
      onUpdate(fn: (version: string) => void): () => void;
    };
  }
}

export const mediaUrl = (m: string) => (/^https?:/.test(m) ? m : `media://f/${m.split("/").map(encodeURIComponent).join("/")}`);
export const isVideo = (m: string) => /\.(mp4|mov|webm|m4v)(\?|$)/i.test(m);
export const isImage = (m: string) => /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(m);
export const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

/** A picture from any remembered board, for the home screen. */
export const homeUrl = (abs: string) => `media://home/${abs.split("/").filter(Boolean).map(encodeURIComponent).join("/")}`;
