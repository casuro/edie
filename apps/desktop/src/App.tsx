import {
  GearSixIcon, PaletteIcon,
  ArrowsInIcon, CursorIcon, HandIcon, LinkSimpleIcon, MinusIcon, NotePencilIcon, PlusIcon, SelectionPlusIcon, SidebarSimpleIcon,
} from "@phosphor-icons/react";
import {
  Background, BackgroundVariant, EdgeChangeset, MarkerType, NodeChangeset, NodeToolbar, Position, ReactFlow, ReactFlowProvider, SelectionMode, useReactFlow,
  type Connection, type Edge as RFEdge, type Node as RFNode,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cardSize, nodeType, nodeTypes, type CardData, type Ctx } from "./nodes";
import { Inspector, Status, Viewer } from "./Panel";
import { Drafts } from "./Drafts";
import { ScriptView } from "./Script";
import { BoardsSidebar, Home } from "./Home";
import { SideSlide } from "./SideSlide";
import { AnimatePresence } from "motion/react";
import { SettingsDialog } from "./Settings";
import { StylesDialog, StyleView } from "./Styles";
import type { ToolCall } from "@/components/kokonutui/ai-tool-approval";
import { AGENT_DEFAULT_WIDTH, AgentPanel, DEFAULT_CHOICE, knownChoice, modelsFrom, onCodex } from "./AgentPanel";
import type { ModelSelection } from "@/components/kokonutui/ai-model-selector";
import { uid, type AgentModel, type Auth, type Board, type Card, type Meta, type Recent, type Round } from "./types";

type RF = RFNode<CardData>;
type Tool = "select" | "hand";

/** Takes live inside their set; everything pointing at a take points at the set on the canvas. */
function takeOwners(board: Board) {
  const owner = new Map<string, string>();
  for (const n of board.nodes) if (n.kind === "set") for (const t of n.takes ?? []) owner.set(t, n.id);
  return owner;
}

/** Cards whose centre lies inside a group. */
function membersOf(board: Board, g: Card) {
  const owner = takeOwners(board);
  const { w, h } = cardSize(g);
  return board.nodes.filter((n) => {
    if (n.id === g.id || n.kind === "section" || owner.has(n.id)) return false;
    const s = cardSize(n);
    const cx = n.x + s.w / 2, cy = n.y + s.h / 2;
    return cx > g.x && cx < g.x + w && cy > g.y && cy < g.y + h;
  });
}

