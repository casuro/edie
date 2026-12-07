// Styles: reusable looks, each one HTML page the agent writes. They live beside the boards and any
// board can attach them. This file draws a style's page (a live preview and its tags), its card on the
// home screen, and the picker a board uses to attach styles.

import { cn } from "@/lib/utils";
import { CheckIcon, FolderOpenIcon, PlusIcon, SwatchesIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { homeUrl, type Board, type Recent } from "./types";

type SetBoard = (fn: (b: Board) => Board) => void;

/**
 * A style's page, running. It is loaded from its own file in a sandboxed frame, so its scripts and
 * fonts work but it cannot reach the app. `fit` draws it at video size and scales it to its box.
 */
export function StyleFrame({ path, at, fit, className }: { path: string; at: number; fit?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.2);
  useEffect(() => {
    if (!fit || !box.current) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / 1280));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [fit]);
  const src = `${homeUrl(path)}?v=${Math.round(at)}`;
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(false), [src]);
  const fade = { opacity: shown ? 1 : 0, transition: "opacity 320ms cubic-bezier(0.23, 1, 0.32, 1)" };
  if (!fit) return <iframe key={src} src={src} sandbox="allow-scripts" title="Style preview" onLoad={() => setShown(true)} style={fade} className={cn("size-full border-0 bg-white", className)} />;
  return (
    <div ref={box} className={cn("relative aspect-video overflow-hidden bg-casuro-muted", className)}>
      {!shown && <div className="absolute inset-0 animate-pulse bg-casuro-muted" />}
      <iframe key={src} src={src} sandbox="allow-scripts" title="" tabIndex={-1} aria-hidden onLoad={() => setShown(true)}
        className="pointer-events-none absolute top-0 left-0 h-[720px] w-[1280px] origin-top-left border-0 bg-white" style={{ transform: `scale(${scale})`, ...fade }} />
    </div>
  );
}

function Tags({ tags, onChange, busy }: { tags: string[]; onChange: (t: string[]) => void; busy: boolean }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const t = draft.trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, "-");
    if (t && !tags.includes(t)) onChange([...tags, t]);
    setDraft("");
  };
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <span key={t} className="group/tag flex h-6 items-center gap-1 rounded-md bg-casuro-muted pr-1 pl-2 text-[12px] text-casuro-dark/75">
          {t}
          <button type="button" disabled={busy} onClick={() => onChange(tags.filter((x) => x !== t))} title={`Remove ${t}`}
            className="flex size-4 cursor-pointer items-center justify-center rounded text-casuro-dark/35 hover:text-casuro-dark disabled:opacity-40"><XIcon size={10} weight="bold" /></button>
        </span>
      ))}
      <input value={draft} disabled={busy} onChange={(e) => setDraft(e.target.value)} placeholder={tags.length ? "Add a tag" : "Add tags, e.g. minimal"}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } if (e.key === "Backspace" && !draft && tags.length) onChange(tags.slice(0, -1)); e.stopPropagation(); }}
        onBlur={add}
        className="h-6 w-36 min-w-0 border-0 bg-transparent p-0 text-[12px] text-casuro-dark outline-none placeholder:text-casuro-dark/35" />
    </div>
  );
}

/** A style whose page exists: the page, live, with its tags above. The chat stays beside it. */
export function StyleView({ dir, at, board, setBoard, busy }: { dir: string; at: number; board: Board; setBoard: SetBoard; busy: boolean }) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-casuro-dark/8 px-4">
        <Tags tags={board.tags ?? []} busy={busy} onChange={(tags) => setBoard((b) => ({ ...b, tags }))} />
        <button type="button" onClick={() => window.api.reveal()} title="Show the style's folder in Finder"
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-casuro-dark/50 hover:bg-casuro-muted hover:text-casuro-dark"><FolderOpenIcon size={15} /></button>
      </div>
      <div className="min-h-0 flex-1 bg-casuro-muted p-3">
        <StyleFrame path={`${dir}/index.html`} at={at} className="rounded-lg border border-casuro-dark/10" />
      </div>
    </div>
  );
}

const EASE = [0.23, 1, 0.32, 1] as const;

/**
 * The styles, in a dialog from the top bar: open one, start a new one, and on a board choose which
 * ones the agent should follow.
 */
