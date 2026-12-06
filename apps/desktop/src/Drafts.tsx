// The Drafts tab: the full renders Claude makes, newest first, each watched large and
// commented on at a moment. Those comments go to Claude with the next message, as the
// board's do (main.cjs, changesSince).

import { ArrowUpIcon, FilmSlateIcon, FolderOpenIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { mediaUrl, uid, type Board, type Draft } from "./types";
import { Create } from "./Create";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" });
};
/** A long path kept to its end, where the folder names that matter are. */
const tail = (p: string, n: number) => (p.length > n ? `…${p.slice(-(n - 1))}` : p);
const mb = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
const title = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");

function DraftItem({ d, on, open, onPick }: { d: Draft; on: boolean; open: number; onPick: () => void }) {
  const [dur, setDur] = useState<number | null>(null);
  const [shape, setShape] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  return (
    <button type="button" onClick={onPick}
      className={cn("flex w-full min-w-0 cursor-pointer flex-col items-stretch gap-1.5 overflow-hidden rounded-lg p-2 text-left transition-colors", on ? "bg-casuro-muted" : "hover:bg-casuro-muted/60")}>
      <span className="relative block aspect-video w-full overflow-hidden rounded-md bg-black">
        {!ready && <Skeleton className="absolute inset-0 rounded-none" />}
        <video src={`${mediaUrl(d.path)}#t=1`} muted preload="metadata" className="size-full object-cover transition-opacity duration-300" style={{ opacity: ready ? 1 : 0 }}
          onLoadedData={() => setReady(true)} onLoadedMetadata={(e) => { const v = e.currentTarget; setDur(v.duration); setShape(v.videoHeight > v.videoWidth * 1.1 ? "9:16" : Math.abs(v.videoHeight - v.videoWidth) < 8 ? "1:1" : null); }} />
        {dur !== null && <span className="absolute bottom-1 left-1 rounded bg-black/55 px-1 font-mono text-[10px] text-white">{clock(dur)}</span>}
        {shape && <span className="absolute bottom-1 right-1 rounded bg-black/55 px-1 font-mono text-[10px] text-white">{shape}</span>}
        {open > 0 && <span className="absolute top-1 right-1 rounded bg-blue-500 px-1.5 font-mono text-[10px] font-medium text-white">{open}</span>}
      </span>
      <span className="truncate px-0.5 text-[13px] font-medium capitalize text-casuro-dark" title={`${when(d.at)} · ${mb(d.size)} · ${d.full}`}>{title(d.name)}</span>
    </button>
  );
}

