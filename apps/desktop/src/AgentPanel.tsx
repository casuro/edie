// The agent session, drawn as Casuro's builder panel is (apps/web: builder-chat-aside.tsx and
// builder-chat-panel.tsx): a 48px header with the agent's face and name, the thread in 14px
// type on 21px lines with every message headed by a face, the name and the time, the work
// folded into Kokonut UI's loading step, and Kokonut UI's AI Prompt with its AI Model Selector.

import { CaretRightIcon, HandPointingIcon, StopIcon, XIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ThinkingOrb, type OrbState } from "thinking-orbs";
import AIModelSelector, { type EffortLevel, type ModelOption, type ModelSelection } from "@/components/kokonutui/ai-model-selector";
import AIPrompt from "@/components/kokonutui/ai-prompt";
import AIToolApproval, { type ToolCall } from "@/components/kokonutui/ai-tool-approval";
import { ShimmerText } from "@/components/ui/shimmer-text";
import AIAgentLanes from "@/components/kokonutui/ai-agent-lanes";
import { lanesOf } from "./lanes";
import { cn } from "@/lib/utils";
import { ProviderLogo } from "@/components/ai/provider-logo";
import Markdown from "react-markdown";
import type { AgentModel, Auth, Board, Meta, Round } from "./types";

export const AGENT_DEFAULT_WIDTH = 400;
const MIN_WIDTH = 300;
const MAX_WIDTH = 640;

