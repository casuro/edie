// Product usage events, after T3 Code's: a hashed random install id, small events with no
// prompts, replies, file contents, paths, board names or credentials, batched to PostHog.
// Off with DO_NOT_TRACK=1 or EDIE_TELEMETRY_ENABLED=false, and off in CI. See TELEMETRY.md.

const { app } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

// A PostHog project key only sends events in; it cannot read them, so it is safe in the source.
const KEY = process.env.EDIE_TELEMETRY_KEY || "phc_pYFkEna4Bks3RWiRZGT82nUkopituvMVgqM9DPqWMCWe";
const HOST = (process.env.EDIE_TELEMETRY_HOST || "https://us.i.posthog.com").replace(/\/+$/, "");
const BATCH = 20;
const MAX_BUFFER = 1000;
const FLUSH_EVERY_MS = 10_000;
const SEND_TIMEOUT_MS = 10_000;
const SHUTDOWN_FLUSH_MS = 1_000;
// A failed batch is tried again, with growing waits, until it has failed for this long.
const MAX_RETRY_MS = 30 * 60_000;
const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 300_000;
// These answers reject the batch itself; trying again cannot help.
const REJECTED = new Set([400, 401, 413]);
const CI_VARS = ["CI", "GITHUB_ACTIONS", "GITLAB_CI", "JENKINS_URL", "BUILDKITE", "CIRCLECI"];

/** Models Edie lists; anything else is reported as "custom". */
const MODELS = new Set(["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6-luna"]);
const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);

const truthy = (v) => v !== undefined && !["", "0", "false", "no", "off"].includes(String(v).trim().toLowerCase());
const falsy = (v) => v !== undefined && ["0", "false", "no", "off"].includes(String(v).trim().toLowerCase());

/** Whether these variables allow sending. DO_NOT_TRACK wins; CI is off unless turned on. */
function allowedBy(env) {
  if (truthy(env.DO_NOT_TRACK)) return false;
  if (falsy(env.EDIE_TELEMETRY_ENABLED)) return false;
  if (CI_VARS.some((k) => truthy(env[k])) && !truthy(env.EDIE_TELEMETRY_ENABLED)) return false;
  return true;
}

// An app opened from Finder does not see the login shell's variables, so a DO_NOT_TRACK set in
// a shell profile is read from there before anything is sent. Until then events only wait.
const consent = new Promise((resolve) => {
  if (!KEY || !allowedBy(process.env)) return resolve(false);
  if (process.platform === "win32") return resolve(true);
  // `env` reads the same in every shell (zsh, bash, fish), so no shell-specific syntax.
  const shell = process.env.SHELL || "/bin/zsh";
  execFile(shell, ["-ilc", "env"], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
    if (err) return resolve(true); // the process's own variables already allowed it
    const env = {};
    for (const line of String(stdout).split("\n")) { const i = line.indexOf("="); if (i > 0) env[line.slice(0, i)] = line.slice(i + 1); }
    resolve(allowedBy({ ...process.env, ...env }));
  });
});
let enabled = null; // null until consent is known
let userOff = false; // switched off in Settings
consent.then((v) => { enabled = v; if (!v) buffer = []; });

/** sha256 of a random id kept in the app's data folder. Never from a Claude login or account. */
function installId() {
  const file = path.join(app.getPath("userData"), "telemetry-id");
  let raw = "";
  try { raw = fs.readFileSync(file, "utf8").trim(); } catch { /* first run */ }
  if (!raw) {
    raw = crypto.randomUUID();
    try {
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, raw);
      fs.renameSync(tmp, file);
    } catch { return null; }
  }
  return crypto.createHash("sha256").update(raw).digest("hex");
}

let id;
let buffer = [];
let delivery = { failed: [], attempts: 0, firstFailedAt: 0, retryAt: 0 };
let flushing = null;
let timer = null;

const common = () => ({
  installId: id,
  $process_person_profile: false,
  edieVersion: app.getVersion(),
  channel: app.isPackaged ? "release" : "source",
  platform: process.platform,
  arch: process.arch,
  osVersion: os.release(),
});

/** Records one event. Properties must never hold prompts, replies, paths, names or other content. */
function track(event, properties = {}) {
  if (enabled === false || userOff || !KEY) return;
  if (id === undefined) id = installId();
  if (!id) return;
  buffer.push({ uuid: crypto.randomUUID(), event, properties, at: new Date().toISOString() });
  if (buffer.length > MAX_BUFFER) buffer = buffer.slice(buffer.length - MAX_BUFFER);
}

