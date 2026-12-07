// Runs Claude Code on the person's own Claude subscription, never an API key.
//
// Three guards:
// 1. Every variable that would make the CLI use an API key, a token or another
//    provider is removed from the environment the CLI starts with.
// 2. Before a run, `claude auth status` must report a claude.ai login.
// 3. During a run, the CLI's first message must report apiKeySource "none"
//    (no key in use, so the subscription login is). Anything else stops the run.

const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const STRIP = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "AWS_BEARER_TOKEN_BEDROCK",
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
];

/** An app started from Finder gets a bare PATH; add the usual install places. */
function cleanEnv() {
  const env = { ...process.env };
  for (const k of STRIP) delete env[k];
  const extra = ["/opt/homebrew/bin", "/usr/local/bin", path.join(os.homedir(), ".local/bin"), path.join(os.homedir(), ".bun/bin"), path.join(os.homedir(), ".claude/local")];
  env.PATH = [...extra, env.PATH || ""].join(":");
  return env;
}

function findClaude() {
  const env = cleanEnv();
  for (const dir of env.PATH.split(":")) {
    const p = path.join(dir, "claude");
    if (dir && fs.existsSync(p)) return p;
  }
  return null;
}

/** { ok, plan, email, reason } */
function authStatus() {
  return new Promise((resolve) => {
    const bin = findClaude();
    if (!bin) return resolve({ ok: false, reason: "The claude command was not found. Install Claude Code and sign in with `claude` once." });
    execFile(bin, ["auth", "status"], { env: cleanEnv(), timeout: 20000 }, (err, stdout) => {
      let s;
      try { s = JSON.parse(stdout); } catch { return resolve({ ok: false, reason: "Could not read `claude auth status`." }); }
      if (!s.loggedIn) return resolve({ ok: false, reason: "Not signed in. Run `claude` in a terminal and sign in with your Claude account." });
      if (s.authMethod !== "claude.ai" || s.apiProvider !== "firstParty")
        return resolve({ ok: false, reason: `Claude Code is signed in with ${s.authMethod} (${s.apiProvider}), not a Claude subscription. Run \`claude /login\` and pick your Claude account.` });
      resolve({ ok: true, plan: s.subscriptionType || "subscription", tier: s.planTier || "", email: s.email || "" });
    });
  });
}

/**
 * Runs one turn. onEvent gets { kind: "text"|"tool"|"done"|"error"|"session", ... }.
 * Returns { stop() }.
 */
function run({ cwd, prompt, system, sessionId, addDirs = [], model, effort, chrome, browser, onEvent }) {
  const bin = findClaude();
  const args = [
    "-p", prompt,
    "--output-format", "stream-json",
    "--verbose",
    // Claude Code's own "auto" mode, the one its desktop app runs in: nobody is there to approve a
    // step, so its safety check allows the ordinary ones (fetching a thumbnail, running a tool it
    // needs) and refuses the risky ones, where "acceptEdits" refused everything not listed below.
    "--permission-mode", "auto",
    "--allowedTools", "Read", "Edit", "Write", "Glob", "Grep", "Skill", "WebSearch", "WebFetch", "Task",
    "Bash(ffmpeg:*)", "Bash(ffprobe:*)", "Bash(mkdir:*)", "Bash(ls:*)", "Bash(cp:*)", "Bash(python3:*)", "Bash(node:*)", "Bash(uvx:*)",
    "--append-system-prompt", system,
  ];
  // Edie's own browser, the usual way Claude sees things: a helper Claude starts, which asks the app.
  if (browser) { args.push("--mcp-config", JSON.stringify({ mcpServers: { edie: { command: browser.command, args: browser.args, env: browser.env } } })); args.splice(args.indexOf("--append-system-prompt"), 0, "mcp__edie"); }
  // With the person's say-so (Settings), Claude may use their Chrome through the Claude in Chrome
  // extension: to watch a reference video, step through its frames, and look at the page it made.
  if (chrome) { args.push("--chrome"); args.splice(args.indexOf("--append-system-prompt"), 0, "mcp__claude-in-chrome"); }
  // The research helpers Claude can send out side by side (Agent Lanes draw them in the chat).
  args.push("--agents", JSON.stringify(SCOUTS));
  for (const d of addDirs) args.push("--add-dir", d);
  if (model) args.push("--model", model);
  if (effort) args.push("--effort", effort);
  if (sessionId) args.push("--resume", sessionId);

  const child = spawn(bin, args, { cwd, env: cleanEnv(), stdio: ["ignore", "pipe", "pipe"] });
  let buf = "", checked = false, stopped = false, stderr = "";
  const stop = (why) => {
    if (stopped) return;
    stopped = true;
    if (why) onEvent({ kind: "error", text: why });
    child.kill("SIGTERM");
  };

  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.type === "system" && m.subtype === "init") {
        checked = true;
        if (m.apiKeySource !== "none") return stop(`Stopped: this run would use an API key (${m.apiKeySource}), not your subscription.`);
        onEvent({ kind: "session", sessionId: m.session_id, model: m.model });
      } else if (!checked && m.type !== "system") {
        // Hook notices (system messages) may come before init; anything else may not.
        return stop("Stopped: Claude did not confirm how it is signed in.");
      } else if (!checked) {
        continue;
      } else if (m.type === "assistant") {
        // `parent` is the helper a step belongs to (the Task call that started it); none for Claude itself.
        const parent = m.parent_tool_use_id || undefined;
        for (const c of m.message?.content || []) {
          if (c.type === "text" && c.text.trim()) onEvent({ kind: "text", text: c.text.trim(), parent, at: Date.now() });
          if (c.type === "tool_use") onEvent({ kind: "tool", text: describeTool(c), tool: c.name, id: c.id, parent, at: Date.now(),
            ...(c.name === "Task" || c.name === "Agent" ? { tool: "Task", agent: c.input?.subagent_type, task: c.input?.description || c.input?.prompt?.slice(0, 80) } : {}) });
        }
      } else if (m.type === "user") {
        // A helper finished when the result of its Task call comes back.
        for (const c of m.message?.content || []) {
          if (c.type === "tool_result") onEvent({ kind: "done-step", id: c.tool_use_id, parent: m.parent_tool_use_id || undefined, at: Date.now() });
        }
      } else if (m.type === "result") {
        const u = m.usage || {};
        // Per model, as Claude Code reports it: helpers run on their own model, so one round can use several.
        const models = Object.fromEntries(Object.entries(m.modelUsage || {}).map(([id, x]) => [id, { input: x.inputTokens || 0, output: x.outputTokens || 0, cacheRead: x.cacheReadInputTokens || 0, cacheWrite: x.cacheCreationInputTokens || 0, cost: x.costUSD || 0 }]));
        onEvent({ kind: "done", ok: !m.is_error, text: m.is_error ? String(m.result || m.subtype) : "", sessionId: m.session_id,
          usage: { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, turns: m.num_turns || 0, cost: m.total_cost_usd || 0, models } });
      }
    }
  });
  child.stderr.on("data", (c) => { stderr += c; });
  child.on("close", (code) => {
    if (!stopped && code !== 0) onEvent({ kind: "error", text: stderr.trim().split("\n").slice(-3).join("\n") || `claude exited with ${code}` });
    onEvent({ kind: "closed" });
  });
  return { stop: () => stop("Stopped.") };
}

