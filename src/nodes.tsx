import { Handle, Position, type NodeProps } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";
import { isImage, isVideo, mediaUrl, type Card, type Status } from "./types";

export type Ctx = {
  comments: (id: string) => { all: number; open: number };
  fresh: (c: Card) => boolean;
  mark: (id: string, s: Exclude<Status, null>) => void;
  open: (id: string) => void;
  selectedTake: string | null;
};
export type CardData = { card: Card; takes?: Card[]; ctx: Ctx };

/** A still or a clip that plays while the pointer is over it. */
function Media({ src, play }: { src: string; play: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  // At rest a clip shows its middle frame: the first is often still blank while a graphic enters.
  const rest = () => { const v = ref.current; if (v && v.duration) v.currentTime = v.duration / 2; };
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (play) { v.currentTime = 0; v.play().catch(() => {}); }
    else { v.pause(); rest(); }
  }, [play]);
  if (isVideo(src)) {
    return <video ref={ref} className="m" src={mediaUrl(src)} muted loop playsInline preload="auto" onLoadedMetadata={() => { if (!play) rest(); }} />;
  }
  if (isImage(src)) return <img className="m" src={mediaUrl(src)} draggable={false} />;
  if (/^https?:/.test(src)) return <div className="m m-link"><span>{new URL(src).hostname.replace(/^www\./, "")}</span></div>;
  return null;
}

function Badges({ card, ctx }: { card: Card; ctx: Ctx }) {
  const n = ctx.comments(card.id);
  return (
    <div className="badges">
      {ctx.fresh(card) && <i className="fresh" title="New this round" />}
      {card.status === "starred" && <span className="b-star">★</span>}
      {n.all > 0 && <span className={n.open ? "b-com open" : "b-com"}>{n.all}</span>}
    </div>
  );
}

function Actions({ card, ctx }: { card: Card; ctx: Ctx }) {
  return (
    <div className="hover-bar nodrag">
      <button title="Star (S)" className={card.status === "starred" ? "on" : ""} onClick={(e) => { e.stopPropagation(); ctx.mark(card.id, "starred"); }}>★</button>
      <button title="Reject (R)" className={card.status === "rejected" ? "on" : ""} onClick={(e) => { e.stopPropagation(); ctx.mark(card.id, "rejected"); }}>✕</button>
      <button title="Comment" onClick={(e) => { e.stopPropagation(); ctx.open(card.id); }}>Comment</button>
    </div>
  );
}

function Frame({ card, ctx, play }: { card: Card; ctx: Ctx; play: boolean }) {
  return (
    <div className="frame">
      {card.media ? <Media src={card.media} play={play} /> : <div className="m m-empty"><span>{card.title}</span></div>}
      {card.time && <span className="tc">{card.time}</span>}
      {isVideo(card.media ?? "") && <span className="play">▶</span>}
      <Badges card={card} ctx={ctx} />
    </div>
  );
}

/** A clip, a still, an idea or a reference: the picture first, one line under it. */
export function ShotNode({ data, selected }: NodeProps & { data: CardData }) {
  const { card: c, ctx } = data;
  const [hover, setHover] = useState(false);
  return (
    <div className={`shot ${c.status ? `s-${c.status}` : ""} ${selected ? "sel" : ""} ${c.kind === "reference" ? "ref" : ""}`} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <Handle type="target" position={Position.Left} />
      {hover && <Actions card={c} ctx={ctx} />}
      <Frame card={c} ctx={ctx} play={hover} />
      <div className="cap">
        {c.kind === "reference" && <span className="tag">Ref</span>}
        <span className="t">{c.title}</span>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

/** Takes of one idea, stacked: flip with the tabs, star the one you want. */
export function SetNode({ data, selected }: NodeProps & { data: CardData }) {
  const { card: set, takes = [], ctx } = data;
  const starred = takes.findIndex((t) => t.status === "starred");
  const fromSel = takes.findIndex((t) => t.id === ctx.selectedTake);
  const [i, setI] = useState(starred >= 0 ? starred : 0);
  const cur = fromSel >= 0 ? fromSel : Math.min(i, takes.length - 1);
  const take = takes[cur];
  const [hover, setHover] = useState(false);
  if (!take) return null;
  return (
    <div className={`shot set ${selected ? "sel" : ""} ${take.status ? `s-${take.status}` : ""}`} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <Handle type="target" position={Position.Left} />
      <div className="stack-edge" /><div className="stack-edge two" />
      {hover && <Actions card={take} ctx={ctx} />}
      <Frame card={take} ctx={ctx} play={hover} />
      <div className="cap">
        <span className="t">{set.title}</span>
        <span className="tabs nodrag">
          {takes.map((t, k) => (
            <button key={t.id} title={t.title} className={`${k === cur ? "cur" : ""} ${t.status ? `s-${t.status}` : ""}`}
              onClick={(e) => { e.stopPropagation(); setI(k); ctx.open(t.id); }}>
              {String.fromCharCode(65 + k)}
            </button>
          ))}
        </span>
      </div>
      <div className="take-name">{take.title}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

/** A line from the transcript: small, quiet, beside what it informs. */
export function QuoteNode({ data, selected }: NodeProps & { data: CardData }) {
  const { card: c, ctx } = data;
  return (
    <div className={`quote ${selected ? "sel" : ""}`}>
      <Handle type="target" position={Position.Left} />
      <p>{c.body}</p>
      {c.time && <span className="qt">{c.time}</span>}
      <Badges card={c} ctx={ctx} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

/** Something Claude needs you to decide, or your own note. */
export function PillNode({ data, selected }: NodeProps & { data: CardData }) {
  const { card: c, ctx } = data;
  const q = c.kind === "question";
  return (
    <div className={`pill-node ${q ? "q" : "note"} ${c.by === "you" ? "mine" : ""} ${selected ? "sel" : ""}`}>
      <Handle type="target" position={Position.Left} />
      <span className="mark">{q ? "?" : "✎"}</span>
      <span className="txt">{c.title || c.body || (q ? "Question" : "Empty note")}</span>
      <Badges card={c} ctx={ctx} />
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

/** A part of the video: a label and a hairline, not a box. */
export function LaneNode({ data }: NodeProps & { data: CardData }) {
  const c = data.card;
  return (
    <div className="lane" style={{ width: c.w ?? 1200 }}>
      <span className="lane-t">{c.title}</span>
      {c.time && <span className="lane-time">{c.time}</span>}
      <span className="lane-rule" />
    </div>
  );
}

export const nodeTypes = { shot: ShotNode, set: SetNode, quote: QuoteNode, pill: PillNode, lane: LaneNode };

export function nodeType(c: Card): keyof typeof nodeTypes {
  switch (c.kind) {
    case "set": return "set";
    case "quote": return "quote";
    case "question": case "note": return "pill";
    case "section": return "lane";
    default: return "shot";
  }
}
