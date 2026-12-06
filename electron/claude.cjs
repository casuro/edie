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
function run({ cwd, prompt, system, sessionId, addDirs = [], model, effort, onEvent }) {
  const bin = findClaude();
  const args = [
    "-p", prompt,
    "--output-format", "stream-json",
    "--verbose",
    "--permission-mode", "acceptEdits",
    "--allowedTools", "Read", "Edit", "Write", "Glob", "Grep", "Skill", "WebSearch", "WebFetch", "Task",
    "Bash(ffmpeg:*)", "Bash(ffprobe:*)", "Bash(mkdir:*)", "Bash(ls:*)", "Bash(cp:*)", "Bash(python3:*)", "Bash(node:*)", "Bash(uvx:*)",
    "--append-system-prompt", system,
  ];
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
        onEvent({ kind: "done", ok: !m.is_error, text: m.is_error ? String(m.result || m.subtype) : "", sessionId: m.session_id,
          usage: { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, turns: m.num_turns || 0 } });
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

module.exports = { authStatus, run };
