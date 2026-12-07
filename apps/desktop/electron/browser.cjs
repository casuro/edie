// Edie's own browser for the agent: a hidden Chromium window (Electron already is one), signed out and
// kept apart from the person's Chrome. The agent uses it to see things: open a page they linked, read
// it, screenshot it, pull frames out of a video, and look at the HTML page it just wrote.
//
// It only looks. No downloads, no pop-ups, no permissions (camera, location...), sound off; and the only
// local files it will open are inside the board or style that is open.

const { BrowserWindow, session } = require("electron");
const path = require("node:path");

const W = 1280, H = 800;
const IDLE_MS = 5 * 60_000; // the window is closed when the agent has not used it for a while
let win = null, idle = null;
// Taking over: the person brings the window up and uses it themselves (a bot check, a sign-in). While
// they have it, the agent's calls wait. Closing the window, or Hand back in the chat, returns it.
let held = false, waiters = [], onHeld = () => {};

function view() {
  clearTimeout(idle);
  idle = setTimeout(close, IDLE_MS);
  if (win && !win.isDestroyed()) return win;
  const ses = session.fromPartition("persist:edie-agent"); // its own cookies, so a consent click is remembered
  ses.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  ses.removeAllListeners("will-download");
  ses.on("will-download", (e) => e.preventDefault());
  win = new BrowserWindow({ show: false, width: W, height: H, useContentSize: true, paintWhenInitiallyHidden: true,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.setAudioMuted(true);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  // The person closing it only puts it away again: the page, and anything they signed in to, stays.
  win.on("close", (e) => { if (held) { e.preventDefault(); handBack(); } });
  win.on("page-title-updated", (e) => { if (held) e.preventDefault(); });
  return win;
}
function close() { clearTimeout(idle); if (held) return; if (win && !win.isDestroyed()) win.destroy(); win = null; }

// A page to start from when nothing is open yet: one box for an address.
const START = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta charset="utf-8"><title>Edie's browser</title><style>body{font:15px -apple-system,sans-serif;display:grid;place-content:center;height:100vh;margin:0;background:#fbfcfe;color:#10121a}form{display:flex;gap:8px}input{width:460px;height:40px;padding:0 14px;border:1px solid #e3e9f1;border-radius:10px;font:inherit;outline:none}input:focus{border-color:#10121a}button{height:40px;padding:0 16px;border:0;border-radius:10px;background:#10121a;color:#fff;font:inherit;cursor:pointer}</style><form onsubmit="event.preventDefault();var u=this.u.value.trim();if(u)location.href=/^https?:/i.test(u)?u:'https://'+u"><input name="u" placeholder="youtube.com" autofocus><button>Go</button></form>`)}`;

/** Brings the browser up for the person to use. The agent waits until it is handed back. */
async function takeOver() {
  const w = view();
  clearTimeout(idle);
  held = true; onHeld(true);
  if (!w.webContents.getURL()) await w.loadURL(START).catch(() => {});
  w.webContents.setAudioMuted(false);
  w.setTitle("Edie's browser · close this window to hand it back");
  w.show(); w.focus();
  return true;
}
function handBack() {
  if (!held) return false;
  held = false; onHeld(false);
  if (win && !win.isDestroyed()) { win.webContents.setAudioMuted(true); win.hide(); }
  for (const go of waiters.splice(0)) go(true);
  idle = setTimeout(close, IDLE_MS);
  return true;
}
/** For a tool call made while the person has the browser: wait for it back, a few minutes at most. */
function whenFree() {
  if (!held) return Promise.resolve(true);
  return new Promise((resolve) => { const t = setTimeout(() => resolve(false), 5 * 60_000); waiters.push((v) => { clearTimeout(t); resolve(v); }); });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (code) => view().webContents.executeJavaScript(code, true);

/** A web address, or a file inside the open board or style. Anything else is refused. */
function resolve(target, project) {
  const t = String(target || "").trim();
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) throw new Error("Only http(s) addresses and files in this folder can be opened.");
  if (!project) throw new Error("No board or style is open.");
  const file = path.resolve(project, t);
  if (file !== project && !file.startsWith(project + path.sep)) throw new Error("That file is outside this board's folder.");
  return `file://${file.split(path.sep).map(encodeURIComponent).join("/")}`;
}

/** The picture of the page, or of one part of it, as a JPEG no wider than 1280. */
async function shot(rect) {
  const wc = view().webContents;
  let img = await wc.capturePage(rect);
  if (img.isEmpty()) { await sleep(250); img = await wc.capturePage(rect); }
  const { width } = img.getSize();
  if (width > 1280) img = img.resize({ width: 1280, quality: "good" });
  return { type: "image", data: img.toJPEG(72).toString("base64"), mimeType: "image/jpeg" };
}
const text = (t) => ({ type: "text", text: t });
// The chat shows what the browser shows, as it happens and not only when a step ends: a page can take
// a while (an advert in front of a video), and the person should see that it is loading.
let peek = null;
const show = (image, tool) => { if (peek && image) peek({ tool, image: `data:${image.mimeType};base64,${image.data}` }); };
const glimpse = async (tool) => { try { show(await shot(), tool); } catch { /* nothing to show yet */ } };
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// The page's main video: the largest one. A player's own buttons and gradients are hidden so a frame
// shows the film, not the controls.
const VIDEO = `(() => { const v = [...document.querySelectorAll("video")].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]; return v && v.clientWidth > 80 ? v : null; })()`;
const HIDE_PLAYER_UI = `.ytp-chrome-top,.ytp-chrome-bottom,.ytp-gradient-top,.ytp-gradient-bottom,.ytp-pause-overlay,.ytp-ce-element,.ytp-bezel,.ytp-spinner,.ytp-paid-content-overlay,.ytp-cards-teaser,.iv-branding,.ytp-suggested-action,.ytp-watermark,.ytp-caption-window-container,.caption-window{display:none!important}`;

async function videoInfo() {
  return js(`(() => { const v = ${VIDEO}; if (!v) return null; const r = v.getBoundingClientRect();
    const ad = !!document.querySelector(".ad-showing, .ad-interrupting");
    return { duration: isFinite(v.duration) ? v.duration : 0, time: v.currentTime, paused: v.paused, ready: v.readyState, ad,
      rect: { x: Math.max(0, Math.round(r.x)), y: Math.max(0, Math.round(r.y)), width: Math.round(Math.min(r.width, innerWidth - Math.max(0, r.x))), height: Math.round(Math.min(r.height, innerHeight - Math.max(0, r.y))) } }; })()`);
}

/** Gets past what stands in front of a video: a consent screen, then any advert (skipped when it can be, else waited out). */
async function settleVideo(maxSeconds = 40) {
  await js(`(() => { for (const b of document.querySelectorAll("button, tp-yt-paper-button")) { const t = (b.innerText || b.getAttribute("aria-label") || "").trim(); if (/^(Reject all|Reject the use|Accept all|I agree)/i.test(t)) { b.click(); break; } } })()`).catch(() => {});
  let info = null;
  for (let i = 0; i < maxSeconds * 2; i++) {
    if (i % 3 === 2) await glimpse("open");
    info = await videoInfo();
    if (info && !info.ad && info.ready >= 2 && info.duration > 0) break;
    if (info?.ad) await js(`(() => { const s = document.querySelector(".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern"); if (s) s.click(); const v = ${VIDEO}; if (v && v.paused) v.play().catch(() => {}); })()`).catch(() => {});
    else if (info && info.ready < 2) await js(`(() => { const v = ${VIDEO}; if (v) { v.muted = true; v.play().catch(() => {}); } })()`).catch(() => {});
    await sleep(500);
  }
  return info;
}

/** Shows the video at one moment, held still, and returns that frame. */
async function frameAt(seconds) {
  const got = await js(`new Promise((done) => { const v = ${VIDEO}; if (!v) return done(null);
    const t = Math.max(0, Math.min(${Number(seconds) || 0}, (isFinite(v.duration) ? v.duration : 1e9) - 0.05));
    v.pause(); let ok = false; const fin = () => { if (ok) return; ok = true; requestAnimationFrame(() => requestAnimationFrame(() => done(v.currentTime))); };
    v.addEventListener("seeked", fin, { once: true }); v.currentTime = t; setTimeout(fin, 4000); })`);
  if (got === null) throw new Error("There is no video on this page.");
  // The picture for a new position can arrive a moment after the seek reports done.
  for (let i = 0; i < 12; i++) { if ((await js(`(() => { const v = ${VIDEO}; return v ? v.readyState : 0; })()`)) >= 2) break; await sleep(150); }
  await sleep(120);
  const info = await videoInfo();
  return { time: got, image: await shot(info.rect) };
}

/** The tools the agent has. Each returns MCP content: text and images. */
const TOOLS = {
  open: {
    description: "Open a web page (http or https), or an HTML file in this board or style folder by its relative path (for example index.html), in Edie's browser. Returns the page's title and a screenshot. Use this first; the other tools act on the page that is open.",
    schema: { type: "object", properties: { url: { type: "string", description: "A web address, or a file path relative to this folder" } }, required: ["url"] },
    async run({ url }, project) {
      const target = resolve(url, project), wc = view().webContents;
      await wc.loadURL(target).catch((e) => { if (!/ERR_ABORTED/.test(String(e))) throw new Error(`The page did not load: ${e.message || e}`); });
      await wc.insertCSS(HIDE_PLAYER_UI).catch(() => {});
      await sleep(700);
      await glimpse("open");
      const info = await videoInfo().catch(() => null);
      // An advert is not waited out here: the page comes back quickly, and video_frames waits when it is asked for a frame.
      const video = info ? await settleVideo(8) : null;
      const title = wc.getTitle();
      return [text(`Opened "${title}" (${wc.getURL()}).${video ? ` It has a video, ${clock(video.duration)} long${video.ad ? "; an advert is playing in front of it, which video_frames will wait out" : ""}. Use video_frames to look at moments of it.` : ""}`), await shot()];
    },
  },
  screenshot: {
    description: "A screenshot of the page that is open, as it looks now.",
    schema: { type: "object", properties: {} },
    async run() { if (!win) throw new Error("Open a page first."); return [await shot()]; },
  },
  read: {
    description: "The readable text of the page that is open (up to about 8,000 characters).",
    schema: { type: "object", properties: {} },
    async run() { if (!win) throw new Error("Open a page first."); const t = await js(`document.body ? document.body.innerText : ""`); return [text(String(t).replace(/\n{3,}/g, "\n\n").slice(0, 8000) || "(the page has no text)")]; },
  },
  video_frames: {
    description: "Frames of the video on the open page at the moments you ask for, in seconds (up to 8 at a time). Each comes back as a still of the video only, with its time. To find where things happen, sample widely first (every 20 to 30 seconds), then ask for moments close together (0.2 to 0.5 seconds apart) to study one animation frame by frame.",
    schema: { type: "object", properties: { times: { type: "array", items: { type: "number" }, description: "Moments in seconds, for example [12, 12.3, 12.6]" } }, required: ["times"] },
    async run({ times }) {
      if (!win) throw new Error("Open a page first.");
      const info = await settleVideo();
      if (!info) throw new Error("There is no video on this page.");
      if (info.ad) return [text("An advert is still playing in front of the video. Try again in a moment.")];
      const out = [];
      for (const t of (Array.isArray(times) ? times : []).slice(0, 8)) { const f = await frameAt(t); show(f.image, "video_frames"); out.push(text(`${clock(f.time)} (${f.time.toFixed(2)}s)`), f.image); }
      return out.length ? out : [text(`The video is ${clock(info.duration)} long. Give the moments to look at, in seconds.`)];
    },
  },
  scroll: {
    description: "Scroll the open page down (or up, with a negative number) by a number of pixels, then return a screenshot.",
    schema: { type: "object", properties: { pixels: { type: "number" } }, required: ["pixels"] },
    async run({ pixels }) { if (!win) throw new Error("Open a page first."); await js(`window.scrollBy(0, ${Number(pixels) || 0})`); await sleep(350); return [await shot()]; },
  },
  click: {
    description: "Click a point on the open page (x and y in pixels, as in the screenshot), for example to close a notice or press play, then return a screenshot. Never use it to sign in, buy, post or submit a form.",
    schema: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } }, required: ["x", "y"] },
    async run({ x, y }) {
      if (!win) throw new Error("Open a page first.");
      const wc = view().webContents, p = { x: Math.round(Number(x) || 0), y: Math.round(Number(y) || 0), button: "left", clickCount: 1 };
      wc.sendInputEvent({ type: "mouseDown", ...p }); wc.sendInputEvent({ type: "mouseUp", ...p });
      await sleep(600);
      return [await shot()];
    },
  },
};

