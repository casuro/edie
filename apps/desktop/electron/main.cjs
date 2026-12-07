const { app, BrowserWindow, ipcMain, dialog, protocol, shell, nativeTheme } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const claude = require("./claude.cjs");
const telemetry = require("./telemetry.cjs");
const codex = require("./codex.cjs");
const { handoff } = require("./handoff.cjs");
const browser = require("./browser.cjs");
const updater = require("./updater.cjs");
let browserDoor = null; // how an agent starts the helper that reaches Edie's browser

// media://f/<encoded path inside the open project> serves the project's own files, with ranges for video.
protocol.registerSchemesAsPrivileged([{ scheme: "media", privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);

// Settings from the app's earlier names move to the current one, once.
{
  const now = app.getPath("userData");
  const old = ["Storyboard Studio", "claude-board"].map((n) => path.join(app.getPath("appData"), n)).find((d) => d !== now && fs.existsSync(d));
  if (old && !fs.existsSync(now)) fs.cpSync(old, now, { recursive: true });
}
const STATE = () => path.join(app.getPath("userData"), "state.json");
const SYSTEM = fs.readFileSync(path.join(__dirname, "system.md"), "utf8");
// A style is a folder like a board's, holding one index.html the agent writes; it has its own instructions.
const STYLE_SYSTEM = fs.readFileSync(path.join(__dirname, "style.md"), "utf8");
// What the agent is told about seeing things. Edie's own browser is the usual way; the person's Chrome
// is an extra they can allow (Claude only), for pages that need their login.
const SEE = "\n\n## Seeing things\n\nYou have a browser of Edie's own (the edie tools: open, screenshot, read, video_frames, scroll, click). It is signed out and separate from the person's browser. Use it whenever the work depends on looking:\n\n- A video or page they link: open it, then use video_frames to see moments of it. Sample widely first to find what matters, then ask for moments a fraction of a second apart to study one animation: its layout, type, colour, and how it moves from frame to frame.\n- A page you wrote: open the file (for example index.html) and look at the screenshot before you answer. Fix what looks wrong, then look again.\n\nNever use it to sign in, buy, post or submit anything. If it cannot show something (a login wall, a blocked video), say so plainly.";
const SEE_HELD = " The person can take the browser over themselves, for a sign-in or a check a site asks of a human; a call you make meanwhile waits for them. If a page asks for that, tell them to press Take over in the chat.";
const SEE_CHROME = " You may also use the person's own Chrome (the claude-in-chrome tools), but only for a page that needs their login and that Edie's browser could not show: open a new tab, close it after, and leave their other tabs alone.";
const isStyle = (dir) => readJSON(path.join(dir, "board.json"), {}).kind === "style";
const MIME = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".html": "text/html; charset=utf-8" };

let win = null;
let project = null; // absolute folder
let lastWritten = ""; // what we last wrote, so the watcher ignores our own saves
let job = null;
let themeSet = false;
let watchedHtml = null;
let savedBoard = null; // the board as last saved, to tell what the person did (as feature names only)

const boardPath = () => path.join(project, "board.json");
const metaDir = () => path.join(project, ".board");
const readJSON = (p, d) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
const loadState = () => readJSON(STATE(), {});
const saveState = (s) => fs.writeFileSync(STATE(), JSON.stringify({ ...loadState(), ...s }, null, 2));
const send = (ch, v) => win && !win.isDestroyed() && win.webContents.send(ch, v);

function emptyBoard(name) {
  return { title: name, brief: "", sources: [], nodes: [], edges: [], comments: [] };
}

function openProject(dir) {
  project = dir;
  fs.mkdirSync(metaDir(), { recursive: true });
  if (!isStyle(dir)) for (const d of ["samples", "refs", "renders"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  if (!fs.existsSync(boardPath())) fs.writeFileSync(boardPath(), JSON.stringify(emptyBoard(path.basename(dir)), null, 2));
  const recent = [{ dir, at: new Date().toISOString() }, ...(loadState().recent || []).filter((r) => r.dir !== dir)].slice(0, 30);
  saveState({ project: dir, recent });
  fs.unwatchFile(boardPath());
  fs.watchFile(boardPath(), { interval: 400 }, () => {
    const text = fs.readFileSync(boardPath(), "utf8");
    if (text === lastWritten) return;
    try { send("board", JSON.parse(text)); } catch { /* mid-write; the next save will land */ }
  });
  // A style's page is redrawn in its preview whenever the agent saves it.
  if (watchedHtml) fs.unwatchFile(watchedHtml);
  watchedHtml = isStyle(dir) ? path.join(dir, "index.html") : null;
  if (watchedHtml) fs.watchFile(watchedHtml, { interval: 400 }, (cur) => send("styleSaved", cur.mtimeMs));
  win?.setTitle(`${path.basename(dir)} - Edie`);
  watchDrafts();
  savedBoard = readJSON(boardPath(), null);
  return { dir, board: readJSON(boardPath(), emptyBoard(path.basename(dir))), meta: readJSON(path.join(metaDir(), "meta.json"), { round: 0, log: [] }) };
}

/** Full renders in renders/, newest first: the Drafts tab. */
function listDrafts() {
  if (!project) return [];
  const dir = path.join(project, "renders");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => /\.(mp4|mov|m4v|webm)$/i.test(f))
    .map((f) => { const full = path.join(dir, f); const st = fs.statSync(full); return { path: `renders/${f}`, name: f, size: st.size, at: st.mtime.toISOString(), full: full.replace(require("node:os").homedir(), "~") }; })
    .sort((a, b) => b.at.localeCompare(a.at));
}
let draftsWatch = null;
function watchDrafts() {
  draftsWatch?.close();
  const dir = path.join(project, "renders");
  fs.mkdirSync(dir, { recursive: true });
  let t = null;
  draftsWatch = fs.watch(dir, () => { clearTimeout(t); t = setTimeout(() => send("drafts", listDrafts()), 800); });
}

/** What the person did since the last turn, in plain lines for the prompt. */
function changesSince(prev, cur) {
  const lines = [];
  const pn = new Map((prev?.nodes || []).map((n) => [n.id, n]));
  const cn = new Map(cur.nodes.map((n) => [n.id, n]));
  const label = (n) => `${n.kind} ${n.id} "${n.title || (n.body || "").slice(0, 40)}"`;
  for (const n of cur.nodes) {
    const p = pn.get(n.id);
    if (!p) { if (n.by === "you") lines.push(`added ${label(n)}${n.body ? `: ${n.body}` : ""}${n.media ? ` (media ${n.media})` : ""}`); continue; }
    if ((p.status || null) !== (n.status || null)) lines.push(n.status ? `${n.status} ${label(n)}` : `cleared the mark on ${label(n)}`);
    if (n.by === "you" && (p.title !== n.title || p.body !== n.body)) lines.push(`edited ${label(n)}: ${n.body || ""}`);
    if (Math.hypot((p.x || 0) - (n.x || 0), (p.y || 0) - (n.y || 0)) > 120) lines.push(`moved ${label(n)}`);
  }
  for (const p of prev?.nodes || []) if (!cn.has(p.id)) lines.push(`deleted ${label(p)}`);
  const pe = new Set((prev?.edges || []).map((e) => e.id));
  const ce = new Set(cur.edges.map((e) => e.id));
  for (const e of cur.edges) if (!pe.has(e.id)) lines.push(`connected ${e.from} -> ${e.to}${e.label ? ` ("${e.label}")` : ""}`);
  for (const e of prev?.edges || []) if (!ce.has(e.id)) lines.push(`removed the arrow ${e.from} -> ${e.to}`);
  const pd = new Map((prev?.directions || []).map((d) => [d.id, d]));
  for (const d of cur.directions || []) {
    const was = pd.get(d.id);
    if (was && (was.status || null) !== (d.status || null)) lines.push(d.status === "starred" ? `picked the direction "${d.title}" (${d.id})` : d.status === "rejected" ? `rejected the direction "${d.title}" (${d.id})` : `cleared the mark on the direction "${d.title}"`);
  }
  const refStatus = (b) => new Map((b?.directions || []).flatMap((d) => (d.refs || []).map((r) => [r.url, { r, d }])));
  const pr = refStatus(prev);
  for (const [url, { r, d }] of refStatus(cur)) {
    const was = pr.get(url);
    if (was && (was.r.status || null) !== (r.status || null))
      lines.push(r.status === "starred" ? `liked the inspiration "${r.title || url}" (${url}, from the direction "${d.title}")` : r.status === "rejected" ? `disliked the inspiration "${r.title || url}" (${url})` : `cleared the mark on the inspiration "${r.title || url}"`);
  }
  const pb = new Map(((prev?.script || {}).beats || []).map((b) => [b.id, b]));
  for (const b of (cur.script || {}).beats || []) {
    const was = pb.get(b.id);
    if (was && (was.vo !== b.vo || was.screen !== b.screen)) lines.push(`edited script beat ${b.id} "${b.title}": voice "${b.vo || ""}", on screen "${b.screen || ""}"`);
  }
  for (const c of cur.comments) if (c.by === "you" && !c.resolved && !c.held) {
    const n = cn.get(c.node);
    if (c.node.startsWith("ref:")) lines.push(`commented on the inspiration ${c.node.slice(4)}: "${c.text}"`);
    else if (c.node.startsWith("beat:")) { const b = ((cur.script || {}).beats || []).find((x) => x.id === c.node.slice(5)); lines.push(`commented on script beat ${c.node.slice(5)}${b ? ` "${b.title}"` : ""}: "${c.text}"`); }
    else if (c.node.startsWith("direction:")) { const d = (cur.directions || []).find((x) => x.id === c.node.slice(10)); lines.push(`commented on the direction ${d ? `"${d.title}"` : c.node.slice(10)}: "${c.text}"`); }
    else if (c.node.startsWith("draft:")) lines.push(`commented on the draft ${c.node.slice(6)} at ${c.time ?? "?"}: "${c.text}"`);
    else lines.push(`commented on ${n ? label(n) : c.node}: "${c.text}"`);
  }
  return lines;
}

/** The person's changes that the next message to Claude will carry, as plain lines. */
function pendingLines() {
  if (!project) return [];
  return changesSince(readJSON(path.join(metaDir(), "sent.json"), null), readJSON(boardPath(), emptyBoard("")));
}

const ICON = path.join(__dirname, "..", "assets", "icon.png");

function createWindow() {
  // The Edie mark in the Dock while running from source; a packaged app takes it from its .icns.
  if (process.platform === "darwin" && fs.existsSync(ICON)) app.dock?.setIcon(ICON);
  win = new BrowserWindow({
    icon: ICON,
    width: 1500, height: 940, minWidth: 900, minHeight: 600, backgroundColor: nativeTheme.shouldUseDarkColors ? "#0b0d11" : "#fbfcfe", titleBarStyle: "hiddenInset", trafficLightPosition: { x: 20, y: 22 },
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, "..", process.env.BOARD_DIST || "dist", "index.html")); // BOARD_DIST: try a build without touching the one in use
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
}

// One window per machine: a second launch focuses the first, so a round's progress is never in a hidden copy.
if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  telemetry.setUserOff(loadState().usageData === false);
  telemetry.start();
  // Edie's browser for the agent; each picture it shows is passed to the window, for the chat.
  browser.serve({ project: () => project, onUse: (use) => send("browser", use), onHeld: (held) => send("browserHeld", held) }).then((door) => { browserDoor = door; });
  app.on("before-quit", () => { browser.handBack(); browser.close(); });
  // The person takes Edie's browser over (a bot check, a sign-in) and hands it back.
  ipcMain.handle("browserTakeOver", () => { telemetry.track("feature.used", { feature: "browser.take_over" }); return browser.takeOver(); });
  ipcMain.handle("browserHandBack", () => browser.handBack());
  ipcMain.handle("browserHeld", () => browser.isHeld());
  // A newer Edie, once downloaded, shows as an Update button; it never installs during a round.
  updater.start((version) => send("update", version));
  ipcMain.handle("update", () => updater.waiting());
  ipcMain.handle("installUpdate", () => !job && updater.install());
  telemetry.track("app.open", { boards: (loadState().recent || []).length });
  protocol.handle("media", async (req) => {
    const url = new URL(req.url);
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    let file;
    if (url.host === "home") {
      // A picture for the home screen: allowed only from a board the person has opened.
      file = path.resolve("/", rel);
      if (!(loadState().recent || []).some((r) => file.startsWith(r.dir + path.sep))) return new Response("not found", { status: 404 });
    } else {
      if (!project) return new Response("no project", { status: 404 });
      file = path.resolve(project, rel);
      if (!file.startsWith(project + path.sep)) return new Response("not found", { status: 404 });
    }
    if (!fs.existsSync(file)) return new Response("not found", { status: 404 });
    const size = fs.statSync(file).size;
    const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") || "");
    if (range) {
      const start = range[1] ? +range[1] : 0;
      const end = range[2] ? Math.min(+range[2], size - 1) : size - 1;
      return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
        status: 206, headers: { "Content-Type": type, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes" },
      });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: { "Content-Type": type, "Content-Length": String(size), "Accept-Ranges": "bytes" } });
  });

  ipcMain.handle("auth", () => claude.authStatus());
  ipcMain.handle("codexAuth", () => codex.authStatus());
  // What each agent offers on this plan, asked of the agents themselves. Codex only when it is ready to run.
  ipcMain.handle("models", async () => {
    const [c, ready] = await Promise.all([claude.models(), codex.authStatus()]);
    return { claude: c, codex: ready.ok ? await codex.models() : [] };
  });

  // Settings: what the window cannot know by itself.
  const USAGE = () => path.join(app.getPath("userData"), "usage.jsonl");
  ipcMain.handle("settings", async () => ({
    version: app.getVersion(),
    boardsDir: path.join(app.getPath("videos"), "Edie").replace(app.getPath("home"), "~"),
    usageData: await telemetry.state(),
    chrome: loadState().chrome === true,
    claude: await claude.authStatus(),
    codex: codex.status(),
  }));
  ipcMain.handle("setUsageData", async (_e, on) => { saveState({ usageData: Boolean(on) }); telemetry.setUserOff(!on); return telemetry.state(); });
  ipcMain.handle("setChrome", (_e, on) => { saveState({ chrome: Boolean(on) }); telemetry.track("feature.used", { feature: "chrome.set", variant: on ? "on" : "off" }); return Boolean(on); });
  ipcMain.handle("revealBoards", () => { const d = path.join(app.getPath("videos"), "Edie"); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); });
  // Usage, read on this Mac only and sent nowhere:
  // - rounds and time from each remembered board's own log;
  // - tokens per model from Claude Code's session logs for those boards (helpers included);
  // - cost as Claude Code reported it, for rounds run since Edie began keeping it.
  const scanned = new Map(); // session log -> { key, rows }
  const sessionRows = (file) => {
    const st = fs.statSync(file), key = `${st.mtimeMs}:${st.size}`, hit = scanned.get(file);
    if (hit && hit.key === key) return hit.rows;
    const byMessage = new Map(); // one message is logged once per part; the last copy has its final counts
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      if (!line.includes('"usage"')) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      const u = m.message?.usage; if (m.type !== "assistant" || !u || !m.message.id) continue;
      byMessage.set(m.message.id, { at: Date.parse(m.timestamp) || 0, model: m.message.model || "unknown", input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0 });
    }
    const rows = [...byMessage.values()].filter((r) => r.model !== "<synthetic>");
    scanned.set(file, { key, rows });
    return rows;
  };
  const sessionLogs = (dir) => {
    const root = path.join(app.getPath("home"), ".claude", "projects", dir.replace(/[^a-zA-Z0-9]/g, "-"));
    const out = [];
    const walk = (d, depth) => { let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of list) { const p = path.join(d, e.name); if (e.isDirectory() && depth < 3) walk(p, depth + 1); else if (e.name.endsWith(".jsonl")) out.push(p); } };
    walk(root, 0);
    return out;
  };
  // API list prices, as T3 Code does it: LiteLLM's public price list, kept for a day. Only Anthropic's
  // own entries are kept. Nothing about this Mac is sent; it is a plain download.
  const PRICES = () => path.join(app.getPath("userData"), "prices.json");
  const PRICE_URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
  let pricesNow = null;
  const prices = async () => {
    const kept = pricesNow || readJSON(PRICES(), null);
    if (kept && kept.v === 2 && Date.now() - Date.parse(kept.at) < 86400000) return (pricesNow = kept);
    try {
      const res = await fetch(PRICE_URL, { signal: AbortSignal.timeout(15000) });
      const all = await res.json();
      const models = {};
      for (const [id, e] of Object.entries(all)) {
        if (!["anthropic", "openai"].includes(e?.litellm_provider) || !/^(claude|gpt)-/.test(id) || typeof e.input_cost_per_token !== "number" || typeof e.output_cost_per_token !== "number") continue;
        models[id] = { input: e.input_cost_per_token, output: e.output_cost_per_token, cacheRead: e.cache_read_input_token_cost ?? e.input_cost_per_token, cacheWrite: e.cache_creation_input_token_cost ?? e.input_cost_per_token };
      }
      pricesNow = { v: 2, at: new Date().toISOString(), models };
      fs.writeFileSync(PRICES(), JSON.stringify(pricesNow));
      return pricesNow;
    } catch { return kept || { at: null, models: {} }; } // offline: the last list, or none
  };
  const rateFor = (list, id) => list[id] || list[id.replace(/-\d{8}$/, "")] || Object.entries(list).find(([k]) => id.startsWith(k))?.[1] || null;

  ipcMain.handle("usage", async (_e, range) => {
    const hours = { "24h": 24, "7d": 168, "30d": 720, "90d": 2160 }[range] || 24;
    const now = Date.now(), from = now - hours * 3600000;
    const hourly = hours === 24, step = hourly ? 3600000 : 86400000;
    // Buckets end at the current hour or day, so the last one is still filling.
    const edge = (t) => { const d = new Date(t); if (hourly) d.setMinutes(0, 0, 0); else d.setHours(0, 0, 0, 0); return d.getTime(); };
    const first = edge(from) + (edge(from) < from ? step : 0), buckets = [];
    for (let t = first; t <= now; t += step) buckets.push({ t, tokens: 0, cost: 0 });
    const list = (await prices()).models;
    const zero = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    const tokens = zero(), cost = zero(), models = {}, providers = {};
    let rounds = 0, ms = 0, savings = 0, unpriced = 0;
    const add = (row, provider) => {
      const rate = rateFor(list, row.model), m = (models[row.model] ||= { provider, tokens: 0, cost: 0 }), pr = (providers[provider] ||= { tokens: 0, cost: 0 });
      let rowCost = 0, rowTokens = 0;
      for (const k of ["input", "output", "cacheRead", "cacheWrite"]) { tokens[k] += row[k]; rowTokens += row[k]; if (rate) { cost[k] += row[k] * rate[k]; rowCost += row[k] * rate[k]; } }
      if (rate) savings += row.cacheRead * (rate.input - rate.cacheRead); else unpriced += rowTokens;
      m.tokens += rowTokens; m.cost += rowCost; pr.tokens += rowTokens; pr.cost += rowCost;
      const b = buckets[Math.floor((row.at - first) / step)]; if (b) { b.tokens += rowTokens; b.cost += rowCost; }
    };
    const dirs = (loadState().recent || []).map((r) => r.dir);
    for (const dir of dirs) {
      for (const round of readJSON(path.join(dir, ".board", "meta.json"), { log: [] }).log || []) {
        const at = Date.parse(round.at); if (!at || at < from) continue;
        rounds++; ms += round.end ? Math.max(0, Date.parse(round.end) - at) : 0;
      }
      for (const file of sessionLogs(dir)) {
        let rows = []; try { rows = sessionRows(file); } catch { /* unreadable log: skip it */ }
        for (const row of rows) if (row.at >= from) add(row, "claude");
      }
    }
    // Codex's side: its own session logs for the same board folders.
    try { for (const row of codex.usageRows(dirs, from)) add(row, "codex"); } catch { /* no Codex logs */ }
    const sum = (o) => o.input + o.output + o.cacheRead + o.cacheWrite;
    return { range: range || "24h", hourly, rounds, ms, tokens, cost, totalTokens: sum(tokens), totalCost: sum(cost), savings, unpriced, buckets,
      providers: Object.entries(providers).map(([id, x]) => ({ id, ...x })).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens),
      models: Object.entries(models).map(([id, m]) => ({ id, ...m })).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens) };
  });
  ipcMain.handle("limits", async (_e, fresh) => ({ claude: await claude.usageLimits(Boolean(fresh)), codex: codex.status().signedIn ? codex.usageLimits() : null }));
  // A page's preview picture (og:image / twitter:image), for the mood board's finds. Only http(s),
  // a short wait, the first part of the page; remembered, so each page is asked once.
  const previews = new Map();
  ipcMain.handle("previewImage", async (_e, url) => {
    if (!/^https?:\/\//.test(url)) return null;
    if (previews.has(url)) return previews.get(url);
    let found = null;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome Safari" } });
      const html = (await res.text()).slice(0, 300000);
      const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::src)?["'][^>]*content=["']([^"']+)["']/i)
        || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
      if (m) found = new URL(m[1].replace(/&amp;/g, "&"), res.url).toString();
    } catch { /* no picture; the find shows its site's name */ }
    previews.set(url, found);
    return found;
  });
  // System, Light or Dark: the window's own colour and its native parts (scrollbars, menus) follow.
  ipcMain.handle("theme", (_e, source) => {
    const next = ["system", "light", "dark"].includes(source) ? source : "system";
    // The first call on launch only restores the saved theme; a later one is the person choosing.
    if (themeSet && next !== nativeTheme.themeSource) telemetry.track("feature.used", { feature: "theme.set", variant: next });
    themeSet = true;
    nativeTheme.themeSource = next;
    win?.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#0b0d11" : "#fbfcfe");
    return nativeTheme.shouldUseDarkColors;
  });
  ipcMain.handle("restore", () => {
    // A board folder can be passed on the command line; skip the app's own folder, which Electron also passes in development.
    const own = path.resolve(app.getAppPath());
    const argDir = process.argv.slice(1).find((a) => !a.startsWith("-") && path.resolve(a) !== own && fs.existsSync(a) && fs.statSync(a).isDirectory());
    const dir = argDir ? path.resolve(argDir) : null; // no board given: the home screen
    return dir && fs.existsSync(dir) ? openProject(dir) : null;
  });
  // The home screen: boards opened before, newest first, each with a picture and its counts.
  ipcMain.handle("recent", () => (loadState().recent || []).filter((r) => fs.existsSync(path.join(r.dir, "board.json"))).map((r) => {
    const b = readJSON(path.join(r.dir, "board.json"), emptyBoard(path.basename(r.dir)));
    const rendersDir = path.join(r.dir, "renders");
    const renders = fs.existsSync(rendersDir) ? fs.readdirSync(rendersDir).filter((f) => /\.(mp4|mov|m4v|webm)$/i.test(f)).map((f) => path.join(rendersDir, f)).sort((a, c) => fs.statSync(c).mtimeMs - fs.statSync(a).mtimeMs) : [];
    const firstClip = (b.nodes || []).find((n) => n.media && /\.(mp4|mov|webm|m4v|png|jpe?g|webp)$/i.test(n.media) && !/^https?:/.test(n.media));
    const thumb = renders[0] || (firstClip ? path.join(r.dir, firstClip.media) : null);
    // No video yet: a picture from the board's inspiration (a liked one first), as a web address.
    const yt = (u) => { const m = String(u).match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{11})/); return m ? `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg` : null; };
    const refs = (b.directions || []).flatMap((d) => (d.refs || []).map((x) => ({ ...x, status: x.status ?? (d.status === "rejected" ? "rejected" : null) }))).filter((x) => x.status !== "rejected");
    const pic = (x) => x.thumb || yt(x.url);
    const cover = thumb ? null : (refs.filter((x) => x.status === "starred").map(pic).find(Boolean) || refs.map(pic).find(Boolean) || null);
    const html = path.join(r.dir, "index.html");
    return { dir: r.dir, at: r.at, kind: b.kind === "style" ? "style" : "board", tags: Array.isArray(b.tags) ? b.tags : [], html: b.kind === "style" && fs.existsSync(html) ? { path: html, at: fs.statSync(html).mtimeMs } : null, cover, line: (b.script?.beats || [])[0]?.vo || b.brief || "", status: b.status === "published" ? "published" : "draft", title: b.title || path.basename(r.dir), cards: (b.nodes || []).filter((n) => n.kind !== "section").length, renders: renders.length, thumb, full: r.dir.replace(require("node:os").homedir(), "~") };
  }));
  ipcMain.handle("openDir", (_e, dir) => { if (!fs.existsSync(dir)) return null; telemetry.track("board.open", { from: "recent" }); return openProject(dir); });
  ipcMain.handle("forget", (_e, dir) => saveState({ recent: (loadState().recent || []).filter((r) => r.dir !== dir) }));
  ipcMain.handle("revealDir", (_e, dir) => { if ((loadState().recent || []).some((r) => r.dir === dir)) shell.openPath(dir); });
  // Deleting a board moves its folder to the Trash (it can be put back from there), never erases it outright.
  // Only a board in the list, and not the one open while Claude works on it.
  ipcMain.handle("trashBoard", async (_e, dir) => {
    if (!(loadState().recent || []).some((r) => r.dir === dir)) return { ok: false, reason: "Not a board in the list." };
    if (dir === project && job) return { ok: false, reason: "Claude is working on this board." };
    if (!fs.existsSync(path.join(dir, "board.json"))) return { ok: false, reason: "That folder is not a board." };
    try { await shell.trashItem(dir); } catch (e) { return { ok: false, reason: String(e.message || e) }; }
    telemetry.track("feature.used", { feature: "board.delete" });
    saveState({ recent: (loadState().recent || []).filter((r) => r.dir !== dir) });
    return { ok: true };
  });
  ipcMain.handle("close", () => { if (job) return false; fs.unwatchFile(boardPath()); draftsWatch?.close(); project = null; win?.setTitle("Edie"); return true; });
  // A new board lives in ~/Movies/Edie, outside the folders iCloud syncs (an offloaded clip shows black).
  ipcMain.handle("newBoard", (_e, name, brief, sources) => {
    const base = path.join(app.getPath("videos"), "Edie");
    const clean = String(name || "Untitled").replace(/[\\/:*?"<>|]+/g, "-").trim() || "Untitled";
    let dir = path.join(base, clean), i = 2;
    while (fs.existsSync(dir)) dir = path.join(base, `${clean} ${i++}`);
    fs.mkdirSync(dir, { recursive: true });
    const kept = (sources || []).filter((f) => fs.existsSync(f));
    fs.writeFileSync(path.join(dir, "board.json"), JSON.stringify({ ...emptyBoard(clean), brief: brief || "", sources: kept }, null, 2));
    telemetry.track("board.create", { withBrief: Boolean(brief), sources: kept.length });
    return openProject(dir);
  });
  // A new style lives beside the boards, in ~/Movies/Edie/Styles, so any board can use it.
  ipcMain.handle("newStyle", () => {
    const base = path.join(app.getPath("videos"), "Edie", "Styles");
    let dir = path.join(base, "Untitled style"), i = 2;
    while (fs.existsSync(dir)) dir = path.join(base, `Untitled style ${i++}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "board.json"), JSON.stringify({ ...emptyBoard("Untitled style"), kind: "style", tags: [] }, null, 2));
    telemetry.track("style.create");
    return openProject(dir);
  });
  ipcMain.handle("open", async () => {
    const r = await dialog.showOpenDialog(win, { title: "Open or create a board folder", properties: ["openDirectory", "createDirectory"] });
    if (r.canceled) return null;
    telemetry.track("board.open", { from: "folder" });
    return openProject(r.filePaths[0]);
  });
  ipcMain.handle("pickSources", async () => {
    const r = await dialog.showOpenDialog(win, { title: "Source videos", properties: ["openFile", "multiSelections"], filters: [{ name: "Video", extensions: ["mp4", "mov", "m4v", "webm", "mkv"] }] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle("save", (_e, board) => {
    if (!project) return;
    lastWritten = JSON.stringify(board, null, 2);
    fs.writeFileSync(boardPath(), lastWritten);
    for (const [feature, variant] of telemetry.boardFeatures(savedBoard, board)) telemetry.track("feature.used", variant ? { feature, variant } : { feature });
    savedBoard = board;
    send("pending", pendingLines());
  });
  ipcMain.handle("pending", () => pendingLines());
  // "Don't send": what the person changed stays on the board, but is not news for Claude. The board
  // as it is becomes the baseline, and open comments are held back (kept, just not sent).
  ipcMain.handle("discardPending", () => {
    if (!project) return;
    const board = readJSON(boardPath(), null);
    if (!board) return;
    board.comments = board.comments.map((c) => (c.by === "you" && !c.resolved ? { ...c, held: true } : c));
    lastWritten = JSON.stringify(board, null, 2);
    fs.writeFileSync(boardPath(), lastWritten);
    fs.writeFileSync(path.join(metaDir(), "sent.json"), lastWritten);
    savedBoard = board;
    telemetry.track("feature.used", { feature: "changes.discard" });
    send("board", board);
    send("pending", []);
  });
  ipcMain.handle("importFile", (_e, src) => {
    // A file dropped on the board is copied into refs/ so the board travels with its folder.
    const name = path.basename(src).replace(/[^\w.-]+/g, "-");
    let dest = path.join(project, "refs", name), i = 1;
    while (fs.existsSync(dest)) dest = path.join(project, "refs", `${i++}-${name}`);
    fs.copyFileSync(src, dest);
    return path.relative(project, dest);
  });
  ipcMain.handle("importData", (_e, { name, bytes }) => {
    const dest = path.join(project, "refs", `${Date.now()}-${name.replace(/[^\w.-]+/g, "-")}`);
    fs.writeFileSync(dest, Buffer.from(bytes));
    return path.relative(project, dest);
  });
  ipcMain.handle("reveal", () => project && shell.openPath(project));
  ipcMain.handle("drafts", () => listDrafts());
  // Opens Finder at a file of the board, selected.
  ipcMain.handle("revealFile", (_e, rel) => {
    if (!project) return;
    const file = path.resolve(project, rel);
    if (file.startsWith(project + path.sep) && fs.existsSync(file)) shell.showItemInFolder(file);
  });

  ipcMain.handle("ask", async (_e, { message, model, effort }) => {
    if (!project || job) return { ok: false, reason: job ? "Claude is already working." : "Open a board first." };
    // The model picked says which subscription runs the round: a GPT model is Codex, the rest Claude.
    const onCodex = /^gpt-/.test(model || "");
    const runner = onCodex ? codex : claude, sessionKey = onCodex ? "codexSessionId" : "sessionId";
    const auth = await runner.authStatus();
    if (!auth.ok) return { ok: false, reason: auth.reason };

    const board = readJSON(boardPath(), null);
    if (!board) return { ok: false, reason: "board.json is not valid JSON." };
    const metaFile = path.join(metaDir(), "meta.json");
    const meta = readJSON(metaFile, { round: 0, log: [] });
    const prev = readJSON(path.join(metaDir(), "sent.json"), null);
    const round = meta.round + 1;
    const changes = changesSince(prev, board);
    const style = board.kind === "style";
    const first = style ? !fs.existsSync(path.join(project, "index.html")) : !board.script && board.nodes.length === 0; // nothing made yet
    // Styles the person attached to this board: the agent reads each page and follows it.
    const attached = style ? [] : (board.styles || []).filter((d) => fs.existsSync(path.join(d, "index.html"))).map((d) => ({ dir: d, title: readJSON(path.join(d, "board.json"), {}).title || path.basename(d) }));

    // An agent that missed rounds (the person switched agents, or its session is new) is told what was said.
    const earlier = handoff(meta.log || [], onCodex ? "codex" : "claude", Boolean(meta[sessionKey]));
    const prompt = (style ? [
      `Round ${round}.`,
      earlier,
      first ? "This is a new style. Name it in board.json, then write index.html, as the instructions say." : "",
      message ? `The person said: ${message}` : "",
      first || message ? "" : "Look at index.html again and tidy anything that is off.",
    ] : [
      `Round ${round}.`,
      earlier,
      first ? `This is a new board. Start it as the instructions say for a first round: name it, research, then write the script.${board.sources.length ? " Footage is attached." : ""}` : "",
      board.brief && first ? `Brief: ${board.brief}` : "",
      board.sources.length && first ? `Sources:\n${board.sources.map((s) => `- ${s}`).join("\n")}` : "",
      attached.length ? `Styles attached to this board. Read each page and follow its look (its CSS variables, type, colour and motion) in every still, clip, title and card you make:\n${attached.map((a) => `- ${a.title}: ${path.join(a.dir, "index.html")}`).join("\n")}` : "",
      changes.length ? `Since your last turn the person:\n${changes.map((l) => `- ${l}`).join("\n")}` : "",
      message ? `They also said: ${message}` : "",
      // A question on its own gets an answer, not a new board.
      changes.length || first ? "Update board.json." : "Do what they ask. If it is only a question, answer it and leave board.json as it is.",
    ]).filter(Boolean).join("\n\n");

    fs.writeFileSync(path.join(metaDir(), "sent.json"), JSON.stringify(board, null, 2));
    // What started the round, by kind only; the message itself is never sent.
    const trigger = style ? (first ? "style_first" : "style") : first ? "first_round" : /^Storyboard it/.test(message || "") ? "storyboard" : /^Plan a vertical short/.test(message || "") ? "vertical_short"
      : /^Render/i.test(message || "") ? "render" : message ? (changes.length ? "message_and_changes" : "message") : "changes";
    const started = Date.now();
    const rendersBefore = listDrafts().length;
    const helpers = new Set();
    let usage = null, outcome = "error";
    const entry = { round, at: new Date().toISOString(), provider: onCodex ? "codex" : "claude", model: model || "", message: message || "", changes, events: [] };
    meta.round = round;
    meta.log = [...(meta.log || []), entry];
    const persist = () => fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
    persist();
    send("pending", []);

    const dirs = [...new Set([...(board.sources || []).map((s) => path.dirname(s)), ...attached.map((a) => a.dir)].filter((d) => fs.existsSync(d)))];
    job = runner.run({
      chrome: loadState().chrome === true, browser: browserDoor,
      cwd: project, prompt, system: (style ? STYLE_SYSTEM : SYSTEM) + (browserDoor ? SEE + SEE_HELD + (loadState().chrome === true && !onCodex ? SEE_CHROME : "") : ""), sessionId: meta[sessionKey], addDirs: dirs, model, effort,
      onEvent: (ev) => {
        if (ev.kind === "session") { meta[sessionKey] = ev.sessionId; persist(); }
        if (ev.kind === "done" && ev.sessionId) meta[sessionKey] = ev.sessionId;
        if (ev.kind === "done") { usage = ev.usage || null; outcome = ev.ok ? "ok" : "error"; }
        if (ev.kind === "error" && /^Stopped\.?$/.test(ev.text || "")) outcome = "stopped";
        if (ev.kind === "error" && /^Stopped: /.test(ev.text || "")) outcome = "blocked"; // a subscription guard stopped it
        if (ev.kind === "tool" && ev.tool === "Task" && ev.id) helpers.add(ev.id);
        if (["text", "tool", "error", "done-step"].includes(ev.kind)) {
          // Kept with who did it and when, so the chat can draw the helpers as lanes.
          const { kind, text, tool, id, parent, at, agent, task } = ev;
          entry.events.push(Object.fromEntries(Object.entries({ kind, text, tool, id, parent, at, agent, task }).filter(([, v]) => v !== undefined)));
          persist();
        }
        if (ev.kind === "closed") {
          job = null;
          // Whatever Claude wrote is the new baseline: its own changes are not the person's feedback.
          const after = readJSON(boardPath(), null);
          if (after) fs.writeFileSync(path.join(metaDir(), "sent.json"), JSON.stringify(after, null, 2));
          entry.done = true;
          entry.end = new Date().toISOString();
          persist();
          if (after) send("board", after);
          savedBoard = after || savedBoard;
          send("pending", pendingLines());
          const renders = Math.max(0, listDrafts().length - rendersBefore);
          telemetry.track("turn.completed", {
            provider: onCodex ? "codex" : "claude", model: telemetry.catalogModel(model), effort: telemetry.catalogEffort(effort), plan: String(auth.plan || "").toLowerCase(), trigger, outcome,
            durationMs: Date.now() - started, helpers: helpers.size, renders, round, handoff: Boolean(earlier),
            ...(usage ? { inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead, cacheWriteTokens: usage.cacheWrite, steps: usage.turns } : {}),
          });
          for (let i = 0; i < renders; i++) telemetry.track("render.created");
          // Kept on this Mac for Settings > Usage; never sent anywhere.
          try { fs.appendFileSync(path.join(app.getPath("userData"), "usage.jsonl"), JSON.stringify({ at: entry.at, provider: onCodex ? "codex" : "claude", model: model || "default", effort: effort || "default", ms: Date.now() - started, outcome, input: usage?.input || 0, output: usage?.output || 0, cacheRead: usage?.cacheRead || 0, cacheWrite: usage?.cacheWrite || 0, ...(usage ? { cost: usage.cost || 0, models: usage.models || {} } : {}) }) + "\n"); } catch { /* not worth failing a round */ }
        }
        send("claude", { round, ...ev });
      },
    });
    return { ok: true, round, plan: auth.plan, changes, message: message || "", at: entry.at };
  });
  ipcMain.handle("stop", () => { job?.stop(); });
  // Allow or Deny on a card the agent raised mid-round.
  ipcMain.handle("answer", (_e, id, yes, always) => Boolean(job?.answer?.(String(id), yes === true, always === true)));

  createWindow();
});

app.on("window-all-closed", () => app.quit());
