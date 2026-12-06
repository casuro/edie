// Turns a round's recorded steps into Agent Lanes: one lane for Claude, one per helper it sent
// (a Task call), each step a bar from when it started to when the next one in its lane did.

import type { AgentLane, AgentStep, ToolKind } from "@/components/kokonutui/ai-agent-lanes";
import type { Round } from "./types";

const KIND: Record<string, ToolKind> = {
  WebSearch: "search", WebFetch: "read", Read: "read", Glob: "read", Grep: "read",
  Write: "write", Edit: "write", Bash: "act", Task: "act", Skill: "read",
};

/** null when Claude sent no helpers this round: there is nothing side by side to draw. */
export function lanesOf(r: Round, live: boolean, now: number): { lanes: AgentLane[]; liveNow?: number } | null {
  const tasks = r.events.filter((e) => e.kind === "tool" && e.tool === "Task" && e.id);
  if (!tasks.length) return null;
  const t0 = new Date(r.at).getTime();
  const sec = (ms?: number) => Math.max(0, ((ms ?? t0) - t0) / 1000);
  const endAt = live ? sec(now) : r.end ? sec(new Date(r.end).getTime()) : Math.max(...r.events.map((e) => sec(e.at)));

  const stepsFor = (evs: typeof r.events, stop: number): AgentStep[] =>
    evs.map((e, i) => {
      const start = sec(e.at);
      const end = Math.max(start + 0.4, Math.min(stop, i + 1 < evs.length ? sec(evs[i + 1].at) : stop));
      return { tool: e.kind === "text" ? "think" : KIND[e.tool ?? ""] ?? "act", label: e.text.slice(0, 90), start, end };
    });

  const lead = r.events.filter((e) => !e.parent && (e.kind === "tool" || e.kind === "text"));
  const lanes: AgentLane[] = [{ id: "lead", name: "Claude", steps: stepsFor(lead, endAt), running: live }];
  // Helpers run in the background: their Task call returns at once, so a lane is timed by its own
  // steps, each from when it started to when the next did. A lane is running while steps keep coming.
  tasks.forEach((t, i) => {
    const own = r.events.filter((e) => e.parent === t.id && (e.kind === "tool" || e.kind === "text"));
    const last = own.length ? sec(own[own.length - 1].at) : sec(t.at);
    const running = live && endAt - last < 25;
    const steps = stepsFor(own.length ? own : [t], running ? endAt : Math.min(endAt, last + 3));
    lanes.push({ id: t.id!, name: t.task ? t.task.slice(0, 40) : `Scout ${i + 1}`, steps, running });
  });
  return { lanes, liveNow: live ? sec(now) : undefined };
}
