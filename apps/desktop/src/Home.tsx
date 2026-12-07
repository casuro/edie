// What Edie opens to, after Casuro's Apps home (apps/web/src/app/apps/page.tsx): one block in the
// middle of the window, what to make in Kokonut UI's AI Input Search, and the three boards last
// opened as covers. Every board is in the side bar beside it.

import { ArrowRightIcon, DotsThreeIcon, FolderOpenIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import AIModelSelector, { type ModelSelection } from "@/components/kokonutui/ai-model-selector";
import AIPrompt from "@/components/kokonutui/ai-prompt";
import type { ModelOption } from "@/components/kokonutui/ai-model-selector";
import { cn } from "@/lib/utils";
import { homeUrl, isImage, type Board, type Meta, type Recent } from "./types";

export type Opened = { dir: string; board: Board; meta: Meta } | null;

const PAGE_TITLE = "font-display text-balance text-center text-[30px] leading-[1.15] font-medium tracking-[-0.01em] text-casuro-dark";
const SECTION_LABEL = "font-mono text-[11px] leading-4 text-casuro-dark/75";
const RECENT = 3;

const when = (iso: string) => {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days < 1) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days < 7) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
};
/** A board's state in one plain word, as an app's is on the Apps home. */
const STATE = { draft: "Draft", published: "Published" } as const;
function State({ r }: { r: Recent }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-1.5 rounded-full", r.status === "published" ? "bg-emerald-500" : "bg-casuro-dark/25")} />
      {STATE[r.status]}
    </span>
  );
}

/** A board's picture: its latest preview or first clip; else a picture from its inspiration; else its name, set as type. */
function Cover({ r, className }: { r: Recent; className?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className={cn("relative isolate aspect-[1200/630] overflow-hidden rounded-xl border-[0.5px] border-casuro-dark/20 bg-casuro-muted", className)}>
      {r.thumb ? (
        isImage(r.thumb)
          ? <img src={homeUrl(r.thumb)} alt="" className="size-full object-cover" />
          : <video src={`${homeUrl(r.thumb)}#t=1.5`} muted preload="metadata" className="size-full object-cover" />
      ) : r.cover && !broken ? (
        <img src={r.cover} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-full object-cover" />
      ) : (
        <div aria-hidden className="flex size-full flex-col justify-end gap-1 bg-[radial-gradient(color-mix(in_srgb,var(--color-casuro-dark)_7%,transparent)_1px,transparent_1px)] bg-[size:14px_14px] p-[8%]">
          <span className="line-clamp-2 text-[1.15em] leading-[1.15] font-semibold tracking-[-0.01em] text-casuro-dark/80">{r.title}</span>
          {r.line && <span className="line-clamp-1 text-[0.72em] leading-snug text-casuro-dark/45">{r.line}</span>}
        </div>
      )}
    </div>
  );
}

/** One board as its cover; pointed at, its name and counts show on frosted glass. */
function BoardCard({ r, open }: { r: Recent; open: () => void }) {
  return (
    <button type="button" onClick={open} aria-label={r.title} className="group relative block w-full cursor-pointer bg-transparent p-0 text-left outline-hidden">
      <Cover r={r} />
      <div className="absolute inset-0 flex items-end gap-2 rounded-xl bg-background/55 p-2.5 opacity-0 backdrop-blur-md backdrop-saturate-150 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
        <div className="min-w-0 flex-1">
          <span className="block font-mono text-[11px] leading-4 text-casuro-dark/75"><State r={r} /></span>
          <div className="truncate text-[16px] leading-5 font-medium tracking-[-0.01em] text-casuro-dark">{r.title}</div>
          <div className="truncate font-mono text-[11px] leading-4 text-casuro-dark/60">Opened {when(r.at)}</div>
        </div>
        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-casuro-dark text-casuro-dark-foreground">
          <ArrowRightIcon size={13} weight="bold" />
        </span>
      </div>
    </button>
  );
}

export function Home({ recent: all, onOpen, onStart, models, choice, onChoice }: {
  recent: Recent[] | null; models: ModelOption[];
  choice: ModelSelection; onChoice: (c: ModelSelection) => void;
  onOpen: (r: Opened) => void;
  /** A new board made from the box: Claude names it, researches and writes its script straight away. */
  onStart: (r: Opened) => void;
}) {

  const recent = all?.filter((r) => r.kind !== "style") ?? null;
  const make = async (prompt: string, files: File[]) => {
    const sources = files.map((f) => window.api.pathOf(f)).filter(Boolean);
    // A neutral name until Claude names it in its first seconds (it reads the brief).
    const r = await window.api.newBoard("Untitled board", prompt.trim(), sources);
    onStart(r);
  };

  return (
    <div className="flex flex-1 overflow-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 pt-6 pb-18">
        <h1 className={cn("mb-6", PAGE_TITLE)}>What should we make?</h1>
        <div className="mx-auto flex w-full max-w-2xl flex-col">
          {/* The same box as the chat: the model it runs on, footage by + or dropped on it, and
              Enter's arrow to start. */}
          <AIPrompt
            className="mb-8 max-w-none py-0"
            commands={[]}
            stoppable={false}
            headerText=""
            models={[]}
            modelSelector={<AIModelSelector models={models} value={choice} onChange={onChoice} />}
            placeholder="A 60-second launch video from my talk… (drop your footage here)"
            sendIcon={<ArrowRightIcon size={15} weight="bold" />}
            onSubmit={async (text, _model, { files }) => {
              if (!text.trim() && !files.length) return false;
              await make(text, files);
            }}
          />

          {recent && recent.length > 0 && (
            <>
              <h2 className={cn("mb-3 pl-1", SECTION_LABEL)}>Recent boards</h2>
              <div className="grid grid-cols-3 gap-3">
                {recent.slice(0, RECENT).map((r) => <BoardCard key={r.dir} r={r} open={() => window.api.openDir(r.dir).then(onOpen)} />)}
              </div>
            </>
          )}

        </div>
      </div>
    </div>
  );
}

