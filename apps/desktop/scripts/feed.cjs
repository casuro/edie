// Writes the two small files the app reads to learn about a new version (see electron/updater.cjs).
// Run after a build; upload them with the release's zip and dmg files.

const fs = require("node:fs");
const path = require("node:path");
const { version } = require("../package.json");

for (const arch of ["arm64", "x64"]) {
  const url = `https://github.com/casuro/edie/releases/download/v${version}/Edie-${arch}.zip`;
  const feed = { currentRelease: version, releases: [{ version, updateTo: { version, name: version, pub_date: new Date().toISOString(), notes: "", url } }] };
  fs.writeFileSync(path.join(__dirname, "..", "release", `update-${arch}.json`), JSON.stringify(feed, null, 2) + "\n");
}
