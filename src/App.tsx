import {
  Background, BackgroundVariant, Controls, EdgeChangeset, MarkerType, NodeChangeset, ReactFlow, ReactFlowProvider, useReactFlow,
  type Connection, type Edge as RFEdge, type Node as RFNode,
} from "@xyflow/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { nodeTypes, type CardData } from "./nodes";
import { Panel } from "./Panel";
import { uid, type Auth, type Board, type Card, type Comment, type Meta, type Round } from "./types";

type RF = RFNode<CardData>;

function toRF(board: Board, round: number, selected: Set<string>, onResize: CardData["onResize"]): RF[] {
  const byNode = new Map<string, Comment[]>();
  for (const c of board.comments) byNode.set(c.node, [...(byNode.get(c.node) ?? []), c]);
  return board.nodes.map((card) => {
    const cs = byNode.get(card.id) ?? [];
    const data: CardData = { card, comments: cs.length, open: cs.filter((c) => c.by === "you" && !c.resolved).length, fresh: card.by !== "you" && card.round === round && round > 0, onResize };
    const section = card.kind === "section";
    return {
      id: card.id, type: section ? "section" : "card", position: { x: card.x, y: card.y }, data, selected: selected.has(card.id),
      zIndex: section ? -1 : 0, style: section ? { width: card.w ?? 900, height: card.h ?? 500 } : undefined, dragHandle: section ? ".section-label" : undefined,
    };
  });
}

function toRFEdges(board: Board, selected: Set<string>): RFEdge[] {
  return board.edges.map((e) => ({
    id: e.id, selected: selected.has(e.id), source: e.from, target: e.to, label: e.label || undefined, className: `e-${e.kind ?? "flow"}`,
    markerEnd: e.kind === "ref" ? undefined : { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "#252525" },
  }));
}

