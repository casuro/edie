// Updates. Edie asks GitHub whether a newer release exists, lets macOS download it in the background,
// and tells the window when it is ready. It installs only when the person presses Update, so a restart
// never lands in the middle of a round. Works in the packaged, signed app only.

const { app, autoUpdater } = require("electron");

// Each release carries one small file per chip that names the newest version and where its zip is.
const FEED = process.env.EDIE_UPDATE_FEED || `https://github.com/casuro/edie/releases/latest/download/update-${process.arch}.json`;
const FIRST = 15_000;
const EVERY = 60 * 60_000;

let ready = null; // the version that is downloaded and waiting, if one is

function start(onReady) {
  if (!app.isPackaged || process.platform !== "darwin") return;
  try { autoUpdater.setFeedURL({ url: FEED, serverType: "json" }); } catch { return; }
  // Offline, or opened straight from the disk image: nothing to do but try again later.
  autoUpdater.on("error", () => {});
  autoUpdater.on("update-downloaded", (_e, _notes, name) => { ready = name || "new"; onReady(ready); });
  const check = () => { if (!ready) { try { autoUpdater.checkForUpdates(); } catch { /* try again next time */ } } };
  setTimeout(check, FIRST);
  setInterval(check, EVERY);
}

const waiting = () => ready;
function install() {
  if (!ready) return false;
  autoUpdater.quitAndInstall();
  return true;
}

module.exports = { start, waiting, install };