async function send(batch) {
  const body = {
    api_key: KEY,
    batch: batch.map((e) => ({ uuid: e.uuid, event: e.event, distinct_id: id, properties: { ...e.properties, ...common() }, timestamp: e.at })),
  };
  const res = await fetch(`${HOST}/batch/`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  if (!res.ok) { const err = new Error(`telemetry ${res.status}`); err.status = res.status; throw err; }
}

/** Sends what is waiting, a batch at a time; a failed batch is tried again before newer ones. */
function flush() {
  if (flushing) return flushing;
  flushing = (async () => {
    if (!(await consent) || userOff) return;
    while (true) {
      if (Date.now() < delivery.retryAt) return;
      const batch = delivery.failed.length ? delivery.failed : buffer.splice(0, BATCH);
      if (!batch.length) return;
      try {
        await send(batch);
        delivery = { failed: [], attempts: 0, firstFailedAt: 0, retryAt: 0 };
      } catch (e) {
        const now = Date.now();
        const attempts = delivery.attempts + 1;
        const firstFailedAt = delivery.attempts === 0 ? now : delivery.firstFailedAt;
        const ceiling = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (attempts - 1));
        const wait = Math.round(ceiling / 2 + (ceiling / 2) * Math.random());
        // Back off even after dropping a rejected batch, so a bad key cannot drain the queue in a loop.
        const drop = REJECTED.has(e.status) || now - firstFailedAt > MAX_RETRY_MS;
        delivery = drop ? { failed: [], attempts: 0, firstFailedAt: 0, retryAt: now + wait } : { failed: batch, attempts, firstFailedAt, retryAt: now + wait };
        return;
      }
    }
  })().finally(() => { flushing = null; });
  return flushing;
}

function start() {
  if (!KEY) return;
  timer = setInterval(() => { flush(); }, FLUSH_EVERY_MS);
  timer.unref?.();
  // Quitting waits a moment for the last events; what cannot be sent in time is dropped.
  let done = false;
  app.on("before-quit", (e) => {
    if (done || enabled !== true || (!buffer.length && !delivery.failed.length)) return;
    e.preventDefault();
    done = true;
    Promise.race([flush(), new Promise((r) => setTimeout(r, SHUTDOWN_FLUSH_MS))]).finally(() => app.quit());
  });
}

// A vendor's own model id is not personal; anything else (a custom name) is reported as "custom".
const catalogModel = (m) => (!m ? "default" : MODELS.has(m) || /^(claude|gpt)-[a-z0-9.-]{1,40}$/.test(m) ? m : "custom");
const catalogEffort = (e) => (!e ? "default" : EFFORTS.has(e) ? e : "custom");

/** What the person did between two saves of a board, as feature names. No titles, links or text. */
function boardFeatures(prev, next) {
  if (!prev || !next) return [];
  const out = [];
  const refs = (b) => new Map((b.directions || []).flatMap((d) => (d.refs || []).map((r) => [r.url, r.status || null])));
  const before = refs(prev);
  for (const [url, st] of refs(next)) {
    if (!before.has(url) || before.get(url) === st) continue;
    out.push(st === "starred" ? ["inspiration.like"] : st === "rejected" ? ["inspiration.dislike"] : ["inspiration.clear"]);
  }
  if ((prev.status || "draft") !== (next.status || "draft")) out.push([next.status === "published" ? "board.publish" : "board.unpublish"]);
  if (prev.title !== next.title && prev.title) out.push(["board.rename"]);
  const seen = new Set((prev.comments || []).map((c) => c.id));
  for (const c of next.comments || []) {
    if (seen.has(c.id) || c.by !== "you") continue;
    const node = String(c.node || "");
    out.push(["comment.add", node.startsWith("draft:") ? "preview" : node.startsWith("beat:") ? "script" : node.startsWith("ref:") ? "inspiration" : node.startsWith("direction:") ? "direction" : "storyboard"]);
  }
  const nodes = new Set((prev.nodes || []).map((n) => n.id));
  for (const n of next.nodes || []) if (!nodes.has(n.id) && ["note", "reference"].includes(n.type)) out.push(["storyboard.add", n.type]);
  for (const n of next.nodes || []) {
    const was = (prev.nodes || []).find((p) => p.id === n.id);
    if (was && (was.status || null) !== (n.status || null) && n.status) out.push([n.status === "starred" ? "clip.star" : n.status === "rejected" ? "clip.reject" : "clip.mark"]);
  }
  for (const b of next.script?.beats || []) {
    const was = (prev.script?.beats || []).find((p) => p.id === b.id);
    if (was && (was.vo !== b.vo || was.screen !== b.screen)) { out.push(["script.edit"]); break; }
  }
  return out;
}

/** Settings' own switch. Off drops anything waiting. */
function setUserOff(off) { userOff = Boolean(off); if (userOff) { buffer = []; delivery = { failed: [], attempts: 0, firstFailedAt: 0, retryAt: 0 }; } }
/** { on, locked }: locked names what forces it off outside Settings (an environment variable). */
async function state() {
  const allowed = await consent;
  return { on: Boolean(KEY) && allowed && !userOff, locked: !KEY ? "This build has no usage-data key." : !allowed ? "Turned off by DO_NOT_TRACK or EDIE_TELEMETRY_ENABLED in your shell." : null };
}

module.exports = { setUserOff, state, track, flush, start, boardFeatures, catalogModel, catalogEffort, allowedBy };
