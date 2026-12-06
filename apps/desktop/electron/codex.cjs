// Runs Codex on the person's own ChatGPT plan, never an API key: the Codex side of what claude.cjs does.
//
// Three guards, as for Claude:
// 1. Every variable that would make Codex use an API key or another endpoint is removed from its environment.
// 2. Before a run, `codex login status` must report a ChatGPT login.
// 3. The run itself is told to accept only a ChatGPT login (forced_login_method), so a key cannot be used.

const { spawn, execFile, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const STRIP = ["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL", "OPENAI_ORG_ID", "OPENAI_ORGANIZATION", "AZURE_OPENAI_API_KEY"];

/** Where `codex` may be: the usual places, Node version managers, then the login shell's own answer. */
let found; // undefined: not looked yet
function findCodex() {
  if (found !== undefined && (found === null || fs.existsSync(found))) return found;
  const home = os.homedir();
  const versions = (root, tail) => { try { return fs.readdirSync(root).sort().reverse().map((v) => path.join(root, v, tail)); } catch { return []; } };
  const dirs = [
    "/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".local/bin"), path.join(home, ".bun/bin"), path.join(home, ".volta/bin"), path.join(home, ".npm-global/bin"),
    ...versions(path.join(home, ".local/share/fnm/node-versions"), "installation/bin"),
    ...versions(path.join(home, ".nvm/versions/node"), "bin"),
    ...(process.env.PATH || "").split(":"),
  ];
  for (const d of dirs) { const p = path.join(d, "codex"); if (d && fs.existsSync(p)) return (found = p); }
  try {
    const p = execFileSync(process.env.SHELL || "/bin/zsh", ["-ilc", "command -v codex"], { timeout: 5000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n").pop();
    if (p && fs.existsSync(p)) return (found = p);
  } catch { /* no login shell answer */ }
  return (found = null);
}

/** Codex is a Node script: its own folder (which holds `node` under a version manager) goes first on the PATH. */
function cleanEnv(bin) {
  const env = { ...process.env };
  for (const k of STRIP) delete env[k];
  env.PATH = [path.dirname(bin), "/opt/homebrew/bin", "/usr/local/bin", env.PATH || ""].join(":");
  return env;
}

/** The sign-in kind from ~/.codex/auth.json. The tokens in that file are never read out. */
function loginKind() {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".codex", "auth.json"), "utf8"));
    return a.auth_mode || (a.tokens ? "chatgpt" : a.OPENAI_API_KEY ? "apikey" : null);
  } catch { return null; }
}

/** { installed, signedIn, plan: "chatgpt" | "apikey" | null } for Settings; no process is started. */
function status() {
  const mode = loginKind();
  return { installed: Boolean(findCodex()), signedIn: Boolean(mode), plan: mode };
}

/** { ok, plan, reason }: ready only with the command installed and a ChatGPT login. */
function authStatus() {
  return new Promise((resolve) => {
    const bin = findCodex();
    if (!bin) return resolve({ ok: false, reason: "The codex command was not found. Install it with `npm install -g @openai/codex`, then run `codex login`." });
    execFile(bin, ["login", "status"], { env: cleanEnv(bin), timeout: 20000 }, (_err, stdout, stderr) => {
      const said = `${stdout}${stderr}`;
      if (/ChatGPT/i.test(said) && loginKind() === "chatgpt") return resolve({ ok: true, plan: "ChatGPT" });
      if (/api key/i.test(said) || loginKind() === "apikey") return resolve({ ok: false, reason: "Codex is signed in with an API key, not a ChatGPT plan. Run `codex logout`, then `codex login` and pick your ChatGPT account." });
      resolve({ ok: false, reason: "Codex is not signed in. Run `codex login` in a terminal and pick your ChatGPT account." });
    });
  });
}

/** The models this plan offers, from Codex's own catalogue. [{ id, name, description, efforts, defaultEffort }] */
let modelsCache = null;
function models() {
  if (modelsCache && Date.now() - modelsCache.at < 600_000) return Promise.resolve(modelsCache.value);
  return new Promise((resolve) => {
    const bin = findCodex();
    if (!bin) return resolve([]);
    execFile(bin, ["debug", "models"], { env: cleanEnv(bin), timeout: 20000, maxBuffer: 16 * 1024 * 1024 }, (_err, stdout) => {
      let list = [];
      try { const d = JSON.parse(stdout); list = Array.isArray(d) ? d : d.models || []; } catch { return resolve([]); }
      const value = list.filter((m) => m.slug && (m.visibility || "list") === "list").map((m) => ({
        id: m.slug, name: String(m.display_name || m.slug).replace(/-/g, " "), description: m.description || "",
        efforts: (m.supported_reasoning_levels || []).map((r) => r.effort).filter(Boolean), defaultEffort: m.default_reasoning_level || null,
      }));
      if (value.length) modelsCache = { at: Date.now(), value };
      resolve(value);
    });
  });
}

