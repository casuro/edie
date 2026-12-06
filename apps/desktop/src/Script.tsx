// The Script tab: the plan before the storyboard. The script as beats on the left, the creative
// directions Claude's scouts found on the right, each with real references. Pick a direction,
// edit or comment on a line; it all goes to Claude with the next message.

import { ArrowRightIcon, ArrowUpRightIcon, ArrowsOutSimpleIcon, ChatCircleIcon, CheckIcon, SidebarSimpleIcon, ThumbsDownIcon, ThumbsUpIcon, XIcon } from "@phosphor-icons/react";
import { SideSlide } from "./SideSlide";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { FadeImage, Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { uid, type Beat, type Board, type Direction, type Ref } from "./types";

type SetBoard = (fn: (b: Board) => Board) => void;
const when = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** The comments on one beat or direction, and a line to add one. */
function Thread({ board, node, setBoard, busy, onDone, focus = true }: { board: Board; node: string; setBoard: SetBoard; busy: boolean; onDone?: () => void; focus?: boolean }) {
  const [text, setText] = useState("");
  const comments = board.comments.filter((c) => c.node === node);
  const add = () => {
    const t = text.trim();
    if (!t) return;
    setBoard((b) => ({ ...b, comments: [...b.comments, { id: uid("sc"), node, by: "you", text: t, at: new Date().toISOString(), resolved: false }] }));
    setText("");
  };
  return (
    <div className="mt-2 space-y-1.5">
      {comments.map((c) => (
        <p key={c.id} className="text-[12.5px] leading-[18px]">
          <span className="mr-1.5 font-medium text-casuro-dark">{c.by === "you" ? "You" : "Claude"}</span>
          <span className={c.by === "claude" ? "text-casuro-dark/60" : c.resolved ? "text-casuro-dark/45" : "text-casuro-dark/85"}>{c.text}</span>
          <span className="ml-1.5 text-[11px] text-casuro-dark/35">{when(c.at)}</span>
        </p>
      ))}
      <input autoFocus={focus} value={text} disabled={busy} placeholder="Comment, then Enter" onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") add(); if (e.key === "Escape") onDone?.(); }}
        onBlur={() => { if (!text.trim()) onDone?.(); }}
        className="h-8 w-full rounded-md border border-casuro-dark/12 bg-transparent px-2.5 text-[12.5px] shadow-none outline-hidden focus:border-casuro-dark/30" />
    </div>
  );
}

/** Text that turns into a field when clicked; a click away keeps the change. */
function Editable({ value, onSave, className, placeholder, busy }: { value: string; onSave: (v: string) => void; className?: string; placeholder: string; busy: boolean }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (!editing) setV(value); }, [value, editing]);
  useEffect(() => { if (editing) { ref.current?.focus(); ref.current?.select(); } }, [editing]);
  if (editing)
    return (
      <textarea ref={ref} value={v} onChange={(e) => setV(e.target.value)} rows={1}
        onBlur={() => { setEditing(false); if (v.trim() !== value) onSave(v.trim()); }}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { setV(value); setEditing(false); } if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }}
        className={cn("block w-full resize-none rounded-md border border-casuro-dark/15 bg-transparent px-1.5 py-0.5 shadow-none outline-hidden [field-sizing:content]", className)} />
    );
  return (
    <p onClick={() => !busy && setEditing(true)} title={busy ? undefined : "Click to edit"}
      className={cn("-mx-1.5 cursor-text rounded-md px-1.5 py-0.5 hover:bg-casuro-muted/70", !value && "text-casuro-dark/35", className)}>
      {value || placeholder}
    </p>
  );
}

function BeatRow({ beat, board, setBoard, busy }: { beat: Beat; board: Board; setBoard: SetBoard; busy: boolean }) {
  const [talk, setTalk] = useState(false);
  const node = `beat:${beat.id}`;
  const count = board.comments.filter((c) => c.node === node).length;
  const edit = (p: Partial<Beat>) => setBoard((b) => ({ ...b, script: { ...b.script!, beats: b.script!.beats.map((x) => (x.id === beat.id ? { ...x, ...p } : x)) } }));
  // What is said, and under it what is seen. The beat's name and time only when pointed at.
  return (
    <div className="group relative py-3" title={[beat.title, beat.time].filter(Boolean).join(" · ")}>
      <Editable value={beat.vo ?? ""} placeholder="No voice-over" busy={busy} onSave={(vo) => edit({ vo })} className="text-[15px] leading-[23px] text-casuro-dark" />
      <Editable value={beat.screen ?? ""} placeholder="Nothing on screen yet" busy={busy} onSave={(screen) => edit({ screen })} className="text-[13px] leading-5 text-casuro-dark/45" />
      {(talk || count > 0) && <Thread board={board} node={node} setBoard={setBoard} busy={busy} onDone={() => setTalk(false)} />}
      <button type="button" onClick={() => setTalk(true)} title="Comment on this line"
        className={cn("absolute top-3 -right-9 flex size-7 cursor-pointer items-center justify-center rounded-md text-casuro-dark/40 hover:bg-casuro-muted hover:text-casuro-dark", count ? "" : "opacity-0 group-hover:opacity-100")}>
        <ChatCircleIcon size={15} />
      </button>
    </div>
  );
}

