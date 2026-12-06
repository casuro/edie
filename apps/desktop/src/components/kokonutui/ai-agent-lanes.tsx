"use client";

/**
 * @author: @kokonutui
 * @description: AI Agent Lanes
 * @version: 1.0.0
 * @date: 2026-10-21
 * @license: MIT
 *
 * Changed for Casuro (and first for Younie, where this copy comes from):
 * `liveNow` follows a run as it happens (the playhead is the run's own
 * clock and new steps appear as they arrive); `replaySeconds` compresses a
 * long finished run into a short replay; time ticks adapt to the run's
 * length, and the playhead's time is derived rather than set from effects.
 * Here it also has a fifth kind of step, "act" (a tool that does something
 * rather than reads), a lane can say it is still running (in a live run its
 * last bar ends at the present, which is not the lane being done), the
 * lead's panel lists the whole run (its helpers' steps too, as they happen),
 * no demo data, and the brand tokens. In Edie the lane names keep their compact width at
 * every size: the lanes live in a 400px side panel, so the track needs the room.
 * @website: https://kokonutui.com
 * @github: https://github.com/kokonut-labs/kokonutui
 */

import { Check, Pause, Play, RotateCcw } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type ToolKind = "think" | "search" | "read" | "write" | "act";

export interface AgentStep {
  tool: ToolKind;
  label: string;
  /** Seconds from the start of the run. */
  start: number;
  end: number;
  /** What came back, shown once the step is done. */
  result?: string;
}

export interface AgentLane {
  id: string;
  name: string;
  steps: AgentStep[];
  /** One line the sub-agent hands back to the lead. */
  summary?: string;
  /** Still at work in a live run: not done, however far its last bar reaches. */
  running?: boolean;
}