/**
 * The plan's own limits, asked of Claude Code with a control request and no prompt, so it uses nothing.
 * { ok, plan, windows: [{ id, label, percent, resetsAt }], extra: { enabled, percent } | null, checkedAt }
 */
let limitsCache = null;
function usageLimits(fresh) {
  if (!fresh && limitsCache && Date.now() - limitsCache.at < 60_000) return Promise.resolve(limitsCache.value);
  return new Promise((resolve) => {
    const bin = findClaude();
    if (!bin) return resolve({ ok: false, reason: "The claude command was not found." });
    const child = spawn(bin, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], { env: cleanEnv(), cwd: os.tmpdir(), stdio: ["pipe", "pipe", "ignore"] });
    let buf = "", done = false;
    const finish = (value) => { if (done) return; done = true; clearTimeout(timer); child.kill("SIGTERM"); if (value.ok) limitsCache = { at: Date.now(), value }; resolve(value); };
    const timer = setTimeout(() => finish({ ok: false, reason: "Claude Code did not answer in time." }), 20_000);
    child.on("error", () => finish({ ok: false, reason: "Claude Code could not be started." }));
    child.on("close", () => finish({ ok: false, reason: "Claude Code closed before answering." }));
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      const lines = buf.split("\n"); buf = lines.pop();
      for (const line of lines) {
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.type !== "control_response") continue;
        const r = m.response?.response ?? m.response ?? {};
        if (m.response?.subtype === "error" || !r.rate_limits_available || !r.rate_limits) return finish({ ok: false, reason: "This sign-in has no plan limits to show." });
        const rl = r.rate_limits, windows = [];
        if (rl.five_hour && typeof rl.five_hour.utilization === "number") windows.push({ id: "session", label: "Session", note: "5-hour window", percent: rl.five_hour.utilization, resetsAt: rl.five_hour.resets_at || null });
        for (const l of rl.limits || []) {
          if (l.group !== "weekly" || typeof l.percent !== "number") continue;
          const scope = l.scope?.model?.display_name;
          windows.push({ id: scope ? `weekly-${scope}` : "weekly", label: scope ? `Weekly · ${scope}` : "Weekly", note: scope ? `${scope} only` : "All models", percent: l.percent_precise ?? l.percent, resetsAt: l.resets_at || null });
        }
        if (!windows.some((w) => w.id === "weekly") && rl.seven_day && typeof rl.seven_day.utilization === "number") windows.push({ id: "weekly", label: "Weekly", note: "All models", percent: rl.seven_day.utilization, resetsAt: rl.seven_day.resets_at || null });
        const ex = rl.extra_usage;
        finish({ ok: true, plan: r.subscription_type || "", windows, extra: ex?.is_enabled ? { enabled: true, percent: typeof ex.utilization === "number" ? ex.utilization : null } : { enabled: false, percent: null }, checkedAt: new Date().toISOString() });
      }
    });
    child.stdin.write(JSON.stringify({ type: "control_request", request_id: "edie-usage", request: { subtype: "get_usage" } }) + "\n");
  });
}