/** A picture for a link: the page's own thumbnail, or YouTube's from its address. */
function thumbOf(url: string, thumb?: string) {
  if (thumb) return thumb;
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{11})/);
  return yt ? `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg` : undefined;
}
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
const EASE = [0.23, 1, 0.32, 1] as const;

/** A picture that opens its page; the site's name when there is no picture. */
function Shot({ url, thumb, className, children }: { url: string; thumb?: string; className?: string; children?: React.ReactNode }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className={cn("group/shot relative block overflow-hidden rounded-lg bg-casuro-muted ring-1 ring-casuro-dark/8", className)}>
      <Picture url={url} thumb={thumb} className="transition-transform duration-500 group-hover/shot:scale-[1.04]" />
      {children}
    </a>
  );
}

/** While the scouts research: each page they open lands on the board as it happens. */
function LiveFinds({ finds }: { finds: string[] }) {
  return (
    <div>
      <p className="mb-2.5 text-[12.5px]"><ShimmerText>Looking…</ShimmerText></p>
      <div className="grid grid-cols-3 gap-2">
        <AnimatePresence initial={false}>
          {finds.slice(-24).map((u) => (
            <motion.div key={u} layout initial={{ opacity: 0, scale: 0.92, filter: "blur(6px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} transition={{ duration: 0.45, ease: EASE }}>
              <Shot url={u} className="aspect-video" />
            </motion.div>
          ))}
        </AnimatePresence>
        {finds.length === 0 && [0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="aspect-video rounded-lg" style={{ animationDelay: `${i * 120}ms` }} />)}
      </div>
    </div>
  );
}

/** A picture only: the page's own thumbnail, YouTube's, or its preview image; no link. A skeleton holds its place. */
function Picture({ url, thumb, className }: { url: string; thumb?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  const known = thumbOf(url, thumb);
  const [fetched, setFetched] = useState<string | null | undefined>(known ? null : undefined); // undefined: still asking
  useEffect(() => { if (!known) window.api.previewImage(url).then(setFetched); }, [url, known]);
  const src = known ?? fetched ?? undefined;
  if (src && !broken)
    return (
      <span className="relative block size-full">
        <Skeleton className="absolute inset-0 rounded-none" />
        <FadeImage src={src} alt="" referrerPolicy="no-referrer" onFail={() => setBroken(true)} className={cn("relative size-full object-cover", className)} />
      </span>
    );
  if (fetched === undefined && !broken) return <Skeleton className="size-full rounded-none" />;
  return <span className="flex size-full items-center justify-center bg-casuro-muted px-2 text-center font-mono text-[10px] text-casuro-dark/45">{host(url)}</span>;
}

type Inspo = Ref & { dir: Direction };
/** Like or reject one inspiration (it lives inside a direction in board.json). */
const markRef = (setBoard: SetBoard, url: string, st: "starred" | "rejected") =>
  setBoard((b) => ({ ...b, directions: (b.directions ?? []).map((d) => ({ ...d, refs: (d.refs ?? []).map((r) => (r.url === url ? { ...r, status: r.status === st ? null : st } : r)) })) }));

/** One inspiration, small: its picture and its name. On hover: dislike, like, open. */
function InspoCard({ r, i, open, setBoard, busy }: { r: Inspo; i: number; open: () => void; setBoard: SetBoard; busy: boolean }) {
  const liked = r.status === "starred";
  // Frosted glass over the picture: light fill, blur, a fine light edge, white icons.
  const btn = "flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/35 bg-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] backdrop-blur-md backdrop-saturate-150 transition-[background-color,transform] hover:scale-105 hover:bg-white/35 disabled:opacity-40";
  return (
    <motion.div layout initial={{ opacity: 0, y: 10, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      exit={{ opacity: 0, scale: 0.96, filter: "blur(6px)" }} transition={{ duration: 0.45, ease: EASE, delay: Math.min(i, 12) * 0.05 }} className="group/dir">
      <div className={cn("relative aspect-[16/10] cursor-pointer overflow-hidden rounded-lg ring-1 transition-[box-shadow]", liked ? "ring-2 ring-casuro-dark" : "ring-casuro-dark/10 group-hover/dir:ring-casuro-dark/30")} onClick={open}>
        <Picture url={r.url} thumb={r.thumb} className="transition-transform duration-500 group-hover/dir:scale-[1.04]" />
        {/* On hover the picture dims a little and three glass buttons sit in its middle. */}
        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/25 opacity-0 transition-opacity duration-200 group-hover/dir:opacity-100" onClick={(e) => { e.stopPropagation(); open(); }}>
          <button type="button" disabled={busy} title="Dislike" onClick={(e) => { e.stopPropagation(); markRef(setBoard, r.url, "rejected"); }} className={btn}><ThumbsDownIcon size={16} /></button>
          <button type="button" disabled={busy} title={liked ? "Unlike" : "Like"} onClick={(e) => { e.stopPropagation(); markRef(setBoard, r.url, "starred"); }} className={cn(btn, liked && "bg-white/90 text-casuro-dark hover:bg-white")}><ThumbsUpIcon size={16} weight={liked ? "fill" : "regular"} /></button>
          <button type="button" title="Open" onClick={(e) => { e.stopPropagation(); open(); }} className={btn}><ArrowsOutSimpleIcon size={16} /></button>
        </div>
      </div>
      <button type="button" onClick={open} className="mt-1.5 flex w-full cursor-pointer items-center gap-1 px-0.5 text-left">
        {liked && <ThumbsUpIcon size={11} weight="fill" className="shrink-0 text-casuro-dark" />}
        <span className="truncate text-[12px] font-medium text-casuro-dark">{r.title || host(r.url)}</span>
      </button>
    </motion.div>
  );
}

/** One inspiration opened: the picture large, what to take from it, where it is from, and the choices. */
function InspoDetail({ r, board, setBoard, busy, onClose }: { r: Inspo; board: Board; setBoard: SetBoard; busy: boolean; onClose: () => void }) {
  const liked = r.status === "starred";
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <motion.div className="fixed inset-0 z-40 flex items-center justify-center bg-casuro-dark/15 p-8" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <motion.div initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }} transition={{ duration: 0.22, ease: EASE }}
        className="flex max-h-full w-[520px] flex-col overflow-hidden rounded-xl border border-casuro-dark/10 bg-background">
        <div className="relative shrink-0">
          <a href={r.url} target="_blank" rel="noreferrer" className="block aspect-video overflow-hidden bg-casuro-muted"><Picture url={r.url} thumb={r.thumb} /></a>
          <button type="button" onClick={onClose} title="Close"
            className="absolute top-2.5 right-2.5 flex size-7 cursor-pointer items-center justify-center rounded-md bg-background/90 text-casuro-dark/70 backdrop-blur hover:text-casuro-dark"><XIcon size={14} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 pt-4 pb-4">
          <p className="text-[16px] leading-[22px] font-semibold text-casuro-dark">{r.title || host(r.url)}</p>
          {r.why && <p className="mt-1.5 text-[13.5px] leading-5 text-casuro-dark/70">{r.why}</p>}
          <a href={r.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-casuro-dark/12 px-2.5 py-1.5 text-[12.5px] text-casuro-dark hover:bg-casuro-muted">
            {r.source ? `Open on ${r.source}` : `Open ${host(r.url)}`} <ArrowUpRightIcon size={12} />
          </a>
          <p className="mt-2 truncate font-mono text-[11px] text-casuro-dark/40" title={r.url}>{r.url}</p>
          <Thread board={board} node={`ref:${r.url}`} setBoard={setBoard} busy={busy} focus={false} />
        </div>
        <div className="flex items-center gap-2 border-t border-casuro-dark/8 px-5 py-3">
          <button type="button" disabled={busy} onClick={() => { markRef(setBoard, r.url, "rejected"); onClose(); }}
            className="h-8 cursor-pointer rounded-lg px-3 text-[13px] text-casuro-dark/60 hover:bg-casuro-muted hover:text-casuro-dark disabled:opacity-40">
            <ThumbsDownIcon size={14} className="mr-1 inline" />Dislike
          </button>
          <button type="button" disabled={busy} onClick={() => markRef(setBoard, r.url, "starred")}
            className={cn("ml-auto flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium disabled:opacity-40", liked ? "border border-casuro-dark/15 text-casuro-dark" : "bg-casuro-dark text-casuro-dark-foreground")}>
            <ThumbsUpIcon size={14} weight={liked ? "fill" : "regular"} />{liked ? "Liked" : "Like"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export function ScriptView({ board, setBoard, busy, ask, storyboard, finds }: {
  board: Board; setBoard: SetBoard; busy: boolean; ask: (m: string) => void; storyboard: () => void;
  /** Pages the scouts opened in the round under way, newest last. */
  finds: string[];
}) {
  const script = board.script;
  const directions = board.directions ?? [];
  // Every inspiration on its own, liked ones first; the directions they came from stay in board.json for Claude.
  const all: Inspo[] = [];
  // A reference from a direction rejected before is rejected too, unless it was liked on its own.
  for (const d of directions) for (const r of d.refs ?? []) if (r.url && !all.some((x) => x.url === r.url))
    all.push({ ...r, status: r.status ?? (d.status === "rejected" ? "rejected" : null), dir: d });
  all.sort((a, b) => Number(b.status === "starred") - Number(a.status === "starred"));
  const [opened, setOpened] = useState<string | null>(null);
  const [inspoOpen, setInspoOpen] = useState(() => localStorage.getItem("inspiration") !== "closed");
  useEffect(() => localStorage.setItem("inspiration", inspoOpen ? "open" : "closed"), [inspoOpen]);
  const openedRef = all.find((r) => r.url === opened) ?? null;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {/* Inspiration first, on the left: a mood board that builds itself while Claude works. */}
      {(all.length > 0 || busy) && (
        <SideSlide open={inspoOpen} width={360}>
        <div className="h-full overflow-auto px-5 py-7">
          <div className="mb-3 flex items-center">
            <p className="font-mono text-[11px] leading-4 text-casuro-dark/55">Inspiration</p>
            <button type="button" onClick={() => setInspoOpen(false)} title="Hide inspiration"
              className="ml-auto flex size-6 cursor-pointer items-center justify-center rounded-md text-casuro-dark/45 hover:bg-casuro-muted hover:text-casuro-dark"><SidebarSimpleIcon size={14} /></button>
          </div>
          {all.length === 0 ? (
            <LiveFinds finds={finds} />
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-x-3 gap-y-4">
                <AnimatePresence initial={false} mode="popLayout">
                  {all.filter((r) => r.status !== "rejected").map((r, i) => <InspoCard key={r.url} r={r} i={i} open={() => setOpened(r.url)} setBoard={setBoard} busy={busy} />)}
                </AnimatePresence>
              </div>
            </div>
          )}
        </div>
        </SideSlide>
      )}
      <div className="relative min-w-0 flex-1 overflow-auto px-8 py-8">
        {!inspoOpen && (all.length > 0 || busy) && (
          <button type="button" onClick={() => setInspoOpen(true)} title="Show inspiration"
            className="absolute top-6 left-4 flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12px] text-casuro-dark/55 hover:bg-casuro-muted hover:text-casuro-dark">
            <SidebarSimpleIcon size={14} />Inspiration
          </button>
        )}
        <div className="mx-auto max-w-[560px]">
          {script ? (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }}>
              <div className="space-y-1">
                {script.beats.map((b, i) => (
                  <motion.div key={b.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE, delay: 0.1 + i * 0.05 }}>
                    <BeatRow beat={b} board={board} setBoard={setBoard} busy={busy} />
                  </motion.div>
                ))}
              </div>
              <button type="button" disabled={busy} onClick={storyboard}
                className="mt-8 flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-casuro-dark px-4 text-[13px] font-medium text-casuro-dark-foreground disabled:cursor-default disabled:opacity-40">
                Storyboard it <ArrowRightIcon size={14} weight="bold" />
              </button>
            </motion.div>
          ) : busy ? (
            <div className="space-y-5 pt-2">
              
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="space-y-2">
                  <div className="h-3.5 animate-pulse rounded bg-casuro-muted" style={{ width: `${70 + ((i * 13) % 25)}%`, animationDelay: `${i * 140}ms` }} />
                  <div className="h-3 w-2/5 animate-pulse rounded bg-casuro-muted/70" style={{ animationDelay: `${i * 140 + 70}ms` }} />
                </div>
              ))}
            </div>
          ) : (
            <div className="pt-24 text-center">
              <p className="text-[14px] font-medium text-casuro-dark">No script yet</p>
              <p className="mt-1 text-[13px] text-casuro-dark/55">Claude researches what works, then writes the script with directions to pick from.</p>
              <button type="button" onClick={() => ask("Research inspiration and write the script.")}
                className="mt-4 h-8 cursor-pointer rounded-lg bg-casuro-dark px-3.5 text-[13px] font-medium text-casuro-dark-foreground">Write the script</button>
            </div>
          )}
        </div>
      </div>
      <AnimatePresence>{openedRef && <InspoDetail key={openedRef.url} r={openedRef} board={board} setBoard={setBoard} busy={busy} onClose={() => setOpened(null)} />}</AnimatePresence>
    </div>
  );
}
