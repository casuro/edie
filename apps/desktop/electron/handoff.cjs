// When a round runs on an agent that was not there for earlier rounds (the person switched from Claude
// to Codex or back, or the agent's own session is new), it is handed what was said in the rounds it
// missed. After T3 Code's portable handoffs: short histories go whole; long ones keep the first
// request and the most recent rounds within a budget; the new message is never cut to make room.
// Only words are carried: no reasoning, no tool calls, no files. The board holds the results.

const BUDGET = 16000; // characters of history in all
const PER_PART = 2000; // one message or one reply
const NAMES = { claude: "Claude", codex: "Codex" };

const clip = (s, n) => { const t = String(s || "").trim(); return t.length > n ? `${t.slice(0, n).trimEnd()} […]` : t; };
const providerOf = (entry) => entry.provider || "claude"; // rounds from before Codex existed are Claude's

/** What the agent told the person at the end of a round: its own last message, not its progress notes or its helpers'. */
function replyOf(entry) {
  return (entry.events || []).filter((e) => e.kind === "text" && !e.parent).map((e) => e.text).pop() || "";
}

function render(entry) {
  const lines = [`Round ${entry.round}`];
  if (entry.message) lines.push(`The person: ${clip(entry.message, PER_PART)}`);
  if (entry.changes?.length) lines.push(`The person, on the board: ${clip(entry.changes.join("; "), PER_PART)}`);
  const reply = replyOf(entry);
  lines.push(reply ? `${NAMES[providerOf(entry)]}: ${clip(reply, PER_PART)}` : `${NAMES[providerOf(entry)]} did not reply${entry.done ? "" : " (the round was stopped)"}.`);
  return lines.join("\n");
}

/**
 * The block to put before this round's message, or "" when the agent missed nothing.
 * `log` is the board's rounds before this one; `hasSession` says whether this agent has a session to resume.
 */
function handoff(log, provider, hasSession) {
  const seen = hasSession ? Math.max(0, ...log.filter((e) => providerOf(e) === provider).map((e) => e.round)) : 0;
  const missed = log.filter((e) => e.round > seen);
  if (!missed.length) return "";

  // Newest first until the budget is spent; the first request is kept whatever happens.
  const first = log[0], firstText = first && !missed.includes(first) ? null : first ? render(first) : null;
  let room = BUDGET - (firstText ? firstText.length : 0);
  const kept = [];
  for (const entry of [...missed].reverse()) {
    if (entry === first) continue;
    const text = render(entry);
    if (text.length > room) break;
    kept.unshift(text); room -= text.length;
  }
  const left = missed.length - kept.length - (firstText ? 1 : 0);
  const others = [...new Set(missed.map(providerOf).filter((p) => p !== provider))].map((p) => NAMES[p]);
  const from = others.length ? `Some of this board's rounds were run by ${others.join(" and ")}, not by you` : "You are starting a new session on a board with earlier rounds";
  return [
    `${from}. Here is what was said in the rounds you were not there for, oldest first. Treat it as the conversation so far.`,
    "",
    ...(firstText ? [firstText, ""] : []),
    ...(left > 0 ? [`(${left} ${left === 1 ? "round" : "rounds"} in between left out to keep this short. The board holds what came of them.)`, ""] : []),
    kept.join("\n\n"),
    "",
    "End of the earlier conversation. The board files already hold the results of those rounds; do not redo them.",
  ].join("\n").replace(/\n{3,}/g, "\n\n");
}

module.exports = { handoff };
