import { ArrowUpIcon, CaretLeftIcon, CaretRightIcon, ChatCircleIcon, CheckCircleIcon, FilmStripIcon, PlusIcon, StarIcon, StopIcon, WarningCircleIcon, XCircleIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { isImage, isVideo, mediaUrl, uid, type Auth, type Board, type Card, type Meta, type Round } from "./types";

const when = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const KIND: Record<Card["kind"], string> = { idea: "Idea", clip: "Clip", set: "Takes", reference: "Reference", quote: "Quote", question: "Question", note: "Note", section: "Group" };

/** A small comment box that floats beside the card it belongs to: the marks, the thread, a composer. */
export function Inspector({ board, card, busy, setBoard, mark, onClose }: {
  board: Board; card: Card; busy: boolean; setBoard: (fn: (b: Board) => Board) => void; mark: (id: string, s: "starred" | "rejected") => void; onClose: () => void;
}) {
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const comments = board.comments.filter((c) => c.node === card.id);
  const mine = card.by === "you";
  const set = board.nodes.find((n) => n.kind === "set" && n.takes?.includes(card.id));
  const take = set ? set.takes!.indexOf(card.id) : -1;
  const edit = (patch: Partial<Card>) => setBoard((b) => ({ ...b, nodes: b.nodes.map((n) => (n.id === card.id ? { ...n, ...patch } : n)) }));
  const post = () => {
    const t = text.trim();
    if (!t) return;
    setBoard((b) => ({ ...b, comments: [...b.comments, { id: uid("uc"), node: card.id, by: "you", text: t, at: new Date().toISOString(), resolved: false }] }));
    setText("");
  };
  useEffect(() => { list.current?.scrollTo({ top: 1e6 }); }, [comments.length]);
  useEffect(() => { if (!mine) input.current?.focus({ preventScroll: true }); }, [card.id, mine]);
  const markable = card.kind !== "section" && card.kind !== "note";
  const title = set ? `${set.title} · ${String.fromCharCode(65 + take)}` : card.kind === "quote" ? "Quote" : card.title || KIND[card.kind];

  return (
    <div className="pop nowheel nopan" onMouseDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div className="pop-head">
        <span className="pop-title">{title}</span>
        {markable && (
          <>
            <button className={card.status === "starred" ? "icon-btn on" : "icon-btn"} disabled={busy} title="Star  S" onClick={() => mark(card.id, "starred")}>
              <StarIcon size={14} weight={card.status === "starred" ? "fill" : "regular"} />
            </button>
            <button className={card.status === "rejected" ? "icon-btn on" : "icon-btn"} disabled={busy} title="Reject  R" onClick={() => mark(card.id, "rejected")}><XCircleIcon size={15} /></button>
          </>
        )}
        <button className="icon-btn" onClick={onClose} title="Close  Esc"><XIcon size={13} /></button>
      </div>

      {mine && (
        <div className="pop-edit">
          {card.kind !== "note" && <input value={card.title ?? ""} placeholder="Title" disabled={busy} onChange={(e) => edit({ title: e.target.value })} />}
          <textarea value={card.body ?? ""} rows={2} autoFocus={!card.body} disabled={busy} placeholder={card.kind === "note" ? "A note for the agent" : "What to take from it"}
            onKeyDown={(e) => e.stopPropagation()} onChange={(e) => edit({ body: e.target.value })} />
          {card.kind === "reference" && !card.media?.startsWith("refs/") && <input value={card.media ?? ""} placeholder="Link (https://…)" disabled={busy} onChange={(e) => edit({ media: e.target.value || null })} />}
        </div>
      )}
      {!mine && card.body && card.kind !== "quote" && <p className="pop-body">{card.body}</p>}
      {card.media && /^https?:/.test(card.media) && !isImage(card.media) && !isVideo(card.media) && <a className="pop-link" href={card.media} target="_blank" rel="noreferrer">{card.media}</a>}

      {comments.length > 0 && (
        <div className="pop-thread" ref={list}>
          {comments.map((c) => (
            <div key={c.id} className={`msg ${c.by} ${c.resolved ? "resolved" : ""}`}>
              <span className="who">{c.by === "you" ? "You" : "Claude"}<em>{when(c.at)}</em></span>
              <p>{c.text}</p>
            </div>
          ))}
        </div>
      )}
      {!mine && (
        <div className="composer">
          <textarea ref={input} value={text} rows={1} disabled={busy} placeholder="Comment" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onClose(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); post(); } }} />
          <button className="send" disabled={!text.trim() || busy} onClick={post} title="Add  ↵"><ArrowUpIcon size={13} weight="bold" /></button>
        </div>
      )}
    </div>
  );
}