// Codex keeps one log per session under ~/.codex/sessions/YYYY/MM/DD. Each records the folder it ran
// in, the model of each turn, running token totals, and the plan's limits as they stood at that moment.
const SESSIONS = () => path.join(os.homedir(), ".codex", "sessions");
const scanned = new Map(); // log -> { key, cwd, rows, limits }
function readLog(file) {
  const st = fs.statSync(file), key = `${st.mtimeMs}:${st.size}`, hit = scanned.get(file);
  if (hit && hit.key === key) return hit;
  const out = { key, cwd: null, rows: [], limits: null };
  let model = "codex", prev = { input: 0, cached: 0, write: 0, output: 0 };
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    const kind = line.includes('"session_meta"') ? "meta" : line.includes('"turn_context"') ? "turn" : line.includes('"token_count"') ? "tokens" : null;
    if (!kind) continue; // the long lines (messages, instructions) are never parsed
    let m; try { m = JSON.parse(line); } catch { continue; }
    const p = m.payload || {};
    if (m.type === "session_meta") out.cwd = p.cwd || null;
    else if (m.type === "turn_context" && p.model) model = p.model;
    else if (p.type === "token_count") {
      const t = p.info?.total_token_usage, at = Date.parse(m.timestamp) || st.mtimeMs;
      if (t) {
        // Totals only grow; what one call used is the step up from the last total.
        const now = { input: t.input_tokens || 0, cached: t.cached_input_tokens || 0, write: t.cache_write_input_tokens || 0, output: t.output_tokens || 0 };
        const d = { input: now.input - prev.input, cached: now.cached - prev.cached, write: now.write - prev.write, output: now.output - prev.output };
        if (d.input > 0 || d.output > 0) out.rows.push({ at, model, input: Math.max(0, d.input - d.cached), cacheRead: Math.max(0, d.cached), cacheWrite: Math.max(0, d.write), output: Math.max(0, d.output) });
        prev = now;
      }
      if (p.rate_limits) out.limits = { at, ...p.rate_limits };
    }
  }
  scanned.set(file, out);
  return out;
}
/** Every session log from `from` (ms) on, newest day first. */
function logsSince(from) {
  const out = [], root = SESSIONS(), day = (t) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "/");
  const first = day(from - 86400000); // a day of slack for time zones
  const walk = (dir, depth) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 3) { const rel = path.relative(root, p); if (rel.length < 10 || rel >= first) walk(p, depth + 1); }
      else if (e.name.startsWith("rollout-") && e.name.endsWith(".jsonl")) out.push(p);
    }
  };
  walk(root, 0);
  return out;
}
/** Token rows of the Codex sessions that ran in one of these folders, since `from`. */
function usageRows(dirs, from) {
  const want = new Set(dirs), rows = [];
  for (const file of logsSince(from)) { let log; try { log = readLog(file); } catch { continue; } if (log.cwd && want.has(log.cwd)) for (const r of log.rows) if (r.at >= from) rows.push(r); }
  return rows;
}
/**
 * The ChatGPT plan's limits as Codex last reported them (it reports them with every reply, so they are
 * as fresh as the last Codex round on this Mac, in Edie or not). Asking again would cost a model call.
 */
function usageLimits() {
  let best = null;
  for (const file of logsSince(Date.now() - 8 * 86400000)) { let log; try { log = readLog(file); } catch { continue; } if (log.limits && (!best || log.limits.at > best.at)) best = log.limits; }
  if (!best) return { ok: false, reason: "Codex has not run on this Mac in the last week, so it has reported no limits yet." };
  const win = (w, id, label, note) => (w && typeof w.used_percent === "number" ? [{ id, label, note, percent: w.used_percent, resetsAt: w.resets_at ? new Date(w.resets_at * 1000).toISOString() : null, minutes: w.window_minutes || null }] : []);
  // A window that has already reset is back to full.
  const windows = [...win(best.primary, "session", "Session", "5-hour window"), ...win(best.secondary, "weekly", "Weekly", "All models")]
    .map((w) => (w.resetsAt && Date.parse(w.resetsAt) < Date.now() ? { ...w, percent: 0, resetsAt: null } : w));
  return { ok: true, plan: best.plan_type || "", windows, extra: { enabled: Boolean(best.credits?.has_credits), percent: null }, checkedAt: new Date(best.at).toISOString() };
}

const toml = (v) => JSON.stringify(String(v)); // a TOML basic string

/**
 * Runs one turn. onEvent gets the same events claude.cjs sends:
 * { kind: "session" | "text" | "tool" | "done-step" | "done" | "error" | "closed", ... }. Returns { stop() }.
 */