function Board() {
  const [dir, setDir] = useState<string | null>(null);
  const [board, setBoardState] = useState<Board | null>(null);
  const [meta, setMeta] = useState<Meta>({ round: 0, log: [] });
  const [auth, setAuth] = useState<Auth | null>(null);
  const [nodes, setNodes] = useState<RF[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState("");
  const saveTimer = useRef<number | undefined>(undefined);
  const rf = useReactFlow();

  const load = useCallback((r: { dir: string; board: Board; meta: Meta } | null) => {
    if (!r) return;
    setDir(r.dir); setBoardState(r.board); setMeta(r.meta); setSelected(null);
    window.api.pending().then(setPending);
    setTimeout(() => rf.fitView({ padding: 0.15, duration: 300 }), 50);
  }, [rf]);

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

  const onResize = useCallback((id: string, w: number, h: number) => setBoard((b) => ({ ...b, nodes: b.nodes.map((n) => (n.id === id ? { ...n, w, h } : n)) })), [setBoard]);

  // The board is the source of truth; React Flow's nodes are redrawn from it, keeping the selection.
  useEffect(() => {
    if (!board) return;
    setNodes((prev) => toRF(board, meta.round, new Set(prev.filter((n) => n.selected).map((n) => n.id)), onResize));
  }, [board, meta.round, onResize]);
  const [edges, setEdges] = useState<RFEdge[]>([]);
  useEffect(() => {
    if (!board) return;
    setEdges((prev) => toRFEdges(board, new Set(prev.filter((e) => e.selected).map((e) => e.id))));
  }, [board]);
  const onEdgesChange = useCallback((cs: EdgeChangeset<RFEdge>) => {
    const list = cs.toArray();
    setEdges((es) => new EdgeChangeset(list).applyTo(es));
  }, []);

  const onNodesChange = useCallback((cs: NodeChangeset<RF>) => {
    const changes = cs.toArray();
    setNodes((ns) => new NodeChangeset(changes).applyTo(ns));
    for (const ch of changes) if (ch.type === "select" && ch.selected) setSelected(ch.id);
    if (changes.some((c) => c.type === "select") && !changes.some((c) => c.type === "select" && c.selected)) setSelected((s) => (changes.some((c) => c.type === "select" && c.id === s) ? null : s));
  }, []);

  const addCard = useCallback((card: Omit<Card, "id" | "x" | "y" | "by">, at?: { x: number; y: number }) => {
    const pos = at ?? rf.screenToFlowPosition({ x: window.innerWidth / 2 - 200, y: window.innerHeight / 2 });
    const id = uid("u");
    setBoard((b) => ({ ...b, nodes: [...b.nodes, { ...card, id, x: Math.round(pos.x), y: Math.round(pos.y), by: "you" }] }));
    setSelected(id);
    setNodes((ns) => ns.map((n) => ({ ...n, selected: false })));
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
        addCard({ kind: "reference", title: "", media: rel });
        return;
      }
      const text = e.clipboardData?.getData("text")?.trim();
      if (text && /^https?:\/\/\S+$/.test(text)) addCard({ kind: "reference", title: "", media: text });
      else if (text) addCard({ kind: "note", body: text });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [dir, busy, addCard]);

  const onDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    if (busy || !dir) return;
    const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    let i = 0;
    for (const f of [...e.dataTransfer.files]) {
      const rel = await window.api.importFile(f);
      addCard({ kind: "reference", title: f.name.replace(/\.[^.]+$/, ""), media: rel }, { x: pos.x + i * 40, y: pos.y + i * 40 });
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
        <div className="title">
          <span className="brand">Board</span>
          {board && <span className="name">{board.title}</span>}
        </div>
        <div className="actions">
          {auth && (
            <span className={auth.ok ? "pill" : "pill bad"} title={auth.ok ? `Claude Code signed in as ${auth.email}. Runs use your subscription, never an API key.` : auth.reason}>
              {auth.ok ? `Claude ${auth.plan} · subscription` : "Claude not signed in"}
            </span>
          )}
          {dir && <button className="ghost" onClick={() => window.api.reveal()}>Folder</button>}
          <button className="ghost" onClick={() => window.api.open().then(load)}>Open board</button>
          {dir && !empty && (busy ? (
            <button className="primary working" onClick={() => window.api.stop()}>Claude is working · Stop</button>
          ) : (
            <button className="primary" disabled={!auth?.ok} onClick={() => ask("")}>
              Send to Claude{pending ? ` · ${pending}` : ""}
            </button>
          ))}
        </div>
      </header>

      {!dir ? (
        <div className="welcome">
          <h1>Review boards for video ideas</h1>
          <p>Claude lays out clips, variants, references and questions on a free canvas. You star, reject and comment on single cards, then send it back.</p>
          <button className="primary" onClick={() => window.api.open().then(load)}>Open or create a board folder</button>
        </div>
      ) : (
        <div className="body">
          <div className={busy ? "canvas busy" : "canvas"} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeDragStop={(_e, _n, dragged) => setBoard((b) => ({ ...b, nodes: b.nodes.map((n) => { const d = dragged.find((x) => x.id === n.id); return d ? { ...n, x: Math.round(d.position.x), y: Math.round(d.position.y) } : n; }) }))}
              onNodesDelete={(del) => { const ids = new Set(del.map((d) => d.id)); setBoard((b) => ({ ...b, nodes: b.nodes.filter((n) => !ids.has(n.id)), edges: b.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to)) })); setSelected(null); }}
              onEdgesDelete={(del) => { const ids = new Set(del.map((d) => d.id)); setBoard((b) => ({ ...b, edges: b.edges.filter((e) => !ids.has(e.id)) })); }}
              onConnect={(c: Connection) => c.source && c.target && setBoard((b) => ({ ...b, edges: [...b.edges, { id: uid("ue"), from: c.source, to: c.target, kind: "flow" }] }))}
              onPaneClick={() => setSelected(null)}
              onDoubleClick={(e) => { if (!busy && (e.target as HTMLElement).classList.contains("react-flow__pane")) addCard({ kind: "note", body: "" }, rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })); }}
              zoomOnDoubleClick={false}
              nodesDraggable={!busy}
              nodesConnectable={!busy}
              elementsSelectable
              deleteKeyCode={busy ? null : ["Backspace", "Delete"]}
              minZoom={0.1}
              maxZoom={2.5}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="#c9d1dc" />
              <Controls showInteractive={false} position="bottom-left" />
            </ReactFlow>
            {!busy && !empty && (
              <div className="tools">
                <button onClick={() => addCard({ kind: "note", body: "" })}>Note</button>
                <button onClick={() => addCard({ kind: "reference", title: "", media: null, body: "" })}>Reference</button>
                <button onClick={() => addCard({ kind: "section", title: "Section", w: 900, h: 500 })}>Section</button>
                <span className="hint">Double-click for a note · paste an image or link · drop files</span>
              </div>
            )}
          </div>
          {board && (
            <Panel
              board={board} meta={meta} card={selCard} busy={busy} error={error} empty={empty}
              setBoard={setBoard} ask={ask}
              onClose={() => { setSelected(null); setNodes((ns) => ns.map((n) => ({ ...n, selected: false }))); }}
              focus={(id) => { const n = board.nodes.find((x) => x.id === id); if (n) rf.setCenter(n.x + 150, n.y + 120, { zoom: 1, duration: 300 }); setSelected(id); setNodes((ns) => ns.map((x) => ({ ...x, selected: x.id === id }))); }}
            />
          )}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Board />
    </ReactFlowProvider>
  );
}