/** The board's name in the top bar: click to rename it, Enter or a click away keeps it, Esc puts it back. */
function BoardName({ title, busy, onRename }: { title: string; busy: boolean; onRename: (t: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  useEffect(() => { if (!editing) setValue(title); }, [title, editing]);
  const done = () => { setEditing(false); const t = value.trim(); if (t && t !== title) onRename(t); };
  if (editing)
    return (
      <input className="board-name editing" autoFocus value={value} size={Math.max(8, value.length + 1)}
        onFocus={(e) => e.currentTarget.select()} onChange={(e) => setValue(e.target.value)} onBlur={done}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") done(); if (e.key === "Escape") { setValue(title); setEditing(false); } }} />
    );
  return (
    <button type="button" className="board-name" disabled={busy} title={busy ? title : "Rename"} onClick={() => setEditing(true)}>
      {title}
    </button>
  );
}

function BoardView() {
  const [dir, setDir] = useState<string | null>(null);
  const [board, setBoardState] = useState<Board | null>(null);
  const [meta, setMeta] = useState<Meta>({ round: 0, log: [] });
  const [auth, setAuth] = useState<Auth | null>(null);
  const [nodes, setNodes] = useState<RF[]>([]);
  const [edges, setEdges] = useState<RFEdge[]>([]);
  const [update, setUpdate] = useState<string | null>(null); // a newer Edie, downloaded and ready
  const [asks, setAsks] = useState<ToolCall[]>([]); // what the agent is waiting on the person to allow
  const [inspecting, setInspecting] = useState<string | null>(null); // the card or take open in the inspector
  const [viewing, setViewing] = useState<string | null>(null); // the clip shown large
  const [tool, setTool] = useState<Tool>("select");
  const [space, setSpace] = useState(false); // holding space pans, as in Figma
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const [agentOpen, setAgentOpen] = useState(() => localStorage.getItem("agent") !== "closed");
  // Design: the free board. Drafts: the full renders, watched and commented on at a moment.
  const [tab, setTab] = useState<"script" | "design" | "drafts">(() => { const t = localStorage.getItem("tab"); return t === "drafts" || t === "script" ? t : "design"; });
  useEffect(() => localStorage.setItem("tab", tab), [tab]);
  const [agentWidth, setAgentWidth] = useState(() => Number(localStorage.getItem("agentWidth")) || AGENT_DEFAULT_WIDTH);
  useEffect(() => localStorage.setItem("agentWidth", String(agentWidth)), [agentWidth]);
  const [choice, setChoice] = useState<ModelSelection>(() => { try { return knownChoice(JSON.parse(localStorage.getItem("model") ?? "null")); } catch { return DEFAULT_CHOICE; } });
  useEffect(() => localStorage.setItem("model", JSON.stringify(choice)), [choice]);
  useEffect(() => localStorage.setItem("agent", agentOpen ? "open" : "closed"), [agentOpen]);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const saveTimer = useRef<number | undefined>(undefined);
  const drag = useRef<{ start: Map<string, { x: number; y: number }>; groups: Map<string, string[]> } | null>(null);
  const rf = useReactFlow();
  const nodesRef = useRef<RF[]>([]);
  nodesRef.current = nodes;
  const panning = tool === "hand" || space;

  const fit = useCallback(() => setTimeout(() => rf.fitView({ padding: { top: "32px", right: "28px", bottom: "40px", left: "64px" }, maxZoom: 1, duration: 300 }), 60), [rf]);
  const load = useCallback((r: { dir: string; board: Board; meta: Meta } | null) => {
    if (!r) return;
    setDir(r.dir); setBoardState(r.board); setMeta(r.meta); setInspecting(null);
    if (r.board.nodes.length === 0) setTab("script");
    if (r.board.kind === "style") setAgentOpen(true); // a style is made in the chat
    window.api.pending().then(setPending);
    fit();
  }, [fit]);

  useEffect(() => {
    const stop = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => { window.removeEventListener("dragover", stop); window.removeEventListener("drop", stop); };
  }, []);
  // The boards list beside the home, shown or hidden from the top right; remembered.
  const [boardsOpen, setBoardsOpen] = useState(() => localStorage.getItem("boards") !== "closed");
  useEffect(() => localStorage.setItem("boards", boardsOpen ? "open" : "closed"), [boardsOpen]);
  // Theme: System (follows macOS), Light or Dark; remembered. Casuro's tokens switch on .dark.
  const [theme, setTheme] = useState<"system" | "light" | "dark">(() => (localStorage.getItem("theme") as "light" | "dark" | null) ?? "system");
  const [dark, setDark] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Codex is offered when its command is installed and signed in with a ChatGPT plan.
  const [codexAuth, setCodexAuth] = useState<Auth | null>(null);
  // The model menu is what the agents themselves list for this plan; a built-in list stands in until they answer.
  const [listed, setListed] = useState<{ claude: AgentModel[]; codex: AgentModel[] } | null>(null);
  const models = useMemo(() => modelsFrom(listed, Boolean(codexAuth?.ok)), [listed, codexAuth]);
  useEffect(() => {
    localStorage.setItem("theme", theme);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const d = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", d);
      setDark(d);
    };
    window.api.theme(theme).then(apply);
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    if (!listed || !codexAuth) return;
    const m = models.find((x) => x.id === choice.model);
    if (!m) setChoice(models.find((x) => x.id === DEFAULT_CHOICE.model) ? DEFAULT_CHOICE : { model: models[0].id, effort: models[0].defaultEffort ?? "high" });
    else if (m.efforts.length && !m.efforts.some((e) => e.id === choice.effort)) setChoice({ model: m.id, effort: m.defaultEffort ?? m.efforts[0].id });
  }, [listed, codexAuth, models]); // eslint-disable-line react-hooks/exhaustive-deps -- runs when the lists arrive, not on every pick
  const restored = useRef(false);
  const [recent, setRecent] = useState<Recent[] | null>(null);
  useEffect(() => { window.api.recent().then(setRecent); }, [dir]); // the home lists it; a board picks its styles from it
  // Back to all boards. Not while Claude works on this one: its round reports to this window.
  const goHome = useCallback(async () => {
    if (!(await window.api.close())) return;
    setDir(null); setBoardState(null); setMeta({ round: 0, log: [] }); setInspecting(null); setViewing(null); setPending([]); setTab("design");
  }, []);

  useEffect(() => {
    window.api.auth().then(setAuth);
    window.api.codexAuth().then(setCodexAuth);
    window.api.models().then(setListed);
    window.api.update().then(setUpdate);
    // The board named at launch opens once; this effect runs again when the canvas remounts.
    if (!restored.current) { restored.current = true; window.api.restore().then(load); }
    const offs = [
      window.api.onBoard((b) => setBoardState(b)),
      window.api.onPending(setPending),
      window.api.onUpdate(setUpdate),
      window.api.onClaude((ev) => {
        setMeta((m) => {
          const log = [...m.log];
          let cur = log.find((r) => r.round === ev.round);
          if (!cur) { cur = { round: ev.round, at: new Date().toISOString(), message: "", changes: [], events: [] }; log.push(cur); }
          const next: Round = { ...cur };
          if (ev.kind === "text" || ev.kind === "tool" || ev.kind === "error" || ev.kind === "done-step") {
            const e = ev as unknown as Record<string, unknown>;
            next.events = [...cur.events, { kind: ev.kind, text: ev.text ?? "", tool: e.tool as string, id: e.id as string, parent: e.parent as string, at: (e.at as number) ?? Date.now(), agent: e.agent as string, task: e.task as string }];
          }
          if (ev.kind === "closed") { next.done = true; next.end = new Date().toISOString(); }
          return { ...m, round: Math.max(m.round, ev.round), log: log.map((r) => (r.round === ev.round ? next : r)) };
        });
        // The agent stopped to ask: the card goes above the message box, and the chat opens to show it.
        if (ev.kind === "ask") { const e = ev as unknown as ToolCall & { detail?: string }; setAsks((l) => [...l.filter((c) => c.id !== e.id), { id: e.id, tool: e.tool, title: e.title, input: e.detail ?? "", once: e.once }]); setAgentOpen(true); }
        if (ev.kind === "asked") { const id = (ev as unknown as { id: string }).id; setAsks((l) => l.filter((c) => c.id !== id)); }
        if (ev.kind === "closed") setAsks([]);
        if (ev.kind === "error") setError(ev.text ?? "");
        if (ev.kind === "closed") { setBusy(false); setToast(`Round ${ev.round} is on the board`); }
      }),
    ];
    return () => offs.forEach((f) => f());
  }, [load]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 3500); return () => clearTimeout(t); }, [toast]);

  /** Every change the person makes goes through here and is saved. */
  const setBoard = useCallback((fn: (b: Board) => Board) => {
    setBoardState((b) => {
      if (!b) return b;
      const next = fn(b);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => window.api.save(next), 250);
      return next;
    });
  }, []);
  const patch = useCallback((id: string, p: Partial<Card>) => setBoard((b) => ({ ...b, nodes: b.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) })), [setBoard]);

  const mark = useCallback((id: string, s: "starred" | "rejected") => {
    if (busy) return;
    setBoard((b) => {
      const owners = takeOwners(b);
      const owner = owners.get(id);
      return {
        ...b,
        nodes: b.nodes.map((n) => {
          if (n.id === id) return { ...n, status: n.status === s ? null : s };
          // One star per set: starring a take clears the star on its siblings.
          if (s === "starred" && owner && n.status === "starred" && owners.get(n.id) === owner) return { ...n, status: null };
          return n;
        }),
      };
    });
  }, [busy, setBoard]);

  const ctx: Ctx = useMemo(() => {
    const counts = new Map<string, { all: number; open: number }>();
    for (const c of board?.comments ?? []) {
      const k = counts.get(c.node) ?? { all: 0, open: 0 };
      k.all++; if (c.by === "you" && !c.resolved) k.open++;
      counts.set(c.node, k);
    }
    return {
      comments: (id) => counts.get(id) ?? { all: 0, open: 0 },
      fresh: (c) => c.by !== "you" && !!c.round && c.round === meta.round && meta.round > 1,
      mark,
      open: (id) => setInspecting(id),
      enlarge: (id) => { setInspecting(null); setViewing(id); },
      remove: (id) => { if (busy) return; setBoard((b) => ({ ...b, nodes: b.nodes.filter((n) => n.id !== id), edges: b.edges.filter((e) => e.from !== id && e.to !== id), comments: b.comments.filter((c) => c.node !== id) })); setInspecting(null); },
      inspecting,
      rename: (id, title) => patch(id, { title }),
      resize: (id, r) => patch(id, { x: r.x, y: r.y, w: r.w, h: r.h }),
      busy,
    };
  }, [board?.comments, meta.round, mark, inspecting, patch, busy]);

  // The board is the source of truth; the canvas is redrawn from it, keeping what is selected.
  useEffect(() => {
    if (!board) return;
    const owner = takeOwners(board);
    const byId = new Map(board.nodes.map((n) => [n.id, n]));
    setNodes((prev) => {
      const sel = new Set(prev.filter((n) => n.selected).map((n) => n.id));
      return board.nodes.filter((c) => !owner.has(c.id)).map((card): RF => {
        const group = card.kind === "section";
        const s = cardSize(card);
        return {
          id: card.id, type: nodeType(card), position: { x: card.x, y: card.y }, selected: sel.has(card.id),
          data: { card, ctx, takes: card.kind === "set" ? (card.takes ?? []).map((t) => byId.get(t)).filter((t): t is Card => !!t) : undefined },
          ...(group ? { zIndex: -1, width: s.w, height: s.h, style: { width: s.w, height: s.h }, dragHandle: ".group-label" } : {}),
        };
      });
    });
    setEdges((prev) => {
      const sel = new Set(prev.filter((e) => e.selected).map((e) => e.id));
      return board.edges.map((e) => ({
        id: e.id, selected: sel.has(e.id), source: owner.get(e.from) ?? e.from, target: owner.get(e.to) ?? e.to, label: e.label || undefined, className: `e-${e.kind ?? "flow"}`,
        markerEnd: e.kind === "ref" ? undefined : { type: MarkerType.ArrowClosed, width: 12, height: 12, color: dark ? "#3d4350" : "#b4bcc8" },
      })).filter((e) => e.source !== e.target);
    });
  }, [board, ctx]);

  const onNodesChange = useCallback((cs: NodeChangeset<RF>) => {
    const changes = cs.toArray();
    setNodes((ns) => new NodeChangeset(changes).applyTo(ns));
  }, []);
  const onEdgesChange = useCallback((cs: EdgeChangeset<RFEdge>) => {
    const list = cs.toArray();
    setEdges((es) => new EdgeChangeset(list).applyTo(es));
  }, []);

  // Dragging a group carries the cards inside it.
  const onDragStart = useCallback((_e: unknown, _n: RF, dragged: RF[]) => {
    if (!board) return;
    const ids = new Set(dragged.map((d) => d.id));
    const groups = new Map<string, string[]>();
    const start = new Map<string, { x: number; y: number }>();
    for (const d of dragged) {
      const g = board.nodes.find((n) => n.id === d.id);
      if (g?.kind !== "section") continue;
      start.set(g.id, { x: g.x, y: g.y });
      const ms = membersOf(board, g).filter((m) => !ids.has(m.id));
      groups.set(g.id, ms.map((m) => m.id));
      for (const m of ms) start.set(m.id, { x: m.x, y: m.y });
    }
    drag.current = groups.size ? { start, groups } : null;
  }, [board]);
  const onDrag = useCallback((_e: unknown, _n: RF, dragged: RF[]) => {
    const d = drag.current;
    if (!d) return;
    const move = new Map<string, { x: number; y: number }>();
    for (const g of dragged) {
      const members = d.groups.get(g.id);
      const s = d.start.get(g.id);
      if (!members || !s) continue;
      const dx = g.position.x - s.x, dy = g.position.y - s.y;
      for (const m of members) { const p = d.start.get(m)!; move.set(m, { x: p.x + dx, y: p.y + dy }); }
    }
    setNodes((ns) => ns.map((n) => (move.has(n.id) ? { ...n, position: move.get(n.id)! } : n)));
  }, []);
  const onDragStop = useCallback((_e: unknown, _n: RF, dragged: RF[]) => {
    const pos = new Map<string, { x: number; y: number }>(dragged.map((d) => [d.id, d.position]));
    for (const n of nodesRef.current) if (drag.current?.start.has(n.id) && !pos.has(n.id)) pos.set(n.id, n.position);
    drag.current = null;
    setBoard((b) => ({ ...b, nodes: b.nodes.map((n) => { const p = pos.get(n.id); return p ? { ...n, x: Math.round(p.x), y: Math.round(p.y) } : n; }) }));
  }, [setBoard]);

  const addCard = useCallback((card: Omit<Card, "id" | "x" | "y" | "by">, at?: { x: number; y: number }) => {
    const pos = at ?? rf.screenToFlowPosition({ x: window.innerWidth / 2 - 150, y: window.innerHeight / 2 - 40 });
    const id = uid("u");
    setBoard((b) => ({ ...b, nodes: [...b.nodes, { ...card, id, x: Math.round(pos.x), y: Math.round(pos.y), by: "you" }] }));
    if (card.kind !== "section") setInspecting(id);
    return id;
  }, [rf, setBoard]);

  /** Wrap what is selected in a new group, named at once. */
  const group = useCallback(() => {
    if (!board || busy) return;
    const ids = new Set(nodes.filter((n) => n.selected && n.type !== "group").map((n) => n.id));
    const picked = board.nodes.filter((n) => ids.has(n.id));
    if (!picked.length) return;
    const pad = 36, head = 56;
    const x0 = Math.min(...picked.map((n) => n.x)) - pad, y0 = Math.min(...picked.map((n) => n.y)) - head;
    const x1 = Math.max(...picked.map((n) => n.x + cardSize(n).w)) + pad, y1 = Math.max(...picked.map((n) => n.y + cardSize(n).h)) + pad;
    const id = uid("g");
    setBoard((b) => ({ ...b, nodes: [{ id, kind: "section", title: "", x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0), by: "you" }, ...b.nodes] }));
    setNodes((ns) => ns.map((n) => ({ ...n, selected: false })));
  }, [board, busy, nodes, setBoard]);
  const selectedCount = nodes.filter((n) => n.selected && n.type !== "group").length;

  // Paste an image or a link, or drop files, to add a reference.
  useEffect(() => {
    if (!dir) return;
    const onPaste = async (e: ClipboardEvent) => {
      if (busy || (e.target as HTMLElement)?.closest("input,textarea")) return;
      const file = [...(e.clipboardData?.files ?? [])][0];
      if (file) {
        const rel = await window.api.importData(file.name || "pasted.png", new Uint8Array(await file.arrayBuffer()));
        addCard({ kind: "reference", title: "Reference", media: rel });
        return;
      }
      const text = e.clipboardData?.getData("text")?.trim();
      if (text && /^https?:\/\/\S+$/.test(text)) addCard({ kind: "reference", title: new URL(text).hostname.replace(/^www\./, ""), media: text });
      else if (text) addCard({ kind: "note", body: text });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [dir, busy, addCard]);

  // V select, H hand, hold Space to pan, ⌘G group, S star, R reject, Esc close.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement)?.closest("input,textarea");
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.code === "Space") { e.preventDefault(); setSpace(true); return; }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g") { e.preventDefault(); group(); return; }
      if (e.metaKey || e.ctrlKey) return;
      if (e.key === "Escape") setInspecting(null);
      if (e.key === "v") setTool("select");
      if (e.key === "h") setTool("hand");
      if (!inspecting || busy) return;
      if (e.key === "s") mark(inspecting, "starred");
      if (e.key === "r") mark(inspecting, "rejected");
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setSpace(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [inspecting, busy, mark, group]);

  const onDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    if (busy || !dir) return;
    const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    let i = 0;
    for (const f of [...e.dataTransfer.files]) {
      const rel = await window.api.importFile(f);
      addCard({ kind: "reference", title: f.name.replace(/\.[^.]+$/, ""), media: rel }, { x: pos.x + i * 30, y: pos.y + i * 30 });
      i++;
    }
  }, [busy, dir, rf, addCard]);

  const ask = useCallback(async (message: string, next?: Board) => {
    setError("");
    window.clearTimeout(saveTimer.current);
    if (next) setBoardState(next);
    const b = next ?? board;
    if (b) await window.api.save(b);
    setBusy(true);
    setAgentOpen(true);
    // Effort goes only to a model that takes it, at a level it has.
    const picked = models.find((m) => m.id === choice.model);
    const r = await window.api.ask(message, choice.model, picked && !picked.efforts.some((e) => e.id === choice.effort) ? picked.defaultEffort : choice.effort);
    if (!r.ok) { setBusy(false); setError(r.reason ?? "Could not start the agent."); window.api.auth().then(setAuth); return; }
    // Show what was sent at once, before Claude's first word.
    setMeta((m) => {
      const entry: Round = { round: r.round!, at: r.at!, message: r.message ?? "", changes: r.changes ?? [], events: [] };
      const others = m.log.filter((x) => x.round !== r.round);
      const had = m.log.find((x) => x.round === r.round);
      return { ...m, round: Math.max(m.round, r.round!), log: [...others, had ? { ...had, message: entry.message, changes: entry.changes, at: entry.at } : entry].sort((a, b) => a.round - b.round) };
    });
  }, [board, choice]);

  // A message written while Claude works waits and goes when the round ends.
  const [queued, setQueued] = useState<string | null>(null);
  useEffect(() => {
    if (busy || queued === null) return;
    const m = queued;
    setQueued(null);
    ask(m);
  }, [busy, queued, ask]);

  // Pages the scouts open during the round under way, for the mood board that builds itself.
  const finds = useMemo(() => {
    const last = meta.log[meta.log.length - 1];
    if (!busy || !last) return [];
    const urls = last.events.filter((e) => e.parent && e.tool === "WebFetch" && e.text.startsWith("Opened ")).map((e) => e.text.slice(7).trim());
    return [...new Set(urls)];
  }, [busy, meta.log]);
  const inspected = board?.nodes.find((n) => n.id === inspecting) ?? null;
  const viewed = board?.nodes.find((n) => n.id === viewing) ?? null;
  // Clips in reading order (rows top to bottom, then left to right), takes in their set's order.
  const playlist = useMemo(() => {
    if (!board) return [];
    const byId = new Map(board.nodes.map((n) => [n.id, n]));
    const owner = takeOwners(board);
    // Group by group from the top, then left to right, then top to bottom within a column.
    const groups = board.nodes.filter((n) => n.kind === "section").sort((a, b) => a.y - b.y || a.x - b.x);
    const rank = new Map<string, number>();
    groups.forEach((g, gi) => membersOf(board, g).forEach((m) => { if (!rank.has(m.id)) rank.set(m.id, gi); }));
    const shown = board.nodes.filter((n) => n.kind !== "section" && !owner.has(n.id))
      .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.x - b.x || a.y - b.y);
    return shown.flatMap((n) => (n.kind === "set" ? (n.takes ?? []).map((t) => byId.get(t)!).filter(Boolean) : [n])).filter((n) => n.media && /\.(mp4|mov|webm|m4v|png|jpe?g|gif|webp)$/i.test(n.media)).map((n) => n.id);
  }, [board]);
  // A board with nothing on it yet: no script, no storyboard. It opens on the Script tab.
  const empty = !!board && board.nodes.length === 0 && !board.script;
  const isStyle = board?.kind === "style";
  const styles = useMemo(() => (recent ?? []).filter((r) => r.kind === "style"), [recent]);
  const [stylesOpen, setStylesOpen] = useState(false);
  // A style is a plain chat until its page exists; then the page shows beside the chat.
  const [styleAt, setStyleAt] = useState<number | null>(null);
  useEffect(() => {
    setStyleAt(null);
    if (!dir || !isStyle) return;
    window.api.recent().then((all) => setStyleAt(all.find((r) => r.dir === dir)?.html?.at ?? null));
    return window.api.onStyleSaved((t) => setStyleAt(t || null));
  }, [dir, isStyle]);
  const chatOnly = isStyle && !styleAt;
  const last = meta.log[meta.log.length - 1];

  const agentPanel = (centered: boolean) => (
    <AgentPanel meta={meta} board={board!} focus={(id) => { setTab("design"); const owner = board ? takeOwners(board).get(id) : undefined; const n = board?.nodes.find((c) => c.id === (owner ?? id)); if (n) rf.setCenter(n.x + 150, n.y + 100, { zoom: 0.9, duration: 400 }); setInspecting(id); }} busy={busy} pending={pending} auth={onCodex(choice.model) ? codexAuth : auth} models={models} choice={choice} onChoice={setChoice} ask={ask} queued={queued} queue={setQueued} asks={asks} width={agentWidth} onWidth={setAgentWidth} onClose={() => setAgentOpen(false)} centered={centered} />
  );

  return (
    <div className="app">

      <main className="panel">
      <header className="top lights">
        <div className="title">
          <button type="button" className="brand" onClick={goHome} disabled={busy} title={busy ? "A round is running on this board" : "All boards"}>
            <img src="logo.svg" alt="" width={18} height={18} />Edie
          </button>
          {board && <><span className="crumb">/</span><BoardName title={board.title} busy={busy} onRename={(title) => setBoard((b) => ({ ...b, title }))} /></>}
        </div>
        {dir && !isStyle && (
          <div className="tabs-top">
            <button className={tab === "script" ? "on" : ""} onClick={() => setTab("script")}>Script</button>
            <button className={tab === "design" ? "on" : ""} onClick={() => setTab("design")}>Board</button>
            <button className={tab === "drafts" ? "on" : ""} onClick={() => setTab("drafts")}>Previews</button>
          </div>
        )}
        <div className="actions">
          {update && <button className="update-btn" disabled={busy} title={busy ? "Updates when this round ends" : "Restart Edie to update"} onClick={() => window.api.installUpdate()}>Update</button>}
          <button className={stylesOpen || (board?.styles?.length && !isStyle) ? "icon-btn on" : "icon-btn"} title="Styles" onClick={() => { window.api.recent().then(setRecent); setStylesOpen(true); }}><PaletteIcon size={16} /></button>
          <button className="icon-btn" title="Settings" onClick={() => setSettingsOpen(true)}><GearSixIcon size={16} /></button>
          {!dir && (
            <button className={boardsOpen ? "icon-btn on" : "icon-btn"} title={boardsOpen ? "Hide boards" : "Show boards"} onClick={() => setBoardsOpen(!boardsOpen)}>
              <SidebarSimpleIcon size={16} mirrored />
            </button>
          )}
          {dir && !chatOnly && (
            <button className={agentOpen ? "agent-toggle on" : "agent-toggle"} title={agentOpen ? "Hide chat" : "Show chat"} onClick={() => setAgentOpen(!agentOpen)}>
              {busy ? <i className="dot live" /> : auth && !auth.ok ? <i className="dot err" /> : null}
              {pending.length > 0 && !busy ? <span className="n">{pending.length}</span> : null}
              <SidebarSimpleIcon size={16} mirrored />
            </button>
          )}
        </div>
      </header>

      {!dir ? (
        <Home recent={recent} models={models} choice={choice} onChoice={setChoice} onOpen={load} onStart={(r) => { if (!r) return; load(r); void ask("", r.board); }} />
      ) : (
        <div className="panel-body relative">
        {isStyle && board && dir && styleAt && <StyleView dir={dir} at={styleAt} board={board} setBoard={setBoard} busy={busy} />}
        {chatOnly && board && <div className="absolute inset-0 z-20 bg-background">{agentPanel(true)}</div>}
        {tab === "script" && board ? <ScriptView board={board} setBoard={setBoard} busy={busy} finds={finds} ask={(m) => { setAgentOpen(true); void ask(m); }} storyboard={() => { setAgentOpen(true); setTab("design"); void ask("Storyboard it: turn the script into the canvas, in the picked direction."); }} /> : tab === "drafts" && board ? <Drafts board={board} busy={busy} setBoard={setBoard} send={(m) => { setAgentOpen(true); setTab("design"); if (busy) setQueued((q) => [q, m].filter(Boolean).join("\n")); else ask(m); }} /> : (
        <div className={`canvas ${panning ? "panning" : ""}`} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={(e, n) => {
              if (panning || e.shiftKey || e.metaKey || n.type === "group") return;
              if (n.type === "set") { const t = n.data.takes ?? []; if (!t.some((x) => x.id === inspecting)) setInspecting(t[0]?.id ?? null); return; }
              setInspecting(n.id);
            }}
            onNodeDragStart={onDragStart}
            onNodeDrag={onDrag}
            onNodeDragStop={onDragStop}
            onNodesDelete={(del) => { const ids = new Set(del.map((d) => d.id)); setBoard((b) => ({ ...b, nodes: b.nodes.filter((n) => !ids.has(n.id)), edges: b.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to)) })); setInspecting(null); }}
            onEdgesDelete={(del) => { const ids = new Set(del.map((d) => d.id)); setBoard((b) => ({ ...b, edges: b.edges.filter((e) => !ids.has(e.id)) })); }}
            onConnect={(c: Connection) => c.source && c.target && setBoard((b) => ({ ...b, edges: [...b.edges, { id: uid("ue"), from: c.source, to: c.target, kind: "flow" }] }))}
            onPaneClick={() => setInspecting(null)}
            onDoubleClick={(e) => { if (!busy && !panning && (e.target as HTMLElement).classList.contains("react-flow__pane")) addCard({ kind: "note", body: "" }, rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })); }}
            zoomOnDoubleClick={false}
            elevateNodesOnSelect={false}
            panOnDrag={panning ? true : [1, 2]}
            selectionOnDrag={!panning}
            selectionMode={SelectionMode.Partial}
            panOnScroll
            zoomOnPinch
            multiSelectionKeyCode={["Shift", "Meta"]}
            nodesDraggable={!busy && !panning}
            nodesConnectable={!busy && !panning}
            elementsSelectable={!panning}
            deleteKeyCode={busy ? null : ["Backspace", "Delete"]}
            minZoom={0.15}
            maxZoom={2.5}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.3} color={dark ? "#2e333d" : "#b4bdca"} />
            {inspected && board && (
              <NodeToolbar nodeId={takeOwners(board).get(inspected.id) ?? inspected.id} isVisible position={Position.Right} offset={12} align="start">
                <Inspector board={board} card={inspected} busy={busy} setBoard={setBoard} mark={mark} onClose={() => setInspecting(null)} />
              </NodeToolbar>
            )}
          </ReactFlow>

          {(
            <div className="dock">
              <div className="seg-tool">
                <button className={!panning ? "on" : ""} title="Select  V" onClick={() => setTool("select")}><CursorIcon size={16} weight={!panning ? "fill" : "regular"} /></button>
                <button className={panning ? "on" : ""} title="Hand  H, or hold Space" onClick={() => setTool("hand")}><HandIcon size={16} weight={panning ? "fill" : "regular"} /></button>
              </div>
              <span className="sep" />
              <button title="Note  (double-click the canvas)" disabled={busy} onClick={() => addCard({ kind: "note", body: "" })}><NotePencilIcon size={16} /></button>
              <button title="Reference  (or paste a link or image)" disabled={busy} onClick={() => addCard({ kind: "reference", title: "Reference", media: null })}><LinkSimpleIcon size={16} /></button>
              <button title="Group selection  ⌘G" disabled={busy || selectedCount === 0} onClick={group}><SelectionPlusIcon size={16} /></button>
              <span className="sep" />
              <button title="Zoom out" onClick={() => rf.zoomOut({ duration: 200 })}><MinusIcon size={14} /></button>
              <button title="Fit" onClick={fit}><ArrowsInIcon size={15} /></button>
              <button title="Zoom in" onClick={() => rf.zoomIn({ duration: 200 })}><PlusIcon size={14} /></button>
            </div>
          )}
          {viewed && board && (
            <Viewer board={board} card={viewed} list={playlist} busy={busy} mark={mark} onGo={setViewing} onClose={() => setViewing(null)}
              onComment={(id) => { setViewing(null); setInspecting(id); }} />
          )}
          {!agentOpen && (busy || error || toast) && <Status busy={busy} error={error} toast={toast} round={last?.round ?? 0} step={[...(last?.events ?? [])].reverse().find((e) => e.kind === "tool")?.text ?? ""} />}
        </div>
        )}
        </div>
      )}
      </main>
        {!dir && <SideSlide open={boardsOpen} width={agentWidth}><BoardsSidebar recent={recent ? recent.filter((r) => r.kind !== "style") : null} onOpen={load} width={agentWidth} forget={(d) => { window.api.forget(d); setRecent((r) => (r ?? []).filter((x) => x.dir !== d)); }} /></SideSlide>}
        {dir && !chatOnly && <SideSlide open={agentOpen} width={agentWidth}>{agentPanel(false)}</SideSlide>}
        <AnimatePresence>{stylesOpen && <StylesDialog key="styles" styles={styles} board={dir && !isStyle ? board : null} setBoard={setBoard} busy={busy} onClose={() => setStylesOpen(false)}
          onDeleted={(d) => { setRecent((r) => (r ?? []).filter((x) => x.dir !== d)); if (board?.styles?.includes(d)) setBoard((b) => ({ ...b, styles: (b.styles ?? []).filter((x) => x !== d) })); }}
          onNew={() => { setStylesOpen(false); window.api.newStyle().then(load); }} onOpen={(d) => { setStylesOpen(false); window.api.openDir(d).then(load); }} />}</AnimatePresence>
        {settingsOpen && <SettingsDialog theme={theme} setTheme={setTheme} onClose={() => setSettingsOpen(false)} />}

    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <BoardView />
    </ReactFlowProvider>
  );
}
