// Under a preview, the Create side: ask for a vertical short of this cut. Claude first lays the
// short out on the canvas as 9:16 frames; it renders only when the person says so.

import { cn } from "@/lib/utils";
import { useState } from "react";

const PLATFORMS = [
  { id: "tiktok", label: "TikTok" },
  { id: "instagram", label: "Instagram Reels" },
  { id: "youtube", label: "YouTube Shorts" },
] as const;
type Platform = (typeof PLATFORMS)[number]["id"];

export function Create({ source, busy, send }: { source: string; busy: boolean; send: (message: string) => void }) {
  const [picked, setPicked] = useState<Set<Platform>>(new Set(["tiktok", "instagram", "youtube"]));
  const all = picked.size === PLATFORMS.length;
  const toggle = (p: Platform) => {
    const next = new Set(picked);
    if (next.has(p)) next.delete(p); else next.add(p);
    setPicked(next);
  };
  const names = PLATFORMS.filter((p) => picked.has(p.id)).map((p) => p.label);

  const create = () =>
    send(
      `Plan a vertical short (9:16, 1080×1920) of ${source} for ${names.join(", ")}. ` +
        `Do not render it yet: lay it out on the canvas as a new group named "Vertical short", one 9:16 frame per beat ` +
        `(a still, or a 3 to 5 second clip, with aspect "9:16"), showing how it will look on a phone. ` +
        `Pick a length that suits ${names.length > 1 ? "all of them" : "it"}. I will review it there and tell you when to render.`,
    );

  return (
    <div className="flex items-center gap-3 p-3 text-[13px] text-casuro-dark">
      <span className="flex items-center gap-2.5 pr-1">
        <span className="block h-[22px] w-[13px] rounded-[3px] border-[1.5px] border-casuro-dark" />
        <span className="font-medium">Vertical short</span>
      </span>
      <span className="h-5 w-px bg-casuro-dark/10" />
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => setPicked(all ? new Set() : new Set(PLATFORMS.map((p) => p.id)))}
          className={cn("h-7 cursor-pointer rounded-md border px-2.5 transition-colors", all ? "border-casuro-dark bg-casuro-dark text-casuro-dark-foreground" : "border-casuro-dark/12 text-casuro-dark/70 hover:text-casuro-dark")}>
          All
        </button>
        {PLATFORMS.map((p) => (
          <button key={p.id} type="button" onClick={() => toggle(p.id)}
            className={cn("h-7 cursor-pointer rounded-md border px-2.5 transition-colors",
              picked.has(p.id) && !all ? "border-casuro-dark bg-casuro-dark text-casuro-dark-foreground" : picked.has(p.id) ? "border-casuro-dark/40 text-casuro-dark" : "border-casuro-dark/12 text-casuro-dark/50 hover:text-casuro-dark")}>
            {p.label}
          </button>
        ))}
      </div>
      <button type="button" onClick={create} disabled={picked.size === 0}
        className="ml-auto h-8 shrink-0 cursor-pointer rounded-lg bg-casuro-dark px-4 font-medium text-casuro-dark-foreground disabled:cursor-default disabled:opacity-35">
        {busy ? "Queue" : "Create"}
      </button>
    </div>
  );
}
