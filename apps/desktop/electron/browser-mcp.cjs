// The agent's end of Edie's browser: a tiny MCP server on stdin/stdout that Claude Code or Codex starts.
// It has no browser of its own; every call is passed to the Edie app (which holds the window) over a
// local, token-guarded connection. Run by Electron as plain Node (ELECTRON_RUN_AS_NODE=1).

const http = require("node:http");
const PORT = Number(process.env.EDIE_BROWSER_PORT), TOKEN = process.env.EDIE_BROWSER_TOKEN || "";

function edie(route, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {});
    const req = http.request({ host: "127.0.0.1", port: PORT, path: route, method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data), authorization: `Bearer ${TOKEN}` } }, (res) => {
      let out = ""; res.on("data", (c) => (out += c));
      res.on("end", () => { try { resolve(JSON.parse(out)); } catch { reject(new Error("Edie did not answer.")); } });
    });
    req.on("error", () => reject(new Error("Edie is not running, so its browser cannot be used.")));
    req.setTimeout(6 * 60_000, // a call may wait while the person has the browser
      () => req.destroy(new Error("Edie's browser took too long.")));
    req.end(data);
  });
}

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const fail = (text) => ({ isError: true, content: [{ type: "text", text }] });

async function handle(m) {
  if (m.method === "initialize") return { protocolVersion: m.params?.protocolVersion || "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "edie", version: "1" }, instructions: "Edie's built-in browser. Open a page, then read it, screenshot it, or pull frames from its video." };
  if (m.method === "ping") return {};
  if (m.method === "tools/list") return { tools: (await edie("/tools")).tools };
  if (m.method === "tools/call") return edie("/call", { name: m.params?.name, arguments: m.params?.arguments }).catch((e) => fail(String(e.message || e)));
  const err = new Error(`Unknown method ${m.method}`); err.code = -32601; throw err;
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.id === undefined || m.id === null) continue; // a notification: nothing to answer
    handle(m).then((result) => send({ jsonrpc: "2.0", id: m.id, result }), (e) => send({ jsonrpc: "2.0", id: m.id, error: { code: e.code || -32000, message: String(e.message || e) } }));
  }
});
process.stdin.on("end", () => process.exit(0));
