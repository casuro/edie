import {
  Background, BackgroundVariant, EdgeChangeset, MarkerType, NodeChangeset, ReactFlow, ReactFlowProvider, useReactFlow,
  type Connection, type Edge as RFEdge, type Node as RFNode,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nodeType, nodeTypes, type CardData, type Ctx } from "./nodes";
import { Inspector, Start, Status } from "./Panel";
import { uid, type Auth, type Board, type Card, type Meta, type Round } from "./types";

type RF = RFNode<CardData>;

/** Takes live inside their set; everything pointing at a take points at the set on the canvas. */
function takeOwners(board: Board) {
  const owner = new Map<string, string>();
  for (const n of board.nodes) if (n.kind === "set") for (const t of n.takes ?? []) owner.set(t, n.id);
  return owner;
}

function BoardView() {
  const [dir, setDir] = useState<string | null>(null);
  const [board, setBoardState] = useState<Board | null>(null);
  const [meta, setMeta] = useState<Meta>({ round: 0, log: [] });
  const [auth, setAuth] = useState<Auth | null>(null);
  const [nodes, setNodes] = useState<RF[]>([]);
  const [edges, setEdges] = useState<RFEdge[]>([]);
  const [selected, setSelected] = useState<string | null>(null); // a card or a take
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState("");
  const saveTimer = useRef<number | undefined>(undefined);
  const rf = useReactFlow();

  const fit = useCallback(() => setTimeout(() => rf.fitView({ padding: 0.12, maxZoom: 1, duration: 300 }), 60), [rf]);
  const load = useCallback((r: { dir: string; board: Board; meta: Meta } | null) => {
    if (!r) return;
    setDir(r.dir); setBoardState(r.board); setMeta(r.meta); setSelected(null);
    window.api.pending().then(setPending);
    fit();
  }, [fit]);

  useEffect(() => {
    window.api.auth().then(setAuth);
    window.api.restore().then(load);
    const offs = [
      window.api.onBoard((b) => setBoardState(b)),
      window.api.onPending(setPending),
      window.api.onClaude((ev) => {
        setMeta((m) => {
          const log = [...m.log];
          let cur = log.find((r) => r.round === ev.round);
          if (!cur) { cur = { round: ev.round, at: new Date().toISOString(), message: "", changes: [], events: [] }; log.push(cur); }
          const next: Round = { ...cur };
          if (ev.kind === "text" || ev.kind === "tool" || ev.kind === "error") next.events = [...cur.events, { kind: ev.kind, text: ev.text ?? "" }];
          if (ev.kind === "closed") next.done = true;
          return { ...m, round: Math.max(m.round, ev.round), log: log.map((r) => (r.round === ev.round ? next : r)) };
        });
        if (ev.kind === "closed") setBusy(false);
      }),
    ];
    return () => offs.forEach((f) => f());
  }, [load]);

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

  const mark = useCallback((id: string, s: "starred" | "rejected") => {
    if (busy) return;
    setBoard((b) => {
      const owner = takeOwners(b).get(id);
      return {
        ...b,
        nodes: b.nodes.map((n) => {
          if (n.id === id) return { ...n, status: n.status === s ? null : s };
          // One star per set: starring a take clears the star on its siblings.
          if (s === "starred" && owner && n.status === "starred" && takeOwners(b).get(n.id) === owner) return { ...n, status: null };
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
      open: (id) => setSelected(id),
      selectedTake: selected,
    };
  }, [board?.comments, meta.round, mark, selected]);

  // The board is the source of truth; the canvas is redrawn from it.
  useEffect(() => {
    if (!board) return;
    const owner = takeOwners(board);
    const byId = new Map(board.nodes.map((n) => [n.id, n]));
    const shown = owner.get(selected ?? "") ?? selected;
    setNodes(board.nodes.filter((c) => !owner.has(c.id)).map((card) => ({
      id: card.id, type: nodeType(card), position: { x: card.x, y: card.y }, selected: card.id === shown,
      data: { card, ctx, takes: card.kind === "set" ? (card.takes ?? []).map((t) => byId.get(t)).filter((t): t is Card => !!t) : undefined },
      zIndex: card.kind === "section" ? -1 : 0, selectable: card.kind !== "section",
    })));
    setEdges((prev) => {
      const sel = new Set(prev.filter((e) => e.selected).map((e) => e.id));
      return board.edges.map((e) => ({
        id: e.id, selected: sel.has(e.id), source: owner.get(e.from) ?? e.from, target: owner.get(e.to) ?? e.to, label: e.label || undefined, className: `e-${e.kind ?? "flow"}`,
        markerEnd: e.kind === "ref" ? undefined : { type: MarkerType.ArrowClosed, width: 12, height: 12, color: "#9aa3af" },
      })).filter((e) => e.source !== e.target);
    });
  }, [board, ctx, selected]);

  const onNodesChange = useCallback((cs: NodeChangeset<RF>) => {
    const changes = cs.toArray();
    setNodes((ns) => new NodeChangeset(changes).applyTo(ns));
  }, []);
  const onEdgesChange = useCallback((cs: EdgeChangeset<RFEdge>) => {
    const list = cs.toArray();
    setEdges((es) => new EdgeChangeset(list).applyTo(es));
  }, []);

  const addCard = useCallback((card: Omit<Card, "id" | "x" | "y" | "by">, at?: { x: number; y: number }) => {
    const pos = at ?? rf.screenToFlowPosition({ x: window.innerWidth / 2 - 150, y: window.innerHeight / 2 - 40 });
    const id = uid("u");
    setBoard((b) => ({ ...b, nodes: [...b.nodes, { ...card, id, x: Math.round(pos.x), y: Math.round(pos.y), by: "you" }] }));
    setSelected(id);
    return id;
  }, [rf, setBoard]);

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

  // S stars, R rejects, Esc closes, while nothing is being typed.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || (e.target as HTMLElement)?.closest("input,textarea")) return;
      if (e.key === "Escape") setSelected(null);
      if (!selected || busy) return;
      if (e.key === "s") mark(selected, "starred");
      if (e.key === "r") mark(selected, "rejected");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, busy, mark]);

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
    const r = await window.api.ask(message);
    if (!r.ok) { setBusy(false); setError(r.reason ?? "Could not start Claude."); window.api.auth().then(setAuth); }
  }, [board]);

  const selCard = board?.nodes.find((n) => n.id === selected) ?? null;
  const empty = !!board && board.nodes.length === 0;

  return (
    <div className="app">
      <header className="top">
        <div className="title">{board ? board.title : "Board"}</div>
        <div className="actions">
          {auth && (
            <span className={auth.ok ? "plan" : "plan bad"} title={auth.ok ? `Claude Code signed in as ${auth.email}. Runs use your subscription, never an API key.` : auth.reason}>
              <i />{auth.ok ? `Claude ${auth.plan}` : "Claude not signed in"}
            </span>
          )}
          <button className="ghost" onClick={() => window.api.open().then(load)}>Open</button>
          {dir && !empty && !busy && (
            <button className="primary" disabled={!auth?.ok} onClick={() => ask("")}>
              Send to Claude{pending ? <span className="n">{pending}</span> : null}
            </button>
          )}
        </div>
      </header>

      {!dir ? (
        <div className="welcome">
          <h1>Review video ideas visually</h1>
          <p>Claude lays out clips and takes on a canvas. Star, reject and comment, then send it back.</p>
          <button className="primary" onClick={() => window.api.open().then(load)}>Open or create a board</button>
        </div>
      ) : (
        <div className="canvas" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={(_e, n) => { if (n.type !== "set") setSelected(n.id); else if (!(board && takeOwners(board).get(selected ?? "") === n.id)) setSelected(n.data.takes?.[0]?.id ?? n.id); }}
            onNodeDragStop={(_e, _n, dragged) => setBoard((b) => ({ ...b, nodes: b.nodes.map((n) => { const d = dragged.find((x) => x.id === n.id); return d ? { ...n, x: Math.round(d.position.x), y: Math.round(d.position.y) } : n; }) }))}
            onNodesDelete={(del) => { const ids = new Set(del.map((d) => d.id)); setBoard((b) => ({ ...b, nodes: b.nodes.filter((n) => !ids.has(n.id)), edges: b.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to)) })); setSelected(null); }}
            onEdgesDelete={(del) => { const ids = new Set(del.map((d) => d.id)); setBoard((b) => ({ ...b, edges: b.edges.filter((e) => !ids.has(e.id)) })); }}
            onConnect={(c: Connection) => c.source && c.target && setBoard((b) => ({ ...b, edges: [...b.edges, { id: uid("ue"), from: c.source, to: c.target, kind: "flow" }] }))}
            onPaneClick={() => setSelected(null)}
            onDoubleClick={(e) => { if (!busy && (e.target as HTMLElement).classList.contains("react-flow__pane")) addCard({ kind: "note", body: "" }, rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })); }}
            zoomOnDoubleClick={false}
            nodesDraggable={!busy}
            nodesConnectable={!busy}
            deleteKeyCode={busy ? null : ["Backspace", "Delete"]}
            minZoom={0.15}
            maxZoom={2.5}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#d5dbe3" />
          </ReactFlow>

          {empty && !busy && board && <Start board={board} error={error} ask={ask} />}
          {!empty && (
            <div className="dock">
              <button onClick={() => addCard({ kind: "note", body: "" })} disabled={busy}>✎ Note</button>
              <button onClick={() => addCard({ kind: "reference", title: "Reference", media: null })} disabled={busy}>⧉ Reference</button>
              <span className="sep" />
              <button onClick={() => rf.zoomOut({ duration: 200 })}>−</button>
              <button onClick={fit}>Fit</button>
              <button onClick={() => rf.zoomIn({ duration: 200 })}>+</button>
            </div>
          )}
          {board && (meta.log.length > 0 || busy) && <Status meta={meta} busy={busy} error={error} board={board} ask={ask} focus={(id) => setSelected(id)} />}
          {selCard && board && <Inspector board={board} card={selCard} busy={busy} setBoard={setBoard} mark={mark} onClose={() => setSelected(null)} />}
        </div>
      )}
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
