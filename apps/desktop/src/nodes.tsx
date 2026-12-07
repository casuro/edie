import { ArrowsOutSimpleIcon, ChatCircleIcon, PlayIcon, QuestionIcon, StarIcon, TrashIcon, XIcon, NotePencilIcon, LinkSimpleIcon } from "@phosphor-icons/react";
import { Handle, NodeResizer, Position, useViewportStore, type NodeProps } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";
import { isImage, isVideo, mediaUrl, type Card, type Status } from "./types";

export type Ctx = {
  comments: (id: string) => { all: number; open: number };
  fresh: (c: Card) => boolean;
  mark: (id: string, s: Exclude<Status, null>) => void;
  open: (id: string) => void;
  enlarge: (id: string) => void;
  /** Takes a card off the board (what the person added themselves; Claude's cards are rejected instead). */
  remove: (id: string) => void;
  inspecting: string | null;
  rename: (id: string, title: string) => void;
  resize: (id: string, r: { x: number; y: number; w: number; h: number }) => void;
  busy: boolean;
};
export type CardData = { card: Card; takes?: Card[]; ctx: Ctx };

/** A still, or a clip that rests on its middle frame and plays while the pointer is over it. */
function Media({ src, play }: { src: string; play: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const rest = () => { const v = ref.current; if (v && v.duration) v.currentTime = v.duration / 2; };
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (play) { v.currentTime = 0; v.play().catch(() => {}); }
    else { v.pause(); rest(); }
  }, [play]);
  if (isVideo(src)) return <video ref={ref} className="m" src={mediaUrl(src)} muted loop playsInline preload="auto" onLoadedMetadata={() => { if (!play) rest(); }} />;
  if (isImage(src)) return <img className="m" src={mediaUrl(src)} draggable={false} />;
  if (/^https?:/.test(src)) return <div className="m m-link"><LinkSimpleIcon size={16} /><span>{new URL(src).hostname.replace(/^www\./, "")}</span></div>;
  return null;
}

function Badges({ card, ctx }: { card: Card; ctx: Ctx }) {
  const n = ctx.comments(card.id);
  return (
    <div className="badges">
      {ctx.fresh(card) && <i className="fresh" title="New this round" />}
      {card.status === "starred" && <span className="b"><StarIcon size={11} weight="fill" /></span>}
      {n.all > 0 && <span className={n.open ? "b open" : "b"}><ChatCircleIcon size={11} weight="fill" />{n.all}</span>}
    </div>
  );
}

/** Star, reject and comment, inside the picture so they stay while the pointer moves to them. */
function Actions({ card, ctx }: { card: Card; ctx: Ctx }) {
  if (ctx.busy) return null;
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  // The same size on screen at any zoom, never smaller than in the card.
  const zoom = useViewportStore((st) => st.transform[2]);
  const k = Math.min(1.6, Math.max(1, 1 / zoom));
  return (
    <div className="actions-bar nodrag" style={{ transform: `scale(${k})` }} onMouseDown={stop} onDoubleClick={stop}>
      {card.media && (isVideo(card.media) || isImage(card.media)) && (
        <>
          <button title="Enlarge" onClick={(e) => { stop(e); ctx.enlarge(card.id); }}><ArrowsOutSimpleIcon size={14} /></button>
          <span className="bar-sep" />
        </>
      )}
      <button title="Star  S" className={card.status === "starred" ? "on" : ""} onClick={(e) => { stop(e); ctx.mark(card.id, "starred"); }}><StarIcon size={14} weight={card.status === "starred" ? "fill" : "regular"} /></button>
      {/* Your own card has nothing to reject: the same place deletes it. Claude's is rejected, so Claude learns from it. */}
      {card.by === "you"
        ? <button title="Delete  ⌫" onClick={(e) => { stop(e); ctx.remove(card.id); }}><TrashIcon size={14} /></button>
        : <button title="Reject  R" className={card.status === "rejected" ? "on" : ""} onClick={(e) => { stop(e); ctx.mark(card.id, "rejected"); }}><XIcon size={14} /></button>}
      <button title="Comment" onClick={(e) => { stop(e); ctx.open(card.id); }}><ChatCircleIcon size={14} /></button>
    </div>
  );
}

const ASPECT = { "16:9": "16 / 9", "9:16": "9 / 16", "1:1": "1 / 1" } as const;
/** A card's width on the canvas: a tall frame is narrower, so it is not a giant on the board. */
export const shotWidth = (c: Card, base = 300) => (c.aspect === "9:16" ? 170 : c.aspect === "1:1" ? 220 : base);

function Frame({ card, ctx, play }: { card: Card; ctx: Ctx; play: boolean }) {
  return (
    <div className="frame" style={card.aspect ? { aspectRatio: ASPECT[card.aspect] } : undefined}>
      {card.media ? <Media src={card.media} play={play} /> : <div className="m m-empty"><span>{card.title}</span></div>}
      {card.time && <span className="tc">{card.time}</span>}
      {isVideo(card.media ?? "") && !play && <span className="play"><PlayIcon size={10} weight="fill" /></span>}
      <Badges card={card} ctx={ctx} />
      {play && <Actions card={card} ctx={ctx} />}
    </div>
  );
}

const useHover = () => {
  const [hover, setHover] = useState(false);
  // mouseover as well as enter: an enter can be missed when the card re-renders under a still pointer.
  return { hover, bind: { onMouseEnter: () => setHover(true), onMouseOver: () => setHover(true), onMouseLeave: () => setHover(false) } };
};