/**
 * The models this plan offers, as Claude Code itself lists them (an `initialize` control request, no
 * prompt). [{ id, name, description, efforts }] by full model id; aliases of one model are listed once.
 */
let modelsCache = null;
function models() {
  if (modelsCache && Date.now() - modelsCache.at < 600_000) return Promise.resolve(modelsCache.value);
  return new Promise((resolve) => {
    const bin = findClaude();
    if (!bin) return resolve([]);
    const child = spawn(bin, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], { env: cleanEnv(), cwd: os.tmpdir(), stdio: ["pipe", "pipe", "ignore"] });
    let buf = "", done = false;
    const finish = (value) => { if (done) return; done = true; clearTimeout(timer); child.kill("SIGTERM"); if (value.length) modelsCache = { at: Date.now(), value }; resolve(value); };
    const timer = setTimeout(() => finish([]), 20_000);
    child.on("error", () => finish([]));
    child.on("close", () => finish([]));
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      const lines = buf.split("\n"); buf = lines.pop();
      for (const line of lines) {
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.type !== "control_response") continue;
        const list = (m.response?.response ?? m.response ?? {}).models;
        if (!Array.isArray(list)) return finish([]);
        const seen = new Set(), out = [];
        for (const x of list) {
          const id = x.resolvedModel || x.value;
          if (!id || x.value === "default" || seen.has(id)) continue; // "default" is another name for one below
          seen.add(id);
          out.push({ id, name: `Claude ${x.displayName || id}`, description: x.description || "", efforts: x.supportsEffort ? x.supportedEffortLevels || [] : [] });
        }
        finish(out);
      }
    });
    child.stdin.write(JSON.stringify({ type: "control_request", request_id: "edie-models", request: { subtype: "initialize" } }) + "\n");
  });
}

/** Scouts Claude sends out in parallel to find work worth learning from. Fast, read-only. */
const SCOUTS = {
  "inspiration-scout": {
    description: "Searches the web for reference videos, motion styles and visual work for a video brief, and reports the best few with links and what to take from each. Send several at once, each with a different angle.",
    prompt:
      "You research inspiration for a short video. Use web search and page fetches to find real, recent, high-quality examples: launch films, product videos, motion-design reels, studio work. " +
      "For each pick give: title, the page URL, a thumbnail image URL if the page has one (og:image, or https://i.ytimg.com/vi/<id>/hqdefault.jpg for YouTube), the source (YouTube, Vimeo, Behance, a studio site...), and one line on what to take from it (pacing, hook, type, colour, structure). " +
      "Return 4 to 6 picks, no more, as a plain list. Do not download files or write anything.",
    tools: ["WebSearch", "WebFetch"],
    model: "sonnet",
  },
};

function describeTool(c) {
  const i = c.input || {};
  // Edie's browser: what the agent looked at.
  if (c.name.startsWith("mcp__edie__")) return describeBrowser(c.name.slice("mcp__edie__".length), i);
  switch (c.name) {
    case "Bash": return `Ran ${String(i.description || i.command || "").slice(0, 90)}`;
    case "Edit": case "Write": return `Edited ${path.basename(i.file_path || "")}`;
    case "Read": return `Read ${path.basename(i.file_path || "")}`;
    case "WebSearch": return `Searched "${i.query}"`;
    case "WebFetch": return `Opened ${i.url}`;
    case "Skill": return `Loaded skill ${i.skill}`;
    case "Monitor": return "Waiting for the scouts";
    case "TodoWrite": return "Planning";
    case "Agent": case "Task": return `Sent ${i.subagent_type === "inspiration-scout" ? "a scout" : "a helper"}: ${i.description || ""}`;
    default: return c.name;
  }
}

/** One line for a use of Edie's browser, shared with the Codex runner. */
function describeBrowser(tool, i = {}) {
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return String(u || "").split("/").pop() || "a page"; } };
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  switch (tool) {
    case "open": return `Opened ${host(i.url)}`;
    case "video_frames": { const t = (i.times || []).map(Number).filter((n) => n >= 0); return t.length ? `Watched ${clock(Math.min(...t))}${t.length > 1 ? ` to ${clock(Math.max(...t))}` : ""}` : "Looked at the video"; }
    case "screenshot": return "Looked at the page";
    case "read": return "Read the page";
    case "scroll": return "Scrolled the page";
    case "click": return "Clicked on the page";
    default: return "Used the browser";
  }
}

module.exports = { describeBrowser, authStatus, run, usageLimits, models };