export function Drafts({ board, busy, setBoard, send }: { board: Board; busy: boolean; setBoard: (fn: (b: Board) => Board) => void; send: (message: string) => void }) {
  // Under the player: comment on this cut, or create another format from it.
  const [mode, setMode] = useState<"comment" | "create">("comment");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [playerReady, setPlayerReady] = useState(false);
  const [tallOf, setTallOf] = useState<Record<string, boolean>>({}); // which cuts are vertical: shown in a phone
  const [now, setNow] = useState(0);
  const [at, setAt] = useState<number | null>(null); // the moment a comment being written is pinned to
  const [text, setText] = useState("");
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    window.api.drafts().then(setDrafts);
    return window.api.onDrafts(setDrafts);
  }, []);
  const draft = drafts.find((d) => d.path === picked) ?? drafts[0] ?? null;
  const tall = draft ? !!tallOf[draft.path] : false;
  const node = draft ? `draft:${draft.path}` : "";
  const comments = useMemo(
    () => board.comments.filter((c) => c.node === node).sort((a, b) => (a.seconds ?? 0) - (b.seconds ?? 0) || a.at.localeCompare(b.at)),
    [board.comments, node],
  );
  const openOf = (d: Draft) => board.comments.filter((c) => c.node === `draft:${d.path}` && c.by === "you" && !c.resolved).length;
  const seek = (s: number) => { const v = video.current; if (v) { v.currentTime = s; v.pause(); } };
  const pin = at ?? now;

  const post = () => {
    const t = text.trim();
    if (!t || !draft) return;
    setBoard((b) => ({ ...b, comments: [...b.comments, { id: uid("dc"), node, by: "you", text: t, at: new Date().toISOString(), resolved: false, time: clock(pin), seconds: Math.round(pin * 10) / 10 }] }));
    setText("");
    setAt(null);
  };

  if (!draft)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
        <FilmSlateIcon size={28} className="text-casuro-dark/30" />
        <p className="text-[14px] font-medium text-casuro-dark">No previews yet</p>
        <p className="max-w-xs text-[13px] text-casuro-dark/55">When the design is settled, ask Claude for the full video. Every render lands here, newest first.</p>
      </div>
    );

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="w-48 shrink-0 space-y-1 overflow-auto p-1.5">
        {drafts.map((d) => <DraftItem key={d.path} d={d} on={d.path === draft.path} open={openOf(d)} onPick={() => { if (d.path !== draft.path) setPlayerReady(false); setPicked(d.path); setAt(null); }} />)}
      </div>

      <div className="flex min-w-0 flex-1 flex-col overflow-auto px-5 py-4">
        <div className="mx-auto w-full max-w-[1040px]">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="shrink-0 text-[15px] font-semibold capitalize text-casuro-dark">{title(draft.name)}</h2>
            {duration > 0 && <span className="shrink-0 text-xs text-casuro-dark/45">{clock(duration)}</span>}
            <button type="button" onClick={() => setBoard((b) => ({ ...b, status: b.status === "published" ? "draft" : "published" }))}
              title={board.status === "published" ? "Published. Click to mark it a draft again" : "Mark this board as published"}
              className={cn("ml-auto flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors",
                board.status === "published" ? "text-emerald-700 dark:text-emerald-400" : "text-casuro-dark/55 hover:bg-casuro-muted hover:text-casuro-dark")}>
              <span className={cn("size-1.5 rounded-full", board.status === "published" ? "bg-emerald-500" : "bg-casuro-dark/25")} />
              {board.status === "published" ? "Published" : "Mark as published"}
            </button>
            <button type="button" onClick={() => window.api.revealFile(draft.path)} title={`Show in Finder: ${draft.full}`}
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-casuro-dark/50 hover:bg-casuro-muted hover:text-casuro-dark">
              <FolderOpenIcon size={15} />
            </button>
          </div>
          {/* A vertical cut plays at a phone's shape and size: just the picture, rounded, no device
              drawn around it. The tree is the same either way, so the video is not reloaded. */}
          <div className={tall ? "relative mx-auto overflow-hidden rounded-[22px] bg-black ring-1 ring-casuro-dark/10" : "relative w-full"}
            style={tall ? { height: "min(66vh, 720px)", aspectRatio: "9 / 16" } : undefined}>
            {!playerReady && <Skeleton className={tall ? "absolute inset-0 rounded-[22px]" : "absolute inset-0 rounded-xl"} />}
            <video ref={video} key={draft.path} src={mediaUrl(draft.path)} controls playsInline onLoadedData={() => setPlayerReady(true)}
              style={{ opacity: playerReady ? 1 : 0, transition: "opacity 300ms cubic-bezier(0.23, 1, 0.32, 1)" }}
              className={tall ? "size-full object-cover" : "aspect-video max-h-[62vh] w-full rounded-xl bg-black object-contain"}
              onLoadedMetadata={(e) => { const v = e.currentTarget; setDuration(v.duration); const t = v.videoHeight > v.videoWidth; setTallOf((m) => (m[draft.path] === t ? m : { ...m, [draft.path]: t })); }}
              onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} />
          </div>

          {/* Where the comments sit on the draft's own timeline. */}
          {comments.some((c) => c.seconds !== undefined) && <div className="relative mt-3 h-6">
            <div className="absolute inset-x-0 top-1/2 h-px bg-casuro-dark/10" />
            {duration > 0 && <div className="absolute top-1/2 h-px bg-casuro-dark/40" style={{ width: `${(now / duration) * 100}%` }} />}
            {duration > 0 && comments.filter((c) => c.seconds !== undefined).map((c) => (
              <button key={c.id} type="button" title={`${c.time} · ${c.text}`} onClick={() => seek(c.seconds!)}
                className={cn("absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full ring-2 ring-background transition-transform hover:scale-150",
                  c.by === "claude" ? "bg-casuro-dark/40" : c.resolved ? "bg-casuro-dark/30" : "bg-blue-500")}
                style={{ left: `${(c.seconds! / duration) * 100}%` }} />
            ))}
          </div>}

          <div className="mt-4 rounded-xl border border-casuro-dark/10 bg-background">
            <div className="flex items-center gap-1 border-b border-casuro-dark/8 px-2 py-1.5">
              {(["comment", "create"] as const).map((m) => (
                <button key={m} type="button" onClick={() => setMode(m)}
                  className={cn("h-7 cursor-pointer rounded-md px-2.5 text-[12.5px] font-medium transition-colors", mode === m ? "bg-casuro-muted text-casuro-dark" : "text-casuro-dark/50 hover:text-casuro-dark")}>
                  {m === "comment" ? `Comments${comments.length ? ` · ${comments.length}` : ""}` : "Create"}
                </button>
              ))}
            </div>
            {mode === "create" ? (
              <Create source={draft.path} busy={busy} send={send} />
            ) : (
            <div className="p-1">
            {comments.length > 0 && (
              <div className="divide-y divide-casuro-dark/5 px-2">
                {comments.map((c) => (
                  <div key={c.id} className="flex items-start gap-3 py-2.5 text-[14px] leading-[21px]">
                    <button type="button" onClick={() => c.seconds !== undefined && seek(c.seconds)}
                      className="mt-px shrink-0 cursor-pointer rounded-md bg-casuro-muted px-1.5 font-mono text-[11.5px] leading-5 text-casuro-dark hover:bg-casuro-dark hover:text-casuro-dark-foreground">
                      {c.time ?? "–"}
                    </button>
                    <div className="min-w-0 flex-1">
                      <span className="mr-2 text-[13px] font-semibold text-casuro-dark">{c.by === "you" ? "You" : "Claude"}</span>
                      <span className={cn(c.by === "claude" ? "text-casuro-dark/70" : c.resolved ? "text-casuro-dark/45" : "text-casuro-dark")}>{c.text}</span>
                    </div>
                    <span className="shrink-0 text-xs text-casuro-dark/40">{when(c.at)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2 p-1">
              <button type="button" title="The moment this comment is pinned to; click to go there" onClick={() => seek(pin)}
                className="mb-1 shrink-0 cursor-pointer rounded-md bg-casuro-muted px-1.5 font-mono text-[11.5px] leading-6 text-casuro-dark">
                {clock(pin)}
              </button>
              <textarea value={text} rows={1} disabled={busy}
                placeholder={busy ? "Claude is working; comment after this round" : `Comment at ${clock(pin)}`}
                onFocus={() => { setAt(video.current?.currentTime ?? now); video.current?.pause(); }}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); post(); } if (e.key === "Escape") { setAt(null); (e.target as HTMLTextAreaElement).blur(); } }}
                className="min-h-8 flex-1 resize-none border-0 bg-transparent px-1 py-1.5 text-[14px] leading-[21px] shadow-none outline-hidden focus:shadow-none [field-sizing:content]" />
              <button type="button" onClick={post} disabled={!text.trim() || busy} title="Add  ↵"
                className="mb-0.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-casuro-dark text-casuro-dark-foreground disabled:cursor-default disabled:bg-casuro-muted disabled:text-casuro-dark/30">
                <ArrowUpIcon size={13} weight="bold" />
              </button>
            </div>
          </div>

            )}
          </div>
        </div>
      </div>
    </div>
  );
}
