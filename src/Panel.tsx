import { useEffect, useRef, useState } from "react";
import { isImage, isVideo, mediaUrl, uid, type Board, type Card, type Meta } from "./types";

type Props = {
  board: Board; meta: Meta; card: Card | null; busy: boolean; error: string; empty: boolean;
  setBoard: (fn: (b: Board) => Board) => void;
  ask: (message: string, next?: Board) => void;
  onClose: () => void;
  focus: (id: string) => void;
};

const when = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function Field({ value, onChange, placeholder, rows = 1, disabled }: { value: string; onChange: (v: string) => void; placeholder: string; rows?: number; disabled?: boolean }) {
  return rows > 1 ? (
    <textarea value={value} rows={rows} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
  ) : (
    <input value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
  );
}

function CardPanel({ board, card, busy, setBoard, onClose }: Props & { card: Card }) {
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const comments = board.comments.filter((c) => c.node === card.id);
  const mine = card.by === "you";
  const edit = (patch: Partial<Card>) => setBoard((b) => ({ ...b, nodes: b.nodes.map((n) => (n.id === card.id ? { ...n, ...patch } : n)) }));
  const mark = (s: "starred" | "rejected") => edit({ status: card.status === s ? null : s });
  const post = () => {
    const t = text.trim();
    if (!t) return;
    setBoard((b) => ({ ...b, comments: [...b.comments, { id: uid("uc"), node: card.id, by: "you", text: t, at: new Date().toISOString(), resolved: false }] }));
    setText("");
  };
  useEffect(() => { listRef.current?.scrollTo({ top: 1e6 }); }, [comments.length]);

  // S to star, R to reject, while nothing is being typed.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy || e.metaKey || e.ctrlKey || (e.target as HTMLElement)?.closest("input,textarea")) return;
      if (e.key === "s") mark("starred");
      if (e.key === "r") mark("rejected");
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      <div className="p-head">
        <span className="eyebrow">{card.kind}{card.time ? ` · ${card.time}` : ""} · {mine ? "yours" : `Claude, round ${card.round ?? 1}`}</span>
        <button className="x" onClick={onClose} title="Close (Esc)">×</button>
      </div>
      <div className="p-scroll" ref={listRef}>
        {card.media && isVideo(card.media) && <video className="p-media" src={mediaUrl(card.media)} controls loop autoPlay muted playsInline key={card.media} />}
        {card.media && isImage(card.media) && <img className="p-media" src={mediaUrl(card.media)} />}
        {card.media && /^https?:/.test(card.media) && !isImage(card.media) && <a className="p-link" href={card.media} target="_blank" rel="noreferrer">{card.media}</a>}

        {mine ? (
          <div className="p-edit">
            {card.kind !== "note" && <Field value={card.title ?? ""} placeholder="Title" onChange={(v) => edit({ title: v })} disabled={busy} />}
            <Field value={card.body ?? ""} placeholder={card.kind === "note" ? "Write a note for Claude" : "What to take from it"} rows={4} onChange={(v) => edit({ body: v })} disabled={busy} />
            {card.kind === "reference" && !card.media?.startsWith("refs/") && <Field value={card.media ?? ""} placeholder="Link (https://...)" onChange={(v) => edit({ media: v || null })} disabled={busy} />}
          </div>
        ) : (
          <div className="p-text">
            {card.title && <h2>{card.title}</h2>}
            {card.body && <p className={card.kind === "quote" ? "quote" : ""}>{card.body}</p>}
          </div>
        )}

        {card.kind !== "section" && (
          <div className="p-marks">
            <button className={card.status === "starred" ? "on" : ""} disabled={busy} onClick={() => mark("starred")}>★ Star <kbd>S</kbd></button>
            <button className={card.status === "rejected" ? "on reject" : ""} disabled={busy} onClick={() => mark("rejected")}>Reject <kbd>R</kbd></button>
          </div>
        )}

        <div className="thread">
          {comments.map((c) => (
            <div key={c.id} className={`msg ${c.by} ${c.resolved ? "resolved" : ""}`}>
              <div className="who">{c.by === "you" ? "You" : "Claude"} · {when(c.at)}{c.by === "you" && c.resolved ? " · answered" : ""}</div>
              <div>{c.text}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="p-foot">
        <textarea value={text} rows={2} disabled={busy} placeholder="Comment on this card. Enter to add." onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); post(); } }} />
        <p className="tip">Comments wait here until you press Send to Claude, so you can review the whole board first.</p>
      </div>
    </>
  );
}

