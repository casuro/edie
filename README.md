# Board

A free-form review board for video ideas. Claude lays out clip ideas, variants, playable samples, references, quotes and questions on a canvas. You star, reject, move, connect and comment on single cards, then press **Send to Claude**. Claude reads only what changed, answers each comment on its card and adds new takes beside the cards you commented on.

## Run

```sh
bun install
node node_modules/electron/install.js   # first time only, if Electron's binary is missing
bun run start                           # or: bun run start -- "/path/to/board folder"
```

## Your Claude subscription, never an API key

The app runs the `claude` command you already have, signed in with your Claude account. It:

- removes every API key, token and other-provider variable from the environment it starts `claude` with;
- checks `claude auth status` reports a claude.ai login before each run, and shows your plan in the top bar;
- stops a run at once if Claude Code reports it would use an API key (`apiKeySource` other than `none`).

If the pill in the top bar says "Claude not signed in", run `claude` in a terminal and sign in with your Claude account.

## A board folder

- `board.json`: the board. Claude edits it directly; the app shows each save as it lands.
- `samples/`: short clips and stills Claude renders. `refs/`: what you paste or drop on the board.
- `.board/`: rounds, the Claude session, and the snapshot each round's changes are measured against.

## Using it

- Click a card to see it large, star it (`S`), reject it (`R`) and comment on it.
- Double-click the canvas for a note. Paste an image or a link, or drop files, for a reference.
- Drag from a card's right edge to another card to draw an arrow.
- Comments wait until you press **Send to Claude**, so you can go through the whole board first. ⌘ Enter in the side panel sends a message about the whole board too.
