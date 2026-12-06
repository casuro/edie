import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import { useRef } from "react";
import { isImage, isVideo, mediaUrl, type Card } from "./types";

export type CardData = { card: Card; comments: number; open: number; fresh: boolean; onResize?: (id: string, w: number, h: number) => void };

const KIND_LABEL: Record<Card["kind"], string> = {
  idea: "Idea", clip: "Clip", reference: "Reference", quote: "Quote", question: "Question", note: "Note", section: "Section",
};

function Media({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  if (isVideo(src))
    return (
      <video
        ref={ref}
        className="media"
        src={`${mediaUrl(src)}#t=0.1`}
        muted
        loop
        playsInline
        preload="metadata"
        onMouseEnter={() => ref.current?.play().catch(() => {})}
        onMouseLeave={() => { const v = ref.current; if (v) { v.pause(); v.currentTime = 0.1; } }}
      />
    );
  if (isImage(src)) return <img className="media" src={mediaUrl(src)} draggable={false} />;
  if (/^https?:/.test(src)) return <div className="link">{new URL(src).hostname.replace(/^www\./, "")}</div>;
  return null;
}

export function CardNode({ data, selected }: NodeProps & { data: CardData }) {
  const c = data.card;
  const cls = ["card", `k-${c.kind}`, c.by === "you" ? "mine" : "", c.status ? `s-${c.status}` : "", selected ? "sel" : ""].join(" ");
  return (
    <div className={cls}>
      <Handle type="target" position={Position.Left} />
      <div className="eyebrow">
        <span>{KIND_LABEL[c.kind]}{c.time ? ` · ${c.time}` : ""}</span>
        <span className="marks">
          {data.fresh && <i className="fresh" title="New or changed this round" />}
          {c.status === "starred" && <b className="star">★</b>}
          {data.comments > 0 && <span className={data.open ? "count open" : "count"}>{data.comments}</span>}
        </span>
      </div>
      {c.media && <Media src={c.media} />}
      {c.kind === "quote" ? (
        <p className="quote">&ldquo;{c.body}&rdquo;</p>
      ) : (
        <>
          {c.title && <h3>{c.title}</h3>}
          {c.body && <p>{c.body}</p>}
        </>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

export function SectionNode({ id, data, selected }: NodeProps & { data: CardData }) {
  const c = data.card;
  return (
    <div className={`section ${selected ? "sel" : ""}`} style={{ width: c.w ?? 900, height: c.h ?? 500 }}>
      <NodeResizer isVisible={selected} minWidth={300} minHeight={200} lineClassName="rz-line" handleClassName="rz-handle"
        onResizeEnd={(_e, p) => data.onResize?.(id, Math.round(p.width), Math.round(p.height))} />
      <div className="section-label">
        <span>{c.title || "Section"}</span>
        {data.comments > 0 && <span className={data.open ? "count open" : "count"}>{data.comments}</span>}
      </div>
    </div>
  );
}

export const nodeTypes = { card: CardNode, section: SectionNode };