export function StylesDialog({ styles, board, setBoard, busy, onOpen, onNew, onClose, onDeleted }: {
  styles: Recent[]; /** The board that is open, if one is: its styles can be ticked. */ board: Board | null; setBoard: SetBoard;
  busy: boolean; onOpen: (dir: string) => void; onNew: () => void; onClose: () => void; /** A style went to the Trash. */ onDeleted: (dir: string) => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null); // the style whose delete was pressed once
  const remove = async (dir: string) => {
    if (confirming !== dir) return setConfirming(dir);
    setConfirming(null);
    if ((await window.api.trashBoard(dir)).ok) onDeleted(dir);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  const on = new Set(board?.styles ?? []);
  const toggle = (dir: string) => setBoard((b) => { const cur = new Set(b.styles ?? []); if (cur.has(dir)) cur.delete(dir); else cur.add(dir); return { ...b, styles: [...cur] }; });
  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center bg-casuro-dark/20 p-8" style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <motion.div role="dialog" aria-label="Styles" className="flex max-h-full w-[min(760px,100%)] flex-col overflow-hidden rounded-2xl border border-casuro-dark/10 bg-background"
        initial={{ opacity: 0, y: 14, scale: 0.975 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.985 }} transition={{ duration: 0.26, ease: EASE }}>
        <div className="flex shrink-0 items-center gap-2 px-5 pt-4 pb-4">
          <h2 className="min-w-0 flex-1 text-[15px] font-semibold text-casuro-dark">Styles</h2>
          <button type="button" onClick={onNew} disabled={busy} className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-casuro-dark pr-2.5 pl-2 text-[12.5px] font-medium text-casuro-dark-foreground transition-transform active:scale-[0.97] disabled:opacity-40">
            <PlusIcon size={12} weight="bold" />New style
          </button>
          <button type="button" onClick={onClose} title="Close" className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-casuro-dark/55 hover:bg-casuro-muted hover:text-casuro-dark"><XIcon size={14} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 pt-0.5 pb-5">
          {styles.length === 0 ? (
            <button type="button" onClick={onNew} disabled={busy} className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-casuro-dark/15 py-12 text-[13.5px] font-medium text-casuro-dark/60 transition-colors hover:border-casuro-dark/30 hover:text-casuro-dark">
              <PlusIcon size={14} />New style
            </button>
          ) : (
            <div className="grid grid-cols-3 items-start gap-x-3 gap-y-4">
              <AnimatePresence mode="popLayout">
                {styles.map((r, i) => (
                  <motion.div key={r.dir} layout className="group/card relative"
                    initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.32, ease: EASE, delay: Math.min(i, 8) * 0.035 }}>
                    <StyleCard r={r} open={() => !busy && onOpen(r.dir)} active={on.has(r.dir)} />
                    <button type="button" disabled={busy} onClick={() => remove(r.dir)} onBlur={() => setConfirming(null)} title="Delete this style (it goes to the Trash)"
                      className={cn("absolute top-2 right-2 flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium backdrop-blur transition-opacity disabled:opacity-50",
                        confirming === r.dir ? "bg-red-600 text-white" : "bg-background/90 text-casuro-dark/60 opacity-0 hover:text-casuro-dark focus-visible:opacity-100 group-hover/card:opacity-100")}>
                      {confirming === r.dir ? "Delete?" : <TrashIcon size={12} />}
                    </button>
                    {board && r.html && (
                      <button type="button" disabled={busy} onClick={() => toggle(r.dir)} title={on.has(r.dir) ? "This board follows it. Click to stop" : "Use on this board"}
                        className={cn("absolute top-2 left-2 flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-[11.5px] font-medium backdrop-blur transition-opacity disabled:opacity-50",
                          on.has(r.dir) ? "bg-casuro-dark text-casuro-dark-foreground" : "bg-background/90 text-casuro-dark/75 opacity-0 hover:text-casuro-dark focus-visible:opacity-100 group-hover/card:opacity-100")}>
                        {on.has(r.dir) ? <><CheckIcon size={11} weight="bold" />On this board</> : "Use on this board"}
                      </button>
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

/** A style as a card: its page in small, its name and tags. */
export function StyleCard({ r, open, active }: { r: Recent; open: () => void; /** Attached to the open board. */ active?: boolean }) {
  return (
    <button type="button" onClick={open} aria-label={r.title} className="group block w-full cursor-pointer bg-transparent p-0 text-left outline-hidden">
      <div className={cn("relative overflow-hidden rounded-xl bg-casuro-muted ring-1 transition-shadow duration-200", active ? "ring-2 ring-casuro-dark" : "ring-casuro-dark/12 group-hover:ring-casuro-dark/30 group-focus-visible:ring-2 group-focus-visible:ring-casuro-dark")}>
        {r.html ? <StyleFrame path={r.html.path} at={r.html.at} fit /> : <div className="flex aspect-video items-center justify-center text-casuro-dark/30"><SwatchesIcon size={18} /></div>}
      </div>
      <div className="mt-2 truncate px-0.5 text-[13px] leading-5 font-medium text-casuro-dark" title={r.tags.join(", ") || undefined}>{r.title}</div>
    </button>
  );
}