function Start({ board, busy, error, ask }: Props) {
  const [brief, setBrief] = useState(board.brief);
  const [sources, setSources] = useState<string[]>(board.sources);
  return (
    <>
      <div className="p-head"><span className="eyebrow">New board</span></div>
      <div className="p-scroll p-start">
        <h2>What are we making?</h2>
        <Field value={brief} rows={7} placeholder="The video, who it is for, the feel you want, anything you already know." onChange={setBrief} disabled={busy} />
        <div className="sources">
          <span className="eyebrow">Sources</span>
          {sources.map((s) => (
            <div key={s} className="src"><span title={s}>{s.split("/").pop()}</span><button className="x" onClick={() => setSources(sources.filter((x) => x !== s))}>×</button></div>
          ))}
          <button className="ghost" disabled={busy} onClick={() => window.api.pickSources().then((p) => setSources([...new Set([...sources, ...p])]))}>Add videos</button>
        </div>
        {error && <p className="err">{error}</p>}
      </div>
      <div className="p-foot">
        <button className="primary wide" disabled={busy || !brief.trim()} onClick={() => ask("", { ...board, brief: brief.trim(), sources })}>
          {busy ? "Claude is drafting…" : "Draft the board"}
        </button>
      </div>
    </>
  );
}

function Activity({ meta, busy, error, ask, focus, board }: Props) {
  const [text, setText] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const last = meta.log[meta.log.length - 1];
  useEffect(() => { scroll.current?.scrollTo({ top: 1e6, behavior: "smooth" }); }, [last?.events.length]);
  const open = board.comments.filter((c) => c.by === "you" && !c.resolved);
  return (
    <>
      <div className="p-head"><span className="eyebrow">Rounds</span></div>
      <div className="p-scroll" ref={scroll}>
        {open.length > 0 && (
          <div className="open">
            <span className="eyebrow">Your open comments</span>
            {open.map((c) => {
              const n = board.nodes.find((x) => x.id === c.node);
              return <button key={c.id} className="open-row" onClick={() => focus(c.node)}><b>{n?.title || n?.kind || "card"}</b> {c.text}</button>;
            })}
          </div>
        )}
        {meta.log.map((r) => (
          <div key={r.round} className="round">
            <div className="r-head"><span>Round {r.round}</span><span>{when(r.at)}</span></div>
            {r.message && <div className="r-you">{r.message}</div>}
            {r.changes.length > 0 && <div className="r-changes">{r.changes.length} change{r.changes.length > 1 ? "s" : ""} from you</div>}
            {r.events.map((e, i) => <div key={i} className={`ev ${e.kind}`}>{e.text}</div>)}
            {!r.done && busy && r === last && <div className="ev working">Working…</div>}
          </div>
        ))}
        {error && <p className="err">{error}</p>}
      </div>
      <div className="p-foot">
        <textarea value={text} rows={3} disabled={busy} placeholder="Tell Claude something about the whole board…" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (text.trim()) { ask(text.trim()); setText(""); } } }} />
        <p className="tip">⌘ Enter sends this with all your marks and comments.</p>
      </div>
    </>
  );
}

export function Panel(props: Props) {
  return (
    <aside className="panel">
      {props.card ? <CardPanel {...props} card={props.card} key={props.card.id} /> : props.empty ? <Start {...props} /> : <Activity {...props} />}
    </aside>
  );
}