/** Before a board is deleted: what goes, where it goes, and that the footage it was cut from stays. */
function DeleteDialog({ r, onCancel, onDeleted }: { r: Recent; onCancel: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const confirm = async () => {
    setBusy(true);
    const res = await window.api.trashBoard(r.dir);
    setBusy(false);
    if (res.ok) onDeleted(); else setProblem(res.reason ?? "The board could not be deleted.");
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onCancel(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-casuro-dark/20" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}>
      <div role="alertdialog" aria-labelledby="del-title" className="w-[400px] rounded-xl border border-casuro-dark/10 bg-background p-5">
        <h2 id="del-title" className="text-[15px] font-semibold text-casuro-dark">Delete “{r.title}”?</h2>
        <p className="mt-2 text-[13px] leading-5 text-casuro-dark/70">
          This deletes the board: its canvas, the clips Claude made, and its previews. The folder moves to the Trash, so you can still put it back from there until you empty it.
        </p>
        <p className="mt-2 truncate font-mono text-[11.5px] text-casuro-dark/45" title={r.full}>{r.full}</p>
        <p className="mt-2 text-[12.5px] text-casuro-dark/55">Your source footage outside this folder is not touched.</p>
        {problem && <p className="mt-2 text-[12.5px] text-red-700">{problem}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} autoFocus className="h-8 cursor-pointer rounded-lg border border-casuro-dark/12 px-3 text-[13px] text-casuro-dark hover:bg-casuro-muted">Cancel</button>
          <button type="button" onClick={confirm} disabled={busy} className="h-8 cursor-pointer rounded-lg bg-red-600 px-3 text-[13px] font-medium text-white hover:bg-red-700 disabled:opacity-60">
            {busy ? "Deleting…" : "Delete board"}
          </button>
        </div>
      </div>
    </div>
  );
}

const MENU_ITEM = "h-7 cursor-pointer gap-2 rounded-md px-2 text-[13px] text-casuro-dark";

/** Every board, in the side bar beside the home: a small cover and its name (the Apps side panel). */
export function BoardsSidebar({ recent, onOpen, forget, width }: { recent: Recent[] | null; onOpen: (r: Opened) => void; forget: (dir: string) => void; width: number }) {
  const [deleting, setDeleting] = useState<Recent | null>(null);
  return (
    <aside className="flex h-full shrink-0 flex-col" style={{ width }}>
      {/* Level with the board's top bar: the same 40px, from the same top edge (the panel's 1px border included). */}
      <div className="flex h-[41px] shrink-0 items-center gap-2 px-4 [-webkit-app-region:drag] [&_button]:[-webkit-app-region:no-drag]">
        <span className="mr-auto text-[13px] font-medium text-casuro-dark">Boards</span>
        <button type="button" onClick={() => window.api.open().then(onOpen)} title="Open a board folder"
          className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12.5px] text-casuro-dark/60 hover:bg-casuro-muted hover:text-casuro-dark">
          <FolderOpenIcon size={14} />Open…
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pt-1 pb-3">
        {recent && recent.length === 0 && <p className="px-2 py-1.5 text-[12px] text-casuro-dark/45">No boards yet</p>}
        {recent?.map((r) => (
          <div key={r.dir} className="group relative">
            <button type="button" onClick={() => window.api.openDir(r.dir).then(onOpen)} title={r.full}
              className="flex h-12 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left hover:bg-casuro-muted">
              <Cover r={r} className="w-14 shrink-0 rounded-[3px] text-[8px]" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[13px] leading-[18px] text-casuro-dark">{r.title}</span>
                <span className="truncate text-[11px] leading-4 text-casuro-dark/55"><State r={r} /> · {when(r.at)}</span>
              </span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={`Options for ${r.title}`} title="Options"
                  className="absolute top-1/2 right-2 hidden size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-casuro-dark/55 outline-hidden hover:bg-background hover:text-casuro-dark group-hover:flex data-[state=open]:flex data-[state=open]:bg-background">
                  <DotsThreeIcon size={16} weight="bold" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={4} className="w-48 min-w-0 rounded-xl p-1">
                <DropdownMenuItem className={MENU_ITEM} onSelect={() => window.api.openDir(r.dir).then(onOpen)}><ArrowRightIcon size={14} />Open</DropdownMenuItem>
                <DropdownMenuItem className={MENU_ITEM} onSelect={() => window.api.revealDir(r.dir)}><FolderOpenIcon size={14} />Show in Finder</DropdownMenuItem>
                <DropdownMenuItem className={MENU_ITEM} onSelect={() => forget(r.dir)}><XIcon size={14} />Remove from list</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className={cn(MENU_ITEM, "text-red-600 focus:text-red-700")} onSelect={() => setDeleting(r)}><TrashIcon size={14} />Delete board…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ))}
      </div>
      {deleting && <DeleteDialog r={deleting} onCancel={() => setDeleting(null)} onDeleted={() => { forget(deleting.dir); setDeleting(null); }} />}
    </aside>
  );
}