/** A clip, a still, an idea or a reference: the picture first, one line under it. */
export function ShotNode({ data, selected }: NodeProps & { data: CardData }) {
  const { card: c, ctx } = data;
  const { hover, bind } = useHover();
  return (
    <div className={`shot ${c.status ? `s-${c.status}` : ""} ${selected ? "sel" : ""} ${c.kind === "reference" ? "ref" : ""}`} style={c.aspect ? { width: shotWidth(c) } : undefined} {...bind}>
      <Handle type="target" position={Position.Left} />
      <Frame card={c} ctx={ctx} play={hover} />
      <div className="cap">
        {c.kind === "reference" && <span className="tag">Ref</span>}
        <span className="t">{c.title}</span>
      </div>
      {c.body && c.kind !== "reference" && <div className="sub">{c.body}</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

/** Takes of one idea, stacked: flip with the tabs, star the one you want. */
export function SetNode({ data, selected }: NodeProps & { data: CardData }) {
  const { card: set, takes = [], ctx } = data;
  const starred = takes.findIndex((t) => t.status === "starred");
  const fromInspect = takes.findIndex((t) => t.id === ctx.inspecting);
  const [i, setI] = useState(starred >= 0 ? starred : 0);
  const cur = fromInspect >= 0 ? fromInspect : Math.min(i, takes.length - 1);
  const take = takes[cur];
  const { hover, bind } = useHover();
  if (!take) return null;
  return (
    <div className={`shot set ${selected ? "sel" : ""} ${take.status ? `s-${take.status}` : ""}`} style={take.aspect ? { width: shotWidth(take, 320) } : undefined} {...bind}>
      <Handle type="target" position={Position.Left} />
      <div className="stack-edge" />
      <Frame card={take} ctx={ctx} play={hover} />
      <div className="cap">
        <span className="t">{set.title}</span>
        <span className="tabs nodrag">
          {takes.map((t, k) => (
            <button key={t.id} title={t.title} className={`${k === cur ? "cur" : ""} ${t.status ? `s-${t.status}` : ""}`}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); setI(k); if (ctx.inspecting) ctx.open(t.id); }}>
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
    <div className={`pill-node ${q ? "q" : "note"} ${selected ? "sel" : ""}`}>
      <Handle type="target" position={Position.Left} />
      <span className="mark">{q ? <QuestionIcon size={13} weight="bold" /> : <NotePencilIcon size={13} weight="bold" />}</span>
      <span className="txt">{c.title || c.body || (q ? "Question" : "Empty note")}</span>
      <Badges card={c} ctx={ctx} />
      {c.by === "you" && <button type="button" className="pill-del nodrag" title="Delete  ⌫" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); ctx.remove(c.id); }}><XIcon size={11} weight="bold" /></button>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

/** A group: a part of the video, or anything you gather. Drag it and what is inside comes along. */
export function GroupNode({ id, data, selected }: NodeProps & { data: CardData }) {
  const { card: c, ctx } = data;
  const [editing, setEditing] = useState(c.title === "");
  const [name, setName] = useState(c.title ?? "");
  useEffect(() => setName(c.title ?? ""), [c.title]);
  const done = () => { setEditing(false); ctx.rename(id, name.trim() || "Group"); };
  const zoom = useViewportStore((st) => st.transform[2]);
  const k = Math.min(1.4, Math.max(1, 1 / zoom));
  return (
    <div className={`board-group ${selected ? "sel" : ""}`}>
      <NodeResizer isVisible={selected && !ctx.busy} minWidth={240} minHeight={160} lineClassName="rz-line" handleClassName="rz-handle"
        onResizeEnd={(_e, p) => ctx.resize(id, { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.width), h: Math.round(p.height) })} />
      <div className="group-label" style={{ transform: `scale(${k})` }} onDoubleClick={(e) => { e.stopPropagation(); if (!ctx.busy) setEditing(true); }}>
        {editing ? (
          <input className="nodrag" autoFocus value={name} placeholder="Name this group" onChange={(e) => setName(e.target.value)} onBlur={done}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") done(); if (e.key === "Escape") { setName(c.title ?? ""); setEditing(false); } }} />
        ) : (
          <>
            <span className="g-t">{c.title || "Group"}</span>
            {c.time && <span className="g-time">{c.time}</span>}
          </>
        )}
      </div>
    </div>
  );
}

export const nodeTypes = { shot: ShotNode, set: SetNode, quote: QuoteNode, pill: PillNode, group: GroupNode };

export function nodeType(c: Card): keyof typeof nodeTypes {
  switch (c.kind) {
    case "set": return "set";
    case "quote": return "quote";
    case "question": case "note": return "pill";
    case "section": return "group";
    default: return "shot";
  }
}

/** The size a card takes on the canvas, for groups and layout. */
export function cardSize(c: Card): { w: number; h: number } {
  switch (c.kind) {
    case "section": return { w: c.w ?? 1200, h: c.h ?? 500 };
    case "set": return { w: 320, h: 246 };
    case "quote": return { w: 230, h: 80 };
    case "question": case "note": return { w: 260, h: 36 };
    default: return c.aspect === "9:16" ? { w: 170, h: 356 } : c.aspect === "1:1" ? { w: 220, h: 276 } : { w: 300, h: 226 };
  }
}