// Claude Code's own effort levels (`claude --effort`), lowest first.
const EFFORTS: EffortLevel[] = [
  { id: "low", label: "Low", hint: "Quick passes; fine for small changes" },
  { id: "medium", label: "Medium", hint: "A balance of speed and care" },
  { id: "high", label: "High", hint: "Careful work; the default" },
  { id: "xhigh", label: "XHigh", hint: "Long deliberation" },
  { id: "max", label: "Max", hint: "The most thinking; slowest" },
];
/** Claude's mark (svglogos.dev, claude-icon.svg). */
function ClaudeMark({ size }: { size: number }) {
  return <img src="claude.svg" alt="" width={size} height={size} className="shrink-0" draggable={false} />;
}
const logo = <ClaudeMark size={14} />;
// The models Claude Code runs on a Claude plan, by their full ids (what `claude --model fable`
// and the rest resolved to on 2026-12-05), so the name shown is the model that runs.
export const MODELS: ModelOption[] = [
  { id: "claude-fable-5-2", name: "Claude Fable 5.2", description: "Most capable", icon: logo, efforts: EFFORTS, defaultEffort: "high" },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", description: "Careful, thorough work", icon: logo, efforts: EFFORTS, defaultEffort: "high" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", description: "Fast, for quick rounds", icon: logo, efforts: EFFORTS, defaultEffort: "medium" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", description: "Fastest, for small edits", icon: logo, efforts: EFFORTS, defaultEffort: "low" },
];
// The models Codex runs on a ChatGPT plan (`codex debug models`, 2026-12-06). Offered only when Codex is ready.
const openai = <ProviderLogo provider="openai" size={14} className="shrink-0" />;
export const CODEX_MODELS: ModelOption[] = [
  { id: "gpt-6.2-astra", name: "GPT-6.2 Astra", description: "Codex · most capable", icon: openai, efforts: EFFORTS, defaultEffort: "high" },
  { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", description: "Codex · fast, everyday work", icon: openai, efforts: EFFORTS, defaultEffort: "medium" },
  { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", description: "Codex · efficient, good with pictures", icon: openai, efforts: EFFORTS, defaultEffort: "medium" },
  { id: "gpt-6-luna", name: "GPT-6 Luna", description: "Codex · fastest, for small edits", icon: openai, efforts: EFFORTS, defaultEffort: "low" },
];
/** A GPT model runs on Codex and a ChatGPT plan; the rest on Claude Code and a Claude plan. */
export const onCodex = (model: string) => model.startsWith("gpt-");
export const modelsFor = (codexReady: boolean) => (codexReady ? [...MODELS, ...CODEX_MODELS] : MODELS);
const HINTS: Record<string, string> = { ultra: "Beyond max; the longest thinking" };
const level = (id: string): EffortLevel => EFFORTS.find((e) => e.id === id) ?? { id, label: id[0].toUpperCase() + id.slice(1), hint: HINTS[id] ?? "" };
/** The menu from what the agents themselves list for this plan; the built-in list stands in until they answer. */
export function modelsFrom(list: { claude: AgentModel[]; codex: AgentModel[] } | null, codexReady: boolean): ModelOption[] {
  if (!list || list.claude.length === 0) return modelsFor(codexReady);
  const option = (m: AgentModel, codex: boolean): ModelOption => {
    const efforts = m.efforts.map(level), ids = m.efforts;
    // With DO_NOT_TRACK set, Claude Code lists its models without versions; the built-in names fill those in.
    const builtIn = [...MODELS, ...CODEX_MODELS].find((x) => x.id === m.id);
    return { id: m.id, name: !codex && builtIn && !/\d/.test(m.name) ? builtIn.name : m.name, description: codex ? `Codex · ${m.description}` : m.description, icon: codex ? openai : logo, efforts,
      defaultEffort: ids.includes("high") ? "high" : m.defaultEffort && ids.includes(m.defaultEffort) ? m.defaultEffort : ids[0] };
  };
  return [...list.claude.map((m) => option(m, false)), ...(codexReady ? list.codex.map((m) => option(m, true)) : [])];
}
export const DEFAULT_CHOICE: ModelSelection = { model: "claude-opus-5-5", effort: "high" };
/** A choice saved before the full ids (an alias such as "opus"), or for a model no longer listed. */
export function knownChoice(c: Partial<ModelSelection> | null | undefined): ModelSelection {
  const alias: Record<string, string> = { fable: "claude-fable-5-2", opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5" };
  const model = c?.model ? alias[c.model] ?? c.model : DEFAULT_CHOICE.model;
  // A model the agents list but this file does not is kept as saved; App checks it once the lists arrive.
  const m = [...MODELS, ...CODEX_MODELS].find((x) => x.id === model);
  if (!m) return /^(claude|gpt)-/.test(model) ? { model, effort: c?.effort ?? "high" } : DEFAULT_CHOICE;
  return { model: m.id, effort: m.efforts.some((e) => e.id === c?.effort) ? c!.effort! : m.defaultEffort ?? "high" };
}

/** Starting points on a new style; a click sends it. */
const STYLE_IDEAS = [
  "Warm lower thirds for creator videos",
  "Bold title cards for a product launch",
  "Clean captions for talking-head clips",
];

const CHAT_TYPE = "text-[13px] leading-[20px]";
// Claude's replies as the builder sets markdown: paragraphs and lists on the chat's line, bold kept.
const MD = "space-y-2 text-casuro-dark/85 [&_ul]:list-disc [&_ul]:pl-4 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-4 [&_ol]:space-y-1 [&_li]:pl-0.5 [&_li::marker]:text-casuro-dark/30 [&_strong]:font-semibold [&_code]:rounded [&_code]:bg-casuro-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-[12.5px] [&_a]:underline";

const formatElapsed = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function orbState(status: string): OrbState {
  if (/^(Read|Searched|Opened|Loaded)/.test(status)) return "searching";
  if (/^(Edited|Wrote)/.test(status)) return "weaving";
  if (/^Ran/.test(status)) return "working";
  return "solving";
}


/** One turn, as plain as a chat can be: your bubble, one grey line for the work, Claude's words. */
function RoundView({ r, live }: { r: Round; live: boolean }) {
  // Claude's notes while it works belong with its steps; only what it says last is its reply.
  // Claude's own words only: what its helpers wrote to it is in their lanes.
  const texts = r.events.filter((e) => e.kind === "text" && !e.parent);
  const reply = !live && texts.length ? texts[texts.length - 1] : null;
  const work = r.events.filter((e) => !e.parent && (e.kind === "tool" || (e.kind === "text" && e !== reply))).map((e) => e.text);
  const errors = r.events.filter((e) => e.kind === "error");
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!live) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [live]);
  const end = live ? now : r.end ? new Date(r.end).getTime() : null;
  const lanes = lanesOf(r, live, now);
  const secs = end ? Math.max(0, Math.round((end - new Date(r.at).getTime()) / 1000)) : null;
  return (
    <div className="flex flex-col gap-2">
      {(r.message || r.changes.length > 0) && (
        <p className="ml-12 self-end whitespace-pre-wrap rounded-2xl bg-casuro-muted-strong px-3 py-2 text-casuro-dark">
          {r.message || `Sent ${r.changes.length} change${r.changes.length > 1 ? "s" : ""} from the board`}
        </p>
      )}
      {/* While Claude works, its current step shows once, on the line above the prompt; here only
          what it says. When the round ends its notes fold into one line with the steps. */}
      {!live && work.length > 0 && (
        <button type="button" onClick={() => setOpen(!open)} className="flex cursor-pointer items-center gap-1 self-start text-[12px] text-casuro-dark/40 hover:text-casuro-dark/70">
          <span>{secs !== null ? `Worked for ${formatElapsed(secs)}` : `${work.length} steps`}{lanes ? ` · ${lanes.lanes.length - 1} helpers` : ""}</span>
          <CaretRightIcon size={10} weight="bold" className={open ? "rotate-90" : ""} />
        </button>
      )}
      {lanes && (live || open) && (
        <AIAgentLanes task={r.message || "Research"} lanes={lanes.lanes} liveNow={lanes.liveNow} replaySeconds={live ? undefined : 8} className="my-1" />
      )}
      {open && !live && !lanes && <ul className="space-y-0.5 border-l border-casuro-dark/10 pl-3 text-[12px] leading-[18px] text-casuro-dark/45">{work.map((s, i) => <li key={i}>{s}</li>)}</ul>}
      {live && texts.map((e, i) => <div key={i} className={MD}><Markdown>{e.text}</Markdown></div>)}
      {reply && <div className={MD}><Markdown>{reply.text}</Markdown></div>}
      {errors.map((e, i) => <p key={i} className="text-[12px] text-destructive">{e.text}</p>)}
    </div>
  );
}

export function AgentPanel({ meta, board, focus, busy, pending, auth, models, choice, onChoice, ask, queued, queue, asks, width, onWidth, onClose, centered }: {
  meta: Meta; board: Board; focus: (id: string) => void; busy: boolean; pending: string[]; auth: Auth | null; models: ModelOption[];
  choice: ModelSelection; onChoice: (c: ModelSelection) => void;
  ask: (m: string) => void; queued: string | null; queue: (m: string | null) => void;
  /** What the agent is waiting on the person to allow or deny. */
  asks: ToolCall[];
  width: number; onWidth: (w: number) => void; onClose: () => void;
  /** Drawn as a plain chat in the middle of the page, not a side panel (a style before its page exists). */
  centered?: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => window.api.onBrowser((use) => setSeen(use.image)), []);
  useEffect(() => { if (!busy) setSeen(null); }, [busy]);
  // The person has Edie's browser up and is using it themselves.
  const [held, setHeld] = useState(false);
  useEffect(() => { window.api.browserHeld().then(setHeld); return window.api.onBrowserHeld(setHeld); }, []);
  const scroll = useRef<HTMLDivElement>(null);
  const last = meta.log[meta.log.length - 1];
  const live = busy && !!last && !last.done;
  useEffect(() => { scroll.current?.scrollTo({ top: 1e6, behavior: "smooth" }); }, [meta.log.length, last?.events.length, queued]);
  useEffect(() => { if (!busy) setConfirm(false); }, [busy]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!live) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [live]);
  const status = [...(last?.events ?? [])].reverse().find((e) => e.kind === "tool")?.text ?? "Thinking";
  const elapsed = last ? Math.max(0, Math.round((now - new Date(last.at).getTime()) / 1000)) : 0;
  const empty = !meta.log.some((r) => r.message || r.changes.length || r.events.length);

  // Drag the left edge to resize, as the builder panel does.
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const move = (ev: PointerEvent) => onWidth(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - ev.clientX)));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, [onWidth]);

  // The strip above the message box while a round runs: what the agent is doing, how long, and Stop.
  // When Edie's browser is in use, what it shows sits at the left as a small picture (larger on hover),
  // with the way to take the browser over beside Stop.
  const showing = held || (live && !!seen);
  const thumb = showing && (
    <div className="group/pv relative shrink-0">
      <div className="h-[42px] w-[75px] overflow-hidden rounded-md border border-casuro-dark/10 bg-background">
        {seen && <img src={seen} alt="What the agent is looking at" className={cn("size-full object-cover", held && "opacity-40")} />}
      </div>
      {seen && <img src={seen} alt="" className="pointer-events-none absolute bottom-full left-0 z-30 mb-2 hidden w-[340px] max-w-none rounded-lg border border-casuro-dark/10 bg-background group-hover/pv:block" />}
    </div>
  );
  const takeOver = showing && (held || !asks.length) && ( // a question comes first: it needs the room
    <button type="button" onClick={() => (held ? window.api.browserHandBack() : window.api.browserTakeOver())}
      className={cn("inline-flex h-6 shrink-0 cursor-pointer items-center rounded-md font-medium transition-colors", held ? "bg-casuro-dark px-2 text-casuro-dark-foreground" : "w-6 justify-center text-casuro-dark hover:bg-black/5")}
      title={held ? undefined : "Take over the browser"} aria-label={held ? undefined : "Take over the browser"}>
      {held ? "Hand back" : <HandPointingIcon size={14} />}
    </button>
  );
  const working = live ? (
    <div className={cn("flex items-center gap-2 pr-1.5 text-xs text-casuro-dark/70", showing ? "py-1.5 pl-1.5" : "h-9 pl-2.5")}>
      {thumb}
      <ThinkingOrb state={orbState(status)} size={20} className="shrink-0" aria-hidden />
      <ShimmerText className="min-w-0 truncate">{held ? "You have the browser" : asks.length ? "Waiting for you" : status}</ShimmerText>
      {!asks.length && !showing && <span className="shrink-0 tabular-nums text-muted-foreground">{formatElapsed(elapsed)}</span>}
      <span className="ml-auto flex shrink-0 items-center gap-0.5">
        {takeOver}
        <button type="button" onClick={() => (confirm ? window.api.stop() : setConfirm(true))} title="Stop this round"
          className={cn("inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 font-medium transition-colors hover:bg-black/5", confirm ? "text-destructive" : "text-casuro-dark")}>
          <StopIcon className="size-3" weight="fill" />
          {confirm ? "Stop round?" : "Stop"}
        </button>
      </span>
    </div>
  ) : held ? (
    <div className="flex items-center gap-2.5 py-1.5 pr-1.5 pl-1.5 text-xs text-casuro-dark/70">
      {thumb}
      <span className="min-w-0 flex-1 truncate">You have the browser</span>
      {takeOver}
    </div>
  ) : (
    // The tray's line at rest, drawn as the AI Prompt's own promo line is: what goes with the
    // next message when the board has changes, otherwise what Claude runs on.
    <div className="flex h-9 items-center gap-2 pr-1.5 pl-3 text-xs">
      <span className="flex size-3.5 shrink-0 items-center justify-center text-casuro-dark">
        {pending.length > 0 ? <span className="size-1.5 rounded-full bg-blue-500" /> : onCodex(choice.model) ? <ProviderLogo provider="openai" size={13} /> : <ClaudeMark size={13} />}
      </span>
      <p className="min-w-0 flex-1 truncate text-casuro-dark/60">
        {pending.length > 0
          ? `${pending.length} change${pending.length > 1 ? "s" : ""} on the board go with your next message`
          : onCodex(choice.model) ? (auth?.ok ? "Runs on your ChatGPT plan through Codex, not an API key" : "Codex is not ready")
          : auth?.ok ? `Runs on your Claude ${auth.plan ? auth.plan[0].toUpperCase() + auth.plan.slice(1) : ""} plan, not an API key` : "Claude Code is not signed in"}
      </p>
      {pending.length > 0 && (
        <button type="button" disabled={!auth?.ok} onClick={() => ask("")}
          className="flex h-6 shrink-0 items-center gap-1 rounded-md px-2 font-medium text-casuro-dark transition-[background-color,color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-black/5 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-blue-500">
          Send
        </button>
      )}
      {pending.length > 0 && (
        <button type="button" onClick={() => window.api.discardPending()} title="Don't send these changes" aria-label="Don't send these changes"
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-casuro-dark/45 transition-colors hover:bg-black/5 hover:text-casuro-dark">
          <XIcon size={12} weight="bold" />
        </button>
      )}
    </div>
  );

  return (
    <aside className={cn("relative h-full", centered ? "mx-auto w-full max-w-[720px]" : "shrink-0")} style={centered ? undefined : { width }}>
      <div className="flex h-full flex-col" style={centered ? undefined : { width }}>
        {/* A strip that moves the window, level with the panel's header. */}
        {!centered && <div className="h-8 shrink-0 [-webkit-app-region:drag]" />}
        {!centered && <div onPointerDown={onPointerDown} className="absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize hover:bg-border/70 active:bg-border" title="Drag to resize" />}

        <div ref={scroll} className={cn("min-h-0 flex-1 overflow-auto px-4 pt-2 pb-4", centered && empty && "flex flex-col items-center justify-end", centered && !empty && "pt-6", CHAT_TYPE)}>
          {empty && centered ? (
            // A new style: a few suggestions sit just above the message box at the foot of the page.
            <div className="flex w-full flex-wrap justify-center gap-2">
              {STYLE_IDEAS.map((idea) => (
                <button key={idea} type="button" disabled={busy} onClick={() => ask(idea)}
                  className="cursor-pointer rounded-full border border-casuro-dark/10 px-3.5 py-1.5 text-[13px] leading-5 text-casuro-dark/70 transition-colors hover:border-casuro-dark/25 hover:bg-casuro-muted hover:text-casuro-dark disabled:opacity-50">
                  {idea}
                </button>
              ))}
            </div>
          ) : empty ? (
            <div className="px-1 py-2 text-muted-foreground">{board.kind === "style" ? "Say what the style should look like. It is saved as one HTML page you can use on any board." : `Star, reject and comment on the board, then ask ${onCodex(choice.model) ? "Codex" : "Claude"} for a change, or ask it anything.`}</div>
          ) : (
            <div className="flex flex-col gap-y-5 pt-1">
              {meta.log.map((r) => <RoundView key={r.round} r={r} live={live && r === last} />)}
              {queued && (
                <div className="ml-10 self-end rounded-2xl border border-dashed border-casuro-dark/15 px-3.5 py-2 text-casuro-dark/70">
                  <p className="whitespace-pre-wrap">{queued}</p>
                  <p className="mt-0.5 text-[11.5px] text-casuro-dark/45">
                    Sends when this round finishes ·{" "}
                    <button type="button" className="cursor-pointer underline" onClick={() => queue(null)}>Cancel</button>
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2 px-3 pt-1 pb-1">
          {auth && !auth.ok && <div className="rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs text-destructive">{auth.reason}</div>}
          <AIToolApproval calls={asks} onRespond={(id, yes, always) => window.api.answer(id, yes, always)} />
          <AIPrompt
            className="max-w-none py-0"
            commands={[]}
            stoppable={false}
            header={working}
            headerText=""
            headerKey={live ? "working" : held ? "held" : pending.length ? "pending" : "rest"}
            models={[]}
            modelSelector={<AIModelSelector models={models} value={choice} onChange={onChoice} />}
            placeholder={busy ? "Ask or add something; it goes when this round ends" : onCodex(choice.model) ? "Message Codex" : "Message Claude"}
            onSubmit={async (text, _model, { files }) => {
              // Attached files are kept in the board's refs/ and named in the message.
              const saved = await Promise.all(files.map(async (f) => window.api.importData(f.name || "attachment", new Uint8Array(await f.arrayBuffer()))));
              const t = [text.trim(), saved.length ? `Attached: ${saved.join(", ")}` : ""].filter(Boolean).join("\n");
              if (!auth?.ok) return false;
              if (busy) { if (!t) return false; queue([queued, t].filter(Boolean).join("\n")); return; }
              if (!t && !pending.length) return false;
              ask(t);
            }}
          />
        </div>
      </div>
    </aside>
  );
}
