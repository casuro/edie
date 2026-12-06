import { useEffect, useRef, useState } from "react";
import { isImage, isVideo, mediaUrl, uid, type Board, type Card, type Meta } from "./types";

const when = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const KIND: Record<Card["kind"], string> = { idea: "Idea", clip: "Clip", set: "Takes", reference: "Reference", quote: "Quote", question: "Question", note: "Note", section: "Section" };

/** Opens beside the canvas when a card is picked: the clip large, the marks, the thread. */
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
  const markable = card.kind !== "section" && card.kind !== "note";

  return (
    <aside className="inspector" onKeyDown={(e) => e.stopPropagation()}>
      <div className="i-head">
        <span className="i-kind">{set ? `${set.title} · Take ${String.fromCharCode(65 + take)}` : KIND[card.kind]}{card.time ? ` · ${card.time}` : ""}</span>
        <button className="x" onClick={onClose} title="Close (Esc)">×</button>
      </div>
      <div className="i-scroll" ref={list}>
        {card.media && isVideo(card.media) && <video className="i-media" src={mediaUrl(card.media)} controls loop autoPlay muted playsInline key={card.media} />}
        {card.media && isImage(card.media) && <img className="i-media" src={mediaUrl(card.media)} />}
        {card.media && /^https?:/.test(card.media) && !isImage(card.media) && <a className="i-link" href={card.media} target="_blank" rel="noreferrer">{card.media}</a>}

        {mine ? (
          <div className="i-edit">
            {card.kind !== "note" && <input value={card.title ?? ""} placeholder="Title" disabled={busy} onChange={(e) => edit({ title: e.target.value })} />}
            <textarea value={card.body ?? ""} rows={3} disabled={busy} placeholder={card.kind === "note" ? "A note for Claude" : "What to take from it"} onChange={(e) => edit({ body: e.target.value })} />
            {card.kind === "reference" && !card.media?.startsWith("refs/") && <input value={card.media ?? ""} placeholder="Link (https://…)" disabled={busy} onChange={(e) => edit({ media: e.target.value || null })} />}
          </div>
        ) : (
          <div className="i-text">
            <h2>{card.kind === "quote" ? `“${card.body}”` : card.title}</h2>
            {card.kind !== "quote" && card.body && <p>{card.body}</p>}
          </div>
        )}

        {markable && (
          <div className="seg">
            <button className={card.status === "starred" ? "on" : ""} disabled={busy} onClick={() => mark(card.id, "starred")}>★ Star</button>
            <button className={card.status === "rejected" ? "on" : ""} disabled={busy} onClick={() => mark(card.id, "rejected")}>✕ Reject</button>
          </div>
        )}

        {comments.length > 0 && (
          <div className="thread">
            {comments.map((c) => (
              <div key={c.id} className={`msg ${c.by} ${c.resolved ? "resolved" : ""}`}>
                <span className="who">{c.by === "you" ? "You" : "Claude"}<em>{when(c.at)}</em></span>
                <p>{c.text}</p>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="i-foot">
        <textarea ref={input} value={text} rows={2} disabled={busy} placeholder="Comment…  (S star · R reject when not typing)" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); post(); } }} />
      </div>
    </aside>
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
          <span key={s} className="chip" title={s}>▶ {s.split("/").pop()}<button onClick={() => setSources(sources.filter((x) => x !== s))}>×</button></span>
        ))}
        <button className="chip add" onClick={() => window.api.pickSources().then((p) => setSources([...new Set([...sources, ...p])]))}>+ Footage</button>
      </div>
      {error && <p className="err">{error}</p>}
      <button className="primary wide" disabled={!brief.trim()} onClick={() => ask("", { ...board, brief: brief.trim(), sources })}>Draft the board</button>
    </div>
  );
}

/** Bottom-left: what Claude is doing, one line; opens to the rounds and a message box. */
export function Status({ meta, busy, error, board, ask, focus }: {
  meta: Meta; busy: boolean; error: string; board: Board; ask: (m: string) => void; focus: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);
  const last = meta.log[meta.log.length - 1];
  const lastText = [...(last?.events ?? [])].reverse().find((e) => e.kind !== "tool")?.text;
  const lastTool = [...(last?.events ?? [])].reverse().find((e) => e.kind === "tool")?.text;
  const line = busy ? (lastTool ?? "Starting…") : (error || lastText || "");
  const openComments = board.comments.filter((c) => c.by === "you" && !c.resolved);
  useEffect(() => { if (!busy) setConfirmStop(false); }, [busy]);

  return (
    <div className={`status ${open ? "open" : ""}`}>
      {open && (
        <div className="s-pop">
          {openComments.length > 0 && (
            <div className="s-open">
              <span className="s-label">Waiting to send</span>
              {openComments.map((c) => {
                const n = board.nodes.find((x) => x.id === c.node);
                return <button key={c.id} onClick={() => focus(c.node)}><b>{n?.title || "Card"}</b> {c.text}</button>;
              })}
            </div>
          )}
          <div className="s-log">
            {meta.log.map((r) => (
              <div key={r.round} className="s-round">
                <span className="s-label">Round {r.round} · {when(r.at)}</span>
                {r.message && <p className="you">{r.message}</p>}
                {r.events.filter((e) => e.kind !== "tool").map((e, i) => <p key={i} className={e.kind}>{e.text}</p>)}
              </div>
            ))}
          </div>
          <textarea value={text} rows={2} disabled={busy} placeholder="Message about the whole board · ⌘↵ sends" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) { e.preventDefault(); ask(text.trim()); setText(""); } }} />
        </div>
      )}
      <div className="s-bar">
        <button className="s-main" onClick={() => setOpen(!open)}>
          <i className={busy ? "dot live" : error ? "dot err" : "dot"} />
          <b>{busy ? `Round ${last?.round ?? ""}` : "Claude"}</b>
          <span>{line}</span>
        </button>
        {busy && (confirmStop ? (
          <button className="s-stop really" onClick={() => window.api.stop()}>Stop this round?</button>
        ) : (
          <button className="s-stop" onClick={() => setConfirmStop(true)}>Stop</button>
        ))}
      </div>
    </div>
  );
}
