const { app, BrowserWindow, ipcMain, dialog, protocol, shell, nativeTheme } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const claude = require("./claude.cjs");
const telemetry = require("./telemetry.cjs");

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
const MIME = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };

let win = null;
let project = null; // absolute folder
let lastWritten = ""; // what we last wrote, so the watcher ignores our own saves
let job = null;
let themeSet = false;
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
  for (const d of ["samples", "refs", "renders"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  if (!fs.existsSync(boardPath())) fs.writeFileSync(boardPath(), JSON.stringify(emptyBoard(path.basename(dir)), null, 2));
  const recent = [{ dir, at: new Date().toISOString() }, ...(loadState().recent || []).filter((r) => r.dir !== dir)].slice(0, 30);
  saveState({ project: dir, recent });
  fs.unwatchFile(boardPath());
  fs.watchFile(boardPath(), { interval: 400 }, () => {
    const text = fs.readFileSync(boardPath(), "utf8");
    if (text === lastWritten) return;
    try { send("board", JSON.parse(text)); } catch { /* mid-write; the next save will land */ }
  });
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
  telemetry.start();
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
    return { dir: r.dir, at: r.at, cover, line: (b.script?.beats || [])[0]?.vo || b.brief || "", status: b.status === "published" ? "published" : "draft", title: b.title || path.basename(r.dir), cards: (b.nodes || []).filter((n) => n.kind !== "section").length, renders: renders.length, thumb, full: r.dir.replace(require("node:os").homedir(), "~") };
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
    const auth = await claude.authStatus();
    if (!auth.ok) return { ok: false, reason: auth.reason };

    const board = readJSON(boardPath(), null);
    if (!board) return { ok: false, reason: "board.json is not valid JSON." };
    const metaFile = path.join(metaDir(), "meta.json");
    const meta = readJSON(metaFile, { round: 0, log: [] });
    const prev = readJSON(path.join(metaDir(), "sent.json"), null);
    const round = meta.round + 1;
    const changes = changesSince(prev, board);
    const first = !board.script && board.nodes.length === 0; // nothing made yet: no script, no storyboard

    const prompt = [
      `Round ${round}.`,
      first ? `This is a new board. Start it as the instructions say for a first round: name it, research, then write the script.${board.sources.length ? " Footage is attached." : ""}` : "",
      board.brief && first ? `Brief: ${board.brief}` : "",
      board.sources.length && first ? `Sources:\n${board.sources.map((s) => `- ${s}`).join("\n")}` : "",
      changes.length ? `Since your last turn the person:\n${changes.map((l) => `- ${l}`).join("\n")}` : "",
      message ? `They also said: ${message}` : "",
      // A question on its own gets an answer, not a new board.
      changes.length || first ? "Update board.json." : "Do what they ask. If it is only a question, answer it and leave board.json as it is.",
    ].filter(Boolean).join("\n\n");

    fs.writeFileSync(path.join(metaDir(), "sent.json"), JSON.stringify(board, null, 2));
    // What started the round, by kind only; the message itself is never sent.
    const trigger = first ? "first_round" : /^Storyboard it/.test(message || "") ? "storyboard" : /^Plan a vertical short/.test(message || "") ? "vertical_short"
      : /^Render/i.test(message || "") ? "render" : message ? (changes.length ? "message_and_changes" : "message") : "changes";
    const started = Date.now();
    const rendersBefore = listDrafts().length;
    const helpers = new Set();
    let usage = null, outcome = "error";
    const entry = { round, at: new Date().toISOString(), message: message || "", changes, events: [] };
    meta.round = round;
    meta.log = [...(meta.log || []), entry];
    const persist = () => fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
    persist();
    send("pending", []);

    const dirs = [...new Set((board.sources || []).map((s) => path.dirname(s)).filter((d) => fs.existsSync(d)))];
    job = claude.run({
      cwd: project, prompt, system: SYSTEM, sessionId: meta.sessionId, addDirs: dirs, model, effort,
      onEvent: (ev) => {
        if (ev.kind === "session") { meta.sessionId = ev.sessionId; persist(); }
        if (ev.kind === "done" && ev.sessionId) meta.sessionId = ev.sessionId;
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
            model: telemetry.catalogModel(model), effort: telemetry.catalogEffort(effort), plan: auth.plan, trigger, outcome,
            durationMs: Date.now() - started, helpers: helpers.size, renders, round,
            ...(usage ? { inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead, cacheWriteTokens: usage.cacheWrite, steps: usage.turns } : {}),
          });
          for (let i = 0; i < renders; i++) telemetry.track("render.created");
        }
        send("claude", { round, ...ev });
      },
    });
    return { ok: true, round, plan: auth.plan, changes, message: message || "", at: entry.at };
  });
  ipcMain.handle("stop", () => { job?.stop(); });

  createWindow();
});

app.on("window-all-closed", () => app.quit());