export interface AIAgentLanesProps {
  task: string;
  /** The first lane is the lead; the others are sub-agents it starts. */
  lanes: AgentLane[];
  /** The lead's final answer, revealed as its last step runs. */
  answer?: string;
  className?: string;
  /** Seconds into a run still going: the playhead follows it and the controls hide. */
  liveNow?: number;
  /** A finished run replays in about this many seconds, however long it took. */
  replaySeconds?: number;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const LANE_H = 36;
const TICK = 2;

const TOOL_STYLE: Record<ToolKind, string> = {
  // Hatched, in the ink at a third: thinking is time, not a thing done.
  think:
    "bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--color-casuro-dark)_30%,transparent)_0_2px,transparent_2px_5px)] ring-1 ring-inset ring-casuro-dark/25",
  search: "bg-casuro-green",
  read: "bg-casuro-cyan",
  // The lightest fill, so a hairline keeps it a bar on white.
  write: "bg-casuro-muted ring-1 ring-inset ring-casuro-dark/10",
  act: "bg-casuro-yellow",
};

const TOOL_NAME: Record<ToolKind, string> = {
  think: "Thinking",
  search: "Search",
  read: "Read",
  write: "Write",
  act: "Tool",
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

const formatTime = (s: number) => {
  if (s < 60) return `${s.toFixed(1)}s`;
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

/* A tick step that keeps the time axis to about seven labels, whatever the run's length. */
const tickStep = (total: number) => [TICK, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].find((step) => total / step <= 7) ?? 3600;
const tickLabel = (t: number) => (t < 60 ? `${t}s` : `${Math.floor(t / 60)}m${t % 60 ? `${t % 60}s` : ""}`);

export default function AIAgentLanes({
  task,
  lanes,
  answer = "",
  className,
  liveNow,
  replaySeconds,
}: AIAgentLanesProps) {
  const reduceMotion = useReducedMotion();
  const live = liveNow !== undefined;
  const total = Math.max(0.1, liveNow ?? 0, ...lanes.flatMap((l) => l.steps.map((s) => s.end)));
  const speed = replaySeconds ? Math.max(1, total / replaySeconds) : 1;
  const [played, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState(lanes[0]?.id ?? "");
  const [hover, setHover] = useState<{ lane: number; step: number } | null>(
    null
  );
  // Live, the run's own clock; with reduced motion, the finished run; else the replay's playhead
  const now = live ? liveNow : reduceMotion ? total : played;
  const rootRef = useRef<HTMLDivElement>(null);
  // The run plays only while the card is on screen: it starts the first time
  // it scrolls into view and holds its place while scrolled away.
  const [visible, setVisible] = useState(false);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) {
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting);
      if (entry.isIntersecting) {
        setSeen(true);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Start once it's first seen; reduced motion shows the finished run, and a live run needs no playing.
  useEffect(() => {
    if (reduceMotion || live || !seen) {
      return;
    }
    const id = setTimeout(() => setPlaying(true), 500);
    return () => clearTimeout(id);
  }, [reduceMotion, live, seen]);

  useEffect(() => {
    if (!(playing && visible) || live) {
      return;
    }
    let frame = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const step = ((t - last) / 1000) * speed;
      last = t;
      setNow((previous) => Math.min(total, previous + step));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, visible, total, speed, live]);

  // The replay stops at the end of the run
  const isPlaying = playing && played < total;

  const done = now >= total;
  const lead = lanes[0];
  const subs = lanes.slice(1);
  const running = subs.filter(
    (l) => now >= (l.steps[0]?.start ?? 0) && (l.running || now < laneEnd(l))
  ).length;
  const x = (t: number) => `${(t / total) * 100}%`;
  const hoverStep = hover ? lanes[hover.lane]?.steps[hover.step] : undefined;

  const toggle = () => {
    if (done) {
      setNow(0);
      setPlaying(true);
      return;
    }
    setPlaying(!isPlaying);
  };

  return (
    <div
      className={cn(
        "w-full max-w-2xl rounded-2xl border border-border/70 bg-background",
        className
      )}
      ref={rootRef}
    >
      <header className="flex items-start justify-between gap-4 border-border/70 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">
            {live ? statusLine(false, running, now, total) : statusLine(done, running, now, total)}
          </p>
          <h3 className="mt-0.5 font-medium text-sm text-casuro-dark leading-snug">
            {task}
          </h3>
        </div>
        {!live && <button
          aria-label={playButtonLabel(done, isPlaying)}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground ring-1 ring-border transition-colors duration-150 hover:bg-casuro-muted hover:text-casuro-dark focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-casuro-dark/30"
          onClick={toggle}
          type="button"
        >
          <PlayIcon done={done} playing={isPlaying} />
        </button>}
      </header>

      <div className="px-4 pt-4">
        <div className="flex">
          <ul className="w-[104px] shrink-0">
            {lanes.map((lane, i) => (
              <li key={lane.id} style={{ height: LANE_H }}>
                <LaneLabel
                  active={selected === lane.id}
                  finished={i > 0 && !lane.running && now >= laneEnd(lane)}
                  lane={lane}
                  lead={i === 0}
                  onSelect={() => setSelected(lane.id)}
                  started={now >= (lane.steps[0]?.start ?? 0)}
                />
              </li>
            ))}
          </ul>

          <div className="relative min-w-0 flex-1">
            <Connectors now={now} subs={subs} total={total} />
            {lanes.map((lane, li) => (
              <div
                className="relative border-border/70 border-b border-dashed last:border-b-0"
                key={lane.id}
                style={{ height: LANE_H }}
              >
                {lane.steps.map((step, si) => (
                  <StepBar
                    // Two steps can share a label and a start (helpers reading the
                    // same file in the same millisecond): the place makes it unique.
                    key={`${si}-${step.label}-${step.start}`}
                    left={x(step.start)}
                    now={now}
                    onHover={(on) =>
                      setHover(on ? { lane: li, step: si } : null)
                    }
                    onSelect={() => setSelected(lane.id)}
                    step={step}
                    width={x(step.end - step.start)}
                  />
                ))}
              </div>
            ))}
            {/* Moved with translate, not left, so the playhead skips layout
                on every frame. The full-width layer makes its % the track's,
                and the clip keeps it from widening the page. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 -right-px left-0 overflow-hidden"
            >
              <div className="h-full" style={{ translate: `${x(now)} 0` }}>
                <div className="h-full w-px bg-casuro-dark/70" />
              </div>
            </div>
            <AnimatePresence>
              {/* A bar scrubbed out of existence never fires pointerleave. */}
              {hoverStep && hover && now > hoverStep.start && (
                <StepTip
                  key={`${hover.lane}-${hover.step}`}
                  now={now}
                  step={hoverStep}
                  top={hover.lane * LANE_H}
                  total={total}
                />
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="flex items-center">
          <span className="w-[104px] shrink-0" />
          <Scrubber
            live={live}
            now={now}
            onScrub={(t) => {
              setPlaying(false);
              setNow(t);
            }}
            total={total}
          />
        </div>
      </div>

      <Transcript
        answer={answer}
        helpers={subs}
        lane={lanes.find((l) => l.id === selected) ?? lead}
        lead={selected === lead.id}
        now={now}
      />
    </div>
  );
}

const laneEnd = (lane: AgentLane) => lane.steps.at(-1)?.end ?? 0;

const statusLine = (
  done: boolean,
  running: number,
  now: number,
  total: number
) => {
  if (done) {
    return `Done in ${formatTime(total)}`;
  }
  if (running > 0) {
    return `${running} ${running === 1 ? "agent" : "agents"} working · ${formatTime(now)}`;
  }
  return now === 0 ? "Ready" : `Lead agent · ${formatTime(now)}`;
};

const playButtonLabel = (done: boolean, playing: boolean) => {
  if (done) {
    return "Replay run";
  }
  return playing ? "Pause" : "Play";
};

function PlayIcon({ done, playing }: { done: boolean; playing: boolean }) {
  if (done) {
    return <RotateCcw className="size-3.5" />;
  }
  return playing ? (
    <Pause className="size-3.5" />
  ) : (
    <Play className="size-3.5" />
  );
}

function LaneLabel({
  lane,
  lead,
  active,
  started,
  finished,
  onSelect,
}: {
  lane: AgentLane;
  lead: boolean;
  active: boolean;
  started: boolean;
  finished: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      aria-pressed={active}
      className={cn(
        "-ml-1.5 flex h-7 max-w-full items-center gap-1.5 rounded-md px-1.5 text-left text-[12px] transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-casuro-dark/30",
        active
          ? "bg-casuro-muted font-medium text-casuro-dark"
          : "text-muted-foreground hover:text-casuro-dark",
        !started && "opacity-50"
      )}
      onClick={onSelect}
      title={lane.name}
      type="button"
    >
      <span className="relative flex size-3.5 shrink-0 items-center justify-center">
        <AnimatePresence initial={false} mode="popLayout">
          {finished ? (
            <motion.span
              animate={{ opacity: 1, scale: 1 }}
              className="flex size-3.5 items-center justify-center rounded-full bg-casuro-green text-white"
              initial={{ opacity: 0, scale: 0.5 }}
              key="done"
              transition={{ duration: 0.25, ease: EASE_OUT }}
            >
              <Check className="size-2.5" strokeWidth={3} />
            </motion.span>
          ) : (
            <motion.span
              className={cn(
                "size-2 rounded-full",
                lead
                  ? "bg-casuro-dark"
                  : "ring-[1.5px] ring-casuro-dark/40 ring-inset"
              )}
              exit={{ opacity: 0 }}
              key="dot"
            />
          )}
        </AnimatePresence>
      </span>
      <span className="truncate">{lane.name}</span>
    </button>
  );
}

function StepBar({
  step,
  now,
  left,
  width,
  onHover,
  onSelect,
}: {
  step: AgentStep;
  now: number;
  left: string;
  width: string;
  onHover: (on: boolean) => void;
  onSelect: () => void;
}) {
  const progress = clamp01((now - step.start) / (step.end - step.start));
  if (progress <= 0) {
    return null;
  }
  const style: CSSProperties = { left, width };
  return (
    <button
      aria-label={`${TOOL_NAME[step.tool]}: ${step.label}`}
      className="absolute top-1/2 h-4 -translate-y-1/2 rounded-[4px] px-px outline-hidden focus-visible:ring-2 focus-visible:ring-casuro-dark/40"
      onBlur={() => onHover(false)}
      onClick={onSelect}
      onFocus={() => onHover(true)}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      style={style}
      type="button"
    >
      <span
        className={cn("block h-full rounded-[3px]", TOOL_STYLE[step.tool])}
        // A clip, not a width, keeps the fill off layout and its corners round.
        style={{
          clipPath: `inset(0 ${(1 - progress) * 100}% 0 0 round 3px)`,
        }}
      />
    </button>
  );
}

function StepTip({
  step,
  now,
  top,
  total,
}: {
  step: AgentStep;
  now: number;
  top: number;
  total: number;
}) {
  const mid = (step.start + step.end) / 2 / total;
  const finished = now >= step.end;
  const anchor: CSSProperties =
    mid > 0.6
      ? { right: `${(1 - step.end / total) * 100}%` }
      : { left: `${(step.start / total) * 100}%` };
  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      className="pointer-events-none absolute z-20 w-56 -translate-y-full rounded-lg bg-casuro-dark px-3 py-2 text-[12px] text-casuro-dark-foreground/85 shadow-md"
      exit={{ opacity: 0, transition: { duration: 0.08 } }}
      initial={{ opacity: 0, y: 3 }}
      style={{ ...anchor, top: top + 4 }}
      transition={{ duration: 0.14, ease: EASE_OUT }}
    >
      <p className="flex items-center justify-between gap-2 text-[11px] text-casuro-dark-foreground/60">
        <span>{TOOL_NAME[step.tool]}</span>
        <span className="font-mono tabular-nums">
          {formatTime(Math.min(now, step.end) - step.start)}
        </span>
      </p>
      <p className="mt-0.5 font-medium text-white">{step.label}</p>
      {step.result && (
        <p className="mt-1 text-white/60">
          {finished ? step.result : "Waiting for results…"}
        </p>
      )}
    </motion.div>
  );
}

/** Lines from the lead out to each sub-agent, and back when they report. */
function Connectors({
  subs,
  now,
  total,
}: {
  subs: AgentLane[];
  now: number;
  total: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    // clientWidth on an <svg> reads 0 in some engines; the observed box does not.
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width)
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The lead waits on helpers from the first hand-off to the last return; each helper's
  // lane forks from the lead's where it starts and joins back where it ends, so a
  // second round shows as its own fork later on.
  const fork = subs.length ? Math.min(...subs.map((lane) => lane.steps[0]?.start ?? 0)) : 0;
  const join = subs.length ? Math.max(...subs.map(laneEnd)) : total;
  const xAt = (t: number) => (t / total) * width;
  const yAt = (lane: number) => lane * LANE_H + LANE_H / 2;
  const reach = (from: number, to: number) =>
    clamp01((now - from) / (to - from));
  const top = yAt(0);

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      ref={ref}
    >
      {width > 0 && (
        <>
          <line
            className="stroke-casuro-dark/20"
            strokeDasharray="2 3"
            x1={xAt(fork)}
            x2={xAt(Math.min(Math.max(now, fork), join))}
            y1={top}
            y2={top}
          />
          {subs.map((lane, i) => {
            const y = yAt(i + 1);
            const start = lane.steps[0]?.start ?? fork;
            const end = laneEnd(lane);
            const sx = xAt(start);
            const ex = xAt(end);
            const out = `M ${sx - 10} ${top} C ${sx + 2} ${top} ${sx - 12} ${y} ${sx} ${y}`;
            const back = `M ${ex} ${y} C ${ex + 12} ${y} ${ex - 2} ${top} ${ex + 10} ${top}`;
            return (
              <g
                className="fill-none stroke-casuro-dark/40"
                key={lane.id}
              >
                <path
                  d={out}
                  pathLength={1}
                  strokeDasharray="1 1"
                  strokeDashoffset={1 - reach(start - 0.2, start)}
                />
                <path
                  d={back}
                  pathLength={1}
                  strokeDasharray="1 1"
                  strokeDashoffset={1 - reach(end, end + 0.2)}
                />
              </g>
            );
          })}
        </>
      )}
    </svg>
  );
}

function Scrubber({
  now,
  total,
  onScrub,
  live = false,
}: {
  now: number;
  total: number;
  onScrub: (t: number) => void;
  live?: boolean;
}) {
  const step = tickStep(total);
  const ticks = Array.from(
    { length: Math.floor(total / step) + 1 },
    (_, i) => i * step
  );
  return (
    <div className="relative min-w-0 flex-1 pt-1 pb-3">
      <div className="relative h-4 text-[10px] text-muted-foreground tabular-nums">
        {ticks.map((t) => (
          <span
            className="absolute -translate-x-1/2 font-mono first:translate-x-0"
            key={t}
            style={{ left: `${(t / total) * 100}%` }}
          >
            {tickLabel(t)}
          </span>
        ))}
      </div>
      {!live && <input
        aria-label="Run time"
        aria-valuetext={formatTime(now)}
        className="peer absolute inset-x-0 -top-1 h-6 w-full cursor-ew-resize opacity-0"
        max={total}
        min={0}
        onChange={(e) => onScrub(Number(e.target.value))}
        step={0.1}
        type="range"
        value={now}
      />}
      {/* The range input is invisible, so its focus ring lives on the knob. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-[3px] h-[7px] w-[7px] -translate-x-1/2 rounded-full bg-casuro-dark peer-focus-visible:ring-2 peer-focus-visible:ring-casuro-dark/30 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background"
        style={{ left: `${(now / total) * 100}%` }}
      />
    </div>
  );
}

function Legend() {
  return (
    <ul className="hidden shrink-0 items-center gap-3 text-[10px] text-muted-foreground sm:flex">
      {(["search", "read", "act", "think", "write"] as const).map((tool) => (
        <li className="flex items-center gap-1" key={tool}>
          <span className={cn("h-2 w-3 rounded-[2px]", TOOL_STYLE[tool])} />
          {TOOL_NAME[tool]}
        </li>
      ))}
    </ul>
  );
}

function Transcript({
  lane,
  helpers,
  lead,
  now,
  answer,
}: {
  lane: AgentLane;
  helpers: AgentLane[];
  lead: boolean;
  now: number;
  answer: string;
}) {
  // The lead's panel is the whole run as it happens: its own steps and what
  // each helper searches, reads and does, named for the helper. A helper's
  // thinking stays on its own lane.
  const feed: (AgentStep & { by?: string })[] = lead
    ? [
        ...lane.steps,
        ...helpers.flatMap((helper) =>
          helper.steps
            .filter((s) => s.tool !== "think")
            .map((s) => ({ ...s, by: helper.name }))
        ),
      ].sort((a, b) => a.start - b.start)
    : lane.steps;
  const steps = feed.filter((s) => now >= s.start);
  const writing = lead ? lane.steps.at(-1) : undefined;
  // Five steps show at once; the rest scroll, and a new step scrolls into view as it lands
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [steps.length]);
  const written =
    writing && now >= writing.start
      ? answer.slice(
          0,
          Math.round(
            answer.length *
              clamp01((now - writing.start) / (writing.end - writing.start))
          )
        )
      : "";

  return (
    <div className="min-h-[148px] border-border/70 border-t px-4 py-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-[11px] text-muted-foreground">
          {lane.name}
          {lane.summary && !lane.running && now >= laneEnd(lane) && (
            <span className="text-casuro-dark">
              {" "}
              · {lane.summary}
            </span>
          )}
        </p>
        <Legend />
      </div>
      {written ? (
        <p className="text-[13px] text-casuro-dark leading-relaxed">
          {written}
          {now < (writing?.end ?? 0) && (
            <span className="ml-0.5 inline-block h-3 w-1.5 translate-y-[2px] rounded-[2px] bg-casuro-dark" />
          )}
        </p>
      ) : (
        <ol
          className="max-h-[114px] space-y-1.5 overflow-y-auto overscroll-contain"
          ref={list}
        >
          {steps.length === 0 && (
            <li className="text-[12px] text-muted-foreground">
              Not started yet
            </li>
          )}
          {steps.map((step, i) => {
            const finished = now >= step.end;
            return (
              <li
                className="flex items-baseline gap-2 text-[12px]"
                key={`${i}-${step.by ?? ""}-${step.label}-${step.start}`}
              >
                <span
                  className={cn(
                    "mt-px size-1.5 shrink-0 translate-y-[-1px] rounded-full",
                    finished
                      ? "bg-casuro-dark/20"
                      : "animate-pulse bg-casuro-green motion-reduce:animate-none"
                  )}
                />
                <span className="w-14 shrink-0 text-muted-foreground">
                  {TOOL_NAME[step.tool]}
                </span>
                <span className="min-w-0 text-casuro-dark">
                  {step.label}
                  {finished && step.result && (
                    <span className="text-muted-foreground">
                      {" "}
                      → {step.result}
                    </span>
                  )}
                </span>
                {step.by && (
                  <span className="ml-auto max-w-[40%] shrink-0 truncate pl-2 text-[11px] text-muted-foreground">
                    {step.by}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