/** The first screen of an empty board: what we are making, from which footage. */
export function Start({ board, error, ask }: { board: Board; error: string; ask: (m: string, next?: Board) => void }) {
  const [brief, setBrief] = useState(board.brief);
  const [sources, setSources] = useState<string[]>(board.sources);
  return (
    <div className="start">
      <h2>What are we making?</h2>
      <textarea value={brief} rows={5} placeholder="The video, who it is for, the feel you want." onChange={(e) => setBrief(e.target.value)} />
      <div className="chips">
        {sources.map((s) => (
          <span key={s} className="chip" title={s}><FilmStripIcon size={13} />{s.split("/").pop()}<button onClick={() => setSources(sources.filter((x) => x !== s))}><XIcon size={11} /></button></span>
        ))}
        <button className="chip add" onClick={() => window.api.pickSources().then((p) => setSources([...new Set([...sources, ...p])]))}><PlusIcon size={12} />Footage</button>
      </div>
      {error && <p className="err">{error}</p>}
      <button className="primary wide" disabled={!brief.trim()} onClick={() => ask("", { ...board, brief: brief.trim(), sources })}>Draft the board</button>
    </div>
  );
}

/** A small pill, only while Claude works, when something failed, or for a moment after a round lands. */
export function Status({ busy, error, toast, round, step }: { busy: boolean; error: string; toast: string; round: number; step: string }) {
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { if (!busy) setConfirm(false); }, [busy]);
  if (busy)
    return (
      <div className="status">
        <i className="dot live" />
        <b>Round {round}</b>
        <span>{step || "Starting…"}</span>
        <button className={confirm ? "stop really" : "stop"} onClick={() => (confirm ? window.api.stop() : setConfirm(true))}>{confirm ? "Stop round?" : "Stop"}</button>
      </div>
    );
  if (error) return <div className="status err"><WarningCircleIcon size={15} weight="fill" /><span>{error}</span></div>;
  return <div className="status ok"><CheckCircleIcon size={15} weight="fill" /><span>{toast}</span></div>;
}

/** A clip large, over a dim canvas. ← → step through the board's clips in order. */
export function Viewer({ board, card, list, busy, mark, onComment, onGo, onClose }: {
  board: Board; card: Card; list: string[]; busy: boolean; mark: (id: string, s: "starred" | "rejected") => void;
  onComment: (id: string) => void; onGo: (id: string) => void; onClose: () => void;
}) {
  const i = list.indexOf(card.id);
  const set = board.nodes.find((n) => n.kind === "set" && n.takes?.includes(card.id));
  const title = set ? `${set.title} · ${String.fromCharCode(65 + set.takes!.indexOf(card.id))} · ${card.title}` : card.title;
  const comments = board.comments.filter((c) => c.node === card.id).length;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea")) return;
      e.stopImmediatePropagation();
      if (e.key === "Escape" || e.code === "Space") { e.preventDefault(); onClose(); }
      if (e.key === "ArrowRight" && i < list.length - 1) onGo(list[i + 1]);
      if (e.key === "ArrowLeft" && i > 0) onGo(list[i - 1]);
      if (!busy && e.key === "s") mark(card.id, "starred");
      if (!busy && e.key === "r") mark(card.id, "rejected");
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [i, list, card.id, busy, mark, onGo, onClose]);

  return (
    <div className="viewer" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="v-stage">
        {card.media && isVideo(card.media) && <video src={mediaUrl(card.media)} controls autoPlay loop playsInline key={card.media} />}
        {card.media && isImage(card.media) && <img src={mediaUrl(card.media)} />}
        <div className="v-bar">
          <span className="v-title">{title}{card.time && <em>{card.time}</em>}</span>
          <span className="v-count">{i + 1} / {list.length}</span>
          <button className="icon-btn" disabled={i <= 0} onClick={() => onGo(list[i - 1])} title="Previous  ←"><CaretLeftIcon size={15} /></button>
          <button className="icon-btn" disabled={i >= list.length - 1} onClick={() => onGo(list[i + 1])} title="Next  →"><CaretRightIcon size={15} /></button>
          <span className="v-sep" />
          <button className={card.status === "starred" ? "icon-btn on" : "icon-btn"} disabled={busy} onClick={() => mark(card.id, "starred")} title="Star  S"><StarIcon size={15} weight={card.status === "starred" ? "fill" : "regular"} /></button>
          <button className={card.status === "rejected" ? "icon-btn on" : "icon-btn"} disabled={busy} onClick={() => mark(card.id, "rejected")} title="Reject  R"><XCircleIcon size={16} /></button>
          <button className="icon-btn" onClick={() => onComment(card.id)} title="Comment"><ChatCircleIcon size={15} />{comments > 0 && <span className="v-n">{comments}</span>}</button>
          <span className="v-sep" />
          <button className="icon-btn" onClick={onClose} title="Close  Esc"><XIcon size={14} /></button>
        </div>
      </div>
    </div>
  );
}
