// Settings > Usage, laid out as T3 Code lays its usage out: a period and a view (Cost, Tokens, Limits);
// a headline number beside a chart; totals; the split by type; and a breakdown by model.
// Everything is read on this Mac. Cost is an estimate at API list prices: a plan is not billed per token.

import { cn } from "@/lib/utils";
import { ArrowClockwiseIcon, TrendDownIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { CODEX_MODELS, MODELS } from "./AgentPanel";
import { ProviderLogo } from "@/components/ai/provider-logo";
import type { Limits, LimitWindow, Tokens, Usage, UsageRange } from "./types";

type View = "cost" | "tokens" | "limits";
type Agent = "claude" | "codex";
const AGENT: Record<Agent, string> = { claude: "Claude", codex: "Codex" };
const Mark = ({ agent, size }: { agent: Agent; size: number }) => (agent === "codex" ? <ProviderLogo provider="openai" size={size} className="shrink-0" /> : <img src="./claude.svg" alt="" width={size} height={size} className="shrink-0" />);
const RANGES: [UsageRange, string][] = [["24h", "Past 24h"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"]];
const VIEWS: [View, string][] = [["cost", "Cost"], ["tokens", "Tokens"], ["limits", "Limits"]];

const count = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : String(Math.round(n)));
const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
const share = (n: number, of: number) => { const p = of ? (n / of) * 100 : 0; return p > 0 && p < 0.1 ? "<0.1%" : `${p.toFixed(1)}%`; };
const span = (ms: number) => { const min = Math.max(0, Math.round(ms / 60000)); const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60; return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };

function Seg<T extends string>({ items, value, onChange }: { items: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-0.5 rounded-lg bg-casuro-muted p-[3px]">
      {items.map(([id, label]) => (
        <button key={id} type="button" onClick={() => onChange(id)}
          className={cn("h-6 cursor-pointer rounded-md px-2.5 text-[12px] font-medium whitespace-nowrap", value === id ? "bg-background text-casuro-dark" : "text-casuro-dark/55 hover:text-casuro-dark")}>{label}</button>
      ))}
    </div>
  );
}

/** A soft area chart of one number over the period's buckets. */
function Chart({ points, label, hourly }: { points: { t: number; v: number }[]; label: (n: number) => string; hourly: boolean }) {
  const W = 520, H = 170, L = 44, B = 20, T = 6;
  const max = Math.max(...points.map((p) => p.v), 0);
  // A round top for the axis: 1, 2 or 5 times a power of ten.
  const top = max <= 0 ? 1 : (() => { const e = 10 ** Math.floor(Math.log10(max)); return [1, 2, 5, 10].map((k) => k * e).find((k) => k >= max)!; })();
  const x = (i: number) => L + (points.length < 2 ? 0 : (i / (points.length - 1)) * (W - L));
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  // Smooth through the points without overshooting below zero.
  const line = points.map((p, i) => {
    if (i === 0) return `M${x(0)},${y(p.v)}`;
    const mid = (x(i - 1) + x(i)) / 2;
    return `C${mid},${y(points[i - 1].v)} ${mid},${y(p.v)} ${x(i)},${y(p.v)}`;
  }).join(" ");
  const tick = (t: number) => (hourly ? new Date(t).toLocaleTimeString([], { hour: "numeric" }) : new Date(t).toLocaleDateString([], { month: "short", day: "numeric" }));
  const marks = points.length ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : [];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img">
      {[1, 0.5, 0].map((f) => (
        <g key={f}>
          <line x1={L} x2={W} y1={y(top * f)} y2={y(top * f)} className="stroke-casuro-dark/10" strokeWidth="1" />
          <text x={L - 8} y={y(top * f) + 3.5} textAnchor="end" className="fill-casuro-dark/45 font-mono text-[9.5px]">{f === 0 ? "0" : label(top * f)}</text>
        </g>
      ))}
      {points.length > 1 && <>
        <path d={`${line} L${x(points.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} className="fill-casuro-dark/[0.06]" />
        <path d={line} fill="none" className="stroke-casuro-dark" strokeWidth="1.5" strokeLinejoin="round" />
      </>}
      {marks.map((i, k) => <text key={i} x={x(i)} y={H - 4} textAnchor={k === 0 ? "start" : k === 2 ? "end" : "middle"} className="fill-casuro-dark/45 font-mono text-[9.5px]">{tick(points[i].t)}</text>)}
    </svg>
  );
}

const TYPES: [keyof Tokens, string, string][] = [["input", "Input", "bg-casuro-dark/55"], ["cacheRead", "Cache read", "bg-casuro-dark/25"], ["cacheWrite", "Cache write", "bg-casuro-dark/75"], ["output", "Output", "bg-casuro-dark"]];

function Spending({ usage, view }: { usage: Usage; view: "cost" | "tokens" }) {
  const cost = view === "cost";
  const total = cost ? usage.totalCost : usage.totalTokens;
  const parts = cost ? usage.cost : usage.tokens;
  const show = (n: number) => (cost ? money(n) : count(n));
  const points = usage.buckets.map((b) => ({ t: b.t, v: cost ? b.cost : b.tokens }));
  const top = Math.max(...usage.models.map((m) => (cost ? m.cost : m.tokens)), 0);
  const name = (id: string) => [...MODELS, ...CODEX_MODELS].find((m) => id.startsWith(m.id))?.name ?? id;
  return (
    <>
      <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)] gap-8">
        <div>
          <p className="text-[38px] leading-[1.05] font-semibold tracking-[-0.03em] text-casuro-dark tabular-nums">{show(total)}</p>
          <p className="mt-1.5 text-[12.5px] text-casuro-dark/55">{usage.rounds} {usage.rounds === 1 ? "round" : "rounds"}{cost && " · API estimate"}</p>
          <div className="mt-5 space-y-3">
            {usage.providers.map((p) => (
              <div key={p.id}>
                <div className="flex items-center gap-2 text-[13px]">
                  <Mark agent={p.id} size={15} />
                  <span className="font-medium text-casuro-dark">{AGENT[p.id]}</span>
                  <span className="ml-auto font-medium text-casuro-dark tabular-nums">{show(cost ? p.cost : p.tokens)}</span>
                </div>
                <p className="mt-0.5 text-[12px] text-casuro-dark/50">{share(cost ? p.cost : p.tokens, total)} of {cost ? "cost" : "tokens"} · {cost ? `${count(p.tokens)} tokens` : money(p.cost)}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[12px] text-casuro-dark/50">Worked {span(usage.ms)} in all</p>
        </div>
        <div>
          <p className="mb-2 text-[13px] font-medium text-casuro-dark">{usage.hourly ? "Hourly" : "Daily"} {cost ? "cost" : "processed tokens"}</p>
          <Chart points={points} label={(n) => (cost ? `$${n >= 1 ? n.toFixed(0) : n.toFixed(2)}` : count(n))} hourly={usage.hourly} />
        </div>
      </div>

      <h3 className="mt-7 text-[13.5px] font-semibold text-casuro-dark">Totals</h3>
      <div className="mt-2.5 grid grid-cols-5 gap-3">
        {[["Processed tokens", count(usage.totalTokens)], ["Cached input", count(usage.tokens.cacheRead)], ["Uncached input", count(usage.tokens.input)], ["Output", count(usage.tokens.output)], ["Cache savings", money(usage.savings)]].map(([k, v]) => (
          <div key={k}>
            <p className="text-[12px] text-casuro-dark/55">{k}</p>
            <p className="mt-0.5 text-[17px] font-medium tracking-[-0.01em] text-casuro-dark tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      <h3 className="mt-7 text-[13.5px] font-semibold text-casuro-dark">{cost ? "Cost" : "Tokens"} by type</h3>
      <div className="mt-2.5 flex h-2 max-w-[440px] gap-[2px] overflow-hidden rounded-full">
        {total > 0 ? TYPES.map(([k, , shade]) => parts[k] > 0 && <div key={k} className={shade} style={{ width: `${(parts[k] / total) * 100}%`, minWidth: 3 }} />) : <div className="w-full bg-casuro-muted" />}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px]">
        {TYPES.map(([k, label, shade]) => (
          <span key={k} className="flex items-center gap-1.5 text-casuro-dark/55"><span className={cn("size-2 rounded-[3px]", shade)} />{label}<span className="ml-0.5 font-medium text-casuro-dark tabular-nums">{show(parts[k])}</span></span>
        ))}
      </div>

      <h3 className="mt-7 text-[13.5px] font-semibold text-casuro-dark">Breakdown</h3>
      {usage.models.length === 0 ? (
        <p className="mt-2 text-[12.5px] text-casuro-dark/55">No rounds in this period.</p>
      ) : (
        <div className="mt-1.5">
          <div className="flex gap-4 border-b border-casuro-dark/10 py-2 text-[12px] text-casuro-dark/50">
            <span className="w-4">#</span><span className="flex-1">Model</span><span className="w-20 text-right">Cost</span><span className="w-14 text-right">Share</span><span className="w-16 text-right">Tokens</span>
          </div>
          {usage.models.map((m, i) => (
            <div key={m.id} className="relative flex items-center gap-4 border-b border-casuro-dark/8 py-3 text-[13px]">
              <span className="w-4 text-casuro-dark/45 tabular-nums">{i + 1}</span>
              <span className="flex min-w-0 flex-1 items-center gap-2 font-medium text-casuro-dark"><Mark agent={m.provider} size={14} /><span className="truncate">{name(m.id)}</span></span>
              <span className="w-20 text-right font-medium text-casuro-dark tabular-nums">{m.cost ? money(m.cost) : "–"}</span>
              <span className="w-14 text-right text-casuro-dark/60 tabular-nums">{share(cost ? m.cost : m.tokens, total)}</span>
              <span className="w-16 text-right text-casuro-dark/60 tabular-nums">{count(m.tokens)}</span>
              <span className="absolute bottom-[-1px] left-8 h-[2px] rounded-full bg-casuro-dark" style={{ width: `${Math.max(1.5, ((cost ? m.cost : m.tokens) / (top || 1)) * 38)}%` }} />
            </div>
          ))}
        </div>
      )}
      <p className="mt-4 text-[12px] leading-5 text-casuro-dark/50">
        Read on this Mac from your boards and the agents' own logs; none of it is sent anywhere. Cost is an estimate at API list prices. Your plan covers these rounds, so you are not charged it.
        {usage.unpriced > 0 && ` ${count(usage.unpriced)} tokens are from a model with no list price and are left out of the cost.`}
      </p>
    </>
  );
}

/** One limit, as T3 Code draws it: what is left, a bar of it, where an even pace would be, and the reset. */
function LimitCard({ w, plan, agent }: { w: LimitWindow; plan: string; agent: Agent }) {
  const [hover, setHover] = useState(false);
  const left = Math.min(100, Math.max(0, 100 - w.percent));
  const total = w.id === "session" ? 5 * 3600000 : 7 * 86400000;
  const remaining = w.resetsAt ? Math.max(0, Date.parse(w.resetsAt) - Date.now()) : null;
  const pace = remaining === null ? null : Math.min(100, (remaining / total) * 100); // the share of the window still ahead
  const ahead = pace !== null && left >= pace;
  return (
    <div className="relative grid grid-cols-[150px_1fr] items-center gap-6 rounded-xl border border-casuro-dark/10 px-5 py-4" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div>
        <p className="text-[13.5px] font-medium text-casuro-dark">{w.label}</p>
        <p className="mt-0.5 flex items-baseline gap-1.5">
          <span className="text-[30px] leading-9 font-semibold tracking-[-0.03em] text-casuro-dark tabular-nums">{Math.round(left)}%</span>
          <span className="text-[13px] text-casuro-dark/50">left</span>
          <TrendDownIcon size={13} className="self-center text-casuro-dark/40" />
        </p>
      </div>
      <div className="relative h-9 overflow-hidden rounded-lg border border-casuro-dark/10"
        style={{ backgroundImage: "repeating-linear-gradient(135deg, transparent 0 5px, color-mix(in srgb, var(--color-casuro-dark) 9%, transparent) 5px 6px)" }}>
        <div className={cn("absolute inset-y-0 left-0 rounded-l-[7px] transition-[width] duration-500", left <= 10 ? "[--fill:#ef4444]" : left <= 25 ? "[--fill:#f59e0b]" : "[--fill:var(--color-casuro-dark)]")} style={{ width: `${left}%`, background: "color-mix(in srgb, var(--fill) 16%, var(--background))" }} />
        {pace !== null && <span className="absolute inset-y-1 w-[2px] rounded-full bg-casuro-dark" style={{ left: `calc(${pace}% - 1px)` }} />}
        {remaining !== null && (
          <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1 rounded-md bg-background/85 px-1.5 py-0.5 text-[11.5px] font-medium text-casuro-dark/70 tabular-nums">
            <ArrowClockwiseIcon size={11} />{span(remaining)}
          </span>
        )}
      </div>
      {hover && (
        <div className="absolute top-[calc(100%-6px)] right-10 z-10 w-[300px] rounded-xl border border-casuro-dark/10 bg-background p-4 text-[12.5px] shadow-[0_12px_30px_-12px_rgba(16,18,26,0.25)]">
          <p className="flex items-center gap-2 border-b border-casuro-dark/8 pb-2.5 text-[13.5px] font-medium text-casuro-dark"><Mark agent={agent} size={15} />{AGENT[agent]}</p>
          <dl className="mt-2.5 grid grid-cols-[84px_1fr] gap-y-1.5">
            <dt className="text-casuro-dark/50">Plan</dt><dd className="text-casuro-dark capitalize">{agent === "codex" ? "ChatGPT" : "Claude"} {plan}</dd>
            <dt className="text-casuro-dark/50">Limit</dt><dd className="text-casuro-dark">{w.label} · {w.note}</dd>
            <dt className="text-casuro-dark/50">Left</dt><dd className="text-casuro-dark tabular-nums">{Math.round(left)}%</dd>
            {w.resetsAt && <><dt className="text-casuro-dark/50">Resets</dt><dd className="text-casuro-dark tabular-nums">{new Date(w.resetsAt).toLocaleString([], { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })} · in {span(remaining!)}</dd></>}
            {pace !== null && <><dt className="text-casuro-dark/50">Even pace</dt><dd className="text-casuro-dark tabular-nums">{Math.round(pace)}% left by now{ahead ? "" : " · you are using it faster"}</dd></>}
          </dl>
        </div>
      )}
    </div>
  );
}

function AgentLimits({ agent, limits }: { agent: Agent; limits: Limits }) {
  return (
    <section>
      <p className="mb-3 flex items-center gap-2 text-[14px] font-medium text-casuro-dark">
        <Mark agent={agent} size={16} />{AGENT[agent]}
        {limits.ok && limits.plan && <span className="rounded-md bg-casuro-muted px-1.5 py-0.5 text-[11px] font-medium text-casuro-dark/70 capitalize">{agent === "codex" ? "ChatGPT" : "Claude"} {limits.plan}</span>}
      </p>
      {!limits.ok ? <p className="text-[13px] text-casuro-dark/60">{limits.reason}</p> : (
        <>
          <div className="space-y-3">
            {limits.windows!.length === 0 ? <p className="text-[13px] text-casuro-dark/60">No limit is being counted right now.</p> : limits.windows!.map((w) => <LimitCard key={w.id} w={w} plan={limits.plan ?? ""} agent={agent} />)}
          </div>
          <p className="mt-2.5 text-[12px] leading-5 text-casuro-dark/50">
            {!limits.windows!.some((w) => w.id === "session") && "No 5-hour session is running. "}
            {agent === "codex"
              ? `As Codex last reported it, ${new Date(limits.checkedAt!).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}. It reports its limits with each reply, so this updates on your next Codex round.`
              : `Extra usage is ${limits.extra?.enabled ? "on" : "off"}.`}
          </p>
        </>
      )}
    </section>
  );
}

function LimitsView({ limits }: { limits: { claude: Limits; codex: Limits | null } | null }) {
  if (!limits) return <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="h-[86px] animate-pulse rounded-xl bg-casuro-muted" />)}</div>;
  return (
    <div className="space-y-8">
      <AgentLimits agent="claude" limits={limits.claude} />
      {limits.codex && <AgentLimits agent="codex" limits={limits.codex} />}
      <p className="text-[12px] leading-5 text-casuro-dark/50">The line on each bar is an even pace: where you would be if you used the limit steadily until it resets. These are your whole plan's limits, not only Edie's share.</p>
    </div>
  );
}

export function UsagePanel() {
  const [range, setRange] = useState<UsageRange>(() => (localStorage.getItem("usage-range") as UsageRange | null) ?? "24h");
  const [view, setView] = useState<View>(() => (localStorage.getItem("usage-view") as View | null) ?? "cost");
  const [usage, setUsage] = useState<Usage | null>(null);
  const [limits, setLimits] = useState<{ claude: Limits; codex: Limits | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const load = (fresh: boolean) => {
    setLoading(true);
    Promise.all([window.api.usage(range).then(setUsage), view === "limits" || fresh ? window.api.limits(fresh).then(setLimits) : null]).finally(() => setLoading(false));
  };
  useEffect(() => { localStorage.setItem("usage-range", range); localStorage.setItem("usage-view", view); load(false); }, [range, view]); // eslint-disable-line react-hooks/exhaustive-deps -- reload only when the period or view changes
  return (
    <div>
      <div className="mb-6 flex items-center gap-2">
        {view !== "limits" && <Seg items={RANGES} value={range} onChange={setRange} />}
        <div className="ml-auto" />
        <Seg items={VIEWS} value={view} onChange={setView} />
        <button type="button" onClick={() => load(true)} disabled={loading} title="Refresh"
          className="flex size-7 cursor-pointer items-center justify-center rounded-md text-casuro-dark/55 hover:bg-casuro-muted hover:text-casuro-dark disabled:opacity-50">
          <ArrowClockwiseIcon size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>
      {view === "limits" ? <LimitsView limits={limits} /> : usage ? <Spending usage={usage} view={view} /> : <div className="h-[220px] animate-pulse rounded-xl bg-casuro-muted" />}
    </div>
  );
}