function run({ cwd, prompt, system, sessionId, model, effort, onEvent }) {
  const bin = findCodex();
  const config = [
    'forced_login_method="chatgpt"', // guard 3: a key cannot stand in for the plan
    'approval_policy="never"',       // nobody is there to approve; the sandbox is the limit
    'sandbox_mode="workspace-write"', // writes only inside the board folder
    "sandbox_workspace_write.network_access=true", // reference pages and thumbnails
    'web_search="live"',
    ...(model ? [`model=${toml(model)}`] : []),
    ...(effort ? [`model_reasoning_effort=${toml(effort)}`] : []),
  ];
  const args = ["exec", ...(sessionId ? ["resume"] : []), "--json", "--skip-git-repo-check", ...config.flatMap((c) => ["-c", c]), ...(sessionId ? [sessionId] : []), "-"];
  // A new session is given Edie's instructions with its first message; a resumed one already has them.
  const input = sessionId ? prompt : `${system}\n\nYou have no helper agents here. Where the instructions tell you to send inspiration scouts, do that research yourself with web search, and keep to 6 to 8 references in all.\n\n---\n\n${prompt}`;

  const child = spawn(bin, args, { cwd, env: cleanEnv(bin), stdio: ["pipe", "pipe", "pipe"] });
  child.stdin.end(input);
  let buf = "", stopped = false, stderr = "", finished = false;
  const stop = (why) => { if (stopped) return; stopped = true; if (why) onEvent({ kind: "error", text: why }); child.kill("SIGTERM"); };

  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      const it = m.item;
      if (m.type === "thread.started") onEvent({ kind: "session", sessionId: m.thread_id, model });
      else if (m.type === "item.started" && it && describe(it)) onEvent({ kind: "tool", text: describe(it), tool: toolOf(it), id: it.id, at: Date.now() });
      else if (m.type === "item.completed" && it) {
        if (it.type === "agent_message") { if (String(it.text || "").trim()) onEvent({ kind: "text", text: it.text.trim(), at: Date.now() }); }
        else if (it.type === "error") onEvent({ kind: "error", text: String(it.message || "Codex reported a problem.") });
        else if (describe(it)) {
          // Some steps arrive only finished (a file change, a search): show them, then close them.
          if (!["command_execution", "mcp_tool_call"].includes(it.type)) onEvent({ kind: "tool", text: describe(it), tool: toolOf(it), id: it.id, at: Date.now() });
          onEvent({ kind: "done-step", id: it.id, at: Date.now() });
        }
      } else if (m.type === "turn.completed") {
        finished = true;
        const u = m.usage || {}, cached = u.cached_input_tokens || 0;
        const counts = { input: Math.max(0, (u.input_tokens || 0) - cached), output: u.output_tokens || 0, cacheRead: cached, cacheWrite: u.cache_write_input_tokens || 0 };
        onEvent({ kind: "done", ok: true, text: "", usage: { ...counts, turns: 0, cost: 0, models: { [model || "codex"]: { ...counts, cost: 0 } } } });
      } else if (m.type === "turn.failed" || m.type === "error") {
        finished = true;
        onEvent({ kind: "done", ok: false, text: String(m.error?.message || m.message || "Codex could not finish this round.") });
      }
    }
  });
  child.stderr.on("data", (c) => { stderr += c; });
  child.on("close", (code) => {
    if (!stopped && !finished && code !== 0) onEvent({ kind: "error", text: stderr.trim().split("\n").filter((l) => !/^WARNING|^Reading additional input/.test(l)).slice(-3).join("\n") || `codex exited with ${code}` });
    onEvent({ kind: "closed" });
  });
  return { stop: () => stop("Stopped.") };
}

const toolOf = (it) => ({ command_execution: "Bash", file_change: "Edit", web_search: "WebSearch", mcp_tool_call: "Tool" })[it.type] || "Tool";

/** One line for a step, or null for steps the chat does not list (thinking, plans). */
function describe(it) {
  switch (it.type) {
    case "command_execution": {
      // Codex wraps every command in a login shell; show the command itself.
      const cmd = String(it.command || "").replace(/^\/bin\/(?:zsh|bash|sh) -lc (['"])([\s\S]*)\1$/, "$2");
      return `Ran ${cmd.replace(/\s+/g, " ").slice(0, 90)}`;
    }
    case "file_change": {
      const files = (it.changes || []).map((c) => path.basename(c.path || "")).filter(Boolean);
      return files.length ? `Edited ${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more` : ""}` : "Edited files";
    }
    case "web_search": return it.query ? `Searched "${it.query}"` : "Searched the web";
    case "mcp_tool_call": return `Used ${it.tool || it.server || "a tool"}`;
    default: return null;
  }
}

module.exports = { status, authStatus, run, models, usageRows, usageLimits };