const list = () => Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, inputSchema: t.schema }));
async function call(name, args, project) {
  const tool = TOOLS[name];
  if (!tool) return { isError: true, content: [text(`There is no tool named ${name}.`)] };
  if (!(await whenFree())) return { isError: true, content: [text("The person has taken over the browser and has not handed it back yet. Tell them you are waiting for it, and try again when they say it is yours.")] };
  try { return { content: await tool.run(args || {}, project) }; } catch (e) { return { isError: true, content: [text(String(e.message || e))] }; }
}

/**
 * Starts the local door the agent's helper (browser-mcp.cjs) knocks on. Only this machine can reach it,
 * and only with the token made for this run of Edie. `project` says which folder is open, `onUse` is
 * told each time the browser shows something. Returns what an agent needs to start the helper.
 */
function serve({ project, onUse, onHeld: tell }) {
  if (tell) onHeld = tell;
  peek = onUse || null;
  const http = require("node:http"), crypto = require("node:crypto");
  const token = crypto.randomBytes(24).toString("hex");
  const server = http.createServer((req, res) => {
    const answer = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.method !== "POST" || req.headers.authorization !== `Bearer ${token}`) return answer(403, { error: "forbidden" });
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on("end", async () => {
      if (req.url === "/tools") return answer(200, { tools: list() });
      if (req.url !== "/call") return answer(404, { error: "not found" });
      let m = {}; try { m = JSON.parse(body || "{}"); } catch { /* treated as an empty call */ }
      const result = await call(m.name, m.arguments, project());
      show([...result.content].reverse().find((c) => c.type === "image"), m.name);
      answer(200, result);
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({
    command: process.execPath, args: [path.join(__dirname, "browser-mcp.cjs")],
    env: { ELECTRON_RUN_AS_NODE: "1", EDIE_BROWSER_PORT: String(server.address().port), EDIE_BROWSER_TOKEN: token },
  })));
}

module.exports = { list, call, close, serve, takeOver, handBack, isHeld: () => held };
