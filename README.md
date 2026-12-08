<p align="center">
  <img src="./apps/desktop/assets/logo.svg" width="80" height="80" alt="Edie logo" />
</p>

<h1 align="center">Edie</h1>

<p align="center">
  <a href="https://edie.studio"><strong>Website</strong></a> ·
  <a href="#install">Install</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="./TELEMETRY.md">Usage data</a> ·
  <a href="https://github.com/casuro/edie/issues">Issues</a>
</p>

Edie is a free video studio for Mac that works with the AI agent you already have: Claude or Codex. Say what you want to make and drop in your footage. The agent names the board, finds inspiration, and writes a script. You like, dislike and comment, and the agent turns it into a storyboard of small playable clips, then into full previews you watch and comment on at the exact moment.

It runs on **your own AI subscription**: a Claude plan through Claude Code, or a ChatGPT plan through Codex. No API key, no Edie account.

## What you get

- **Script first.** A new board starts as a script with inspiration beside it: real references, each with its picture and source. Like the ones that fit; the agent follows them.
- **A board, not a timeline.** The storyboard is a free canvas of clips, stills, notes and takes to choose between. Comment on one clip and only that clip changes.
- **Previews with comments at a moment.** Pause where something is off and say what to change. Vertical cuts play in a phone view.
- **One cut, every format.** Ask for a vertical short of a finished cut for TikTok, Reels and Shorts; the agent plans it on the board before rendering.
- **Watch the agent work.** Its steps show as it goes, and on Claude its research helpers show as lanes; ask questions mid-round and they go when it ends.
- **You stay in charge.** When the agent wants to run a command or use a tool it has not been allowed, Edie shows a card to allow or deny.
- **Your files stay yours.** A board is a plain folder on your Mac: `board.json`, your clips, the renders.
- **Open.** MIT licensed.

## Install

Download Edie for macOS:

- [Apple silicon](https://github.com/casuro/edie/releases/latest/download/Edie-arm64.dmg)
- [Intel](https://github.com/casuro/edie/releases/latest/download/Edie-x64.dmg)

Open the disk image and drag Edie to Applications. Edie updates itself: when a new version is ready, an **Update** button appears in the top bar.

You also need:

- One agent signed in to your plan:
  - [Claude Code](https://claude.com/product/claude-code): run `claude` once in a terminal and sign in with your Claude account, or
  - [Codex](https://developers.openai.com/codex/cli): `npm install -g @openai/codex`, then `codex login` with your ChatGPT account
- [ffmpeg](https://ffmpeg.org): `brew install ffmpeg`

### Build from source

With [Bun](https://bun.sh):

```sh
git clone https://github.com/casuro/edie
cd edie/apps/desktop
bun install
node node_modules/electron/install.js   # first time only, if Electron's binary is missing
bun run start                           # or: bun run start -- "/path/to/a board folder"
```

## How it works

1. **Start.** On the home screen, say what you want to make and drop in footage. Pick the model, Claude or GPT, and how long it thinks.
2. **Script.** The agent names the board, researches, and writes the script. Edit any line, comment on it, and like or dislike inspiration.
3. **Storyboard.** Press **Storyboard it** and the script becomes clips on a canvas. Star (`S`), reject (`R`) or comment on a clip; select (`V`) or pan (`H`, or hold Space); `⌘G` groups. Takes of one idea stack as A/B/C.
4. **Previews.** When the board is settled, the agent renders full cuts. Comment at a moment, make a vertical short, and mark the board published.

Your marks and comments go with your next message. **Don't send** keeps them on the board without sending.

## Your subscription, never an API key

Edie starts the `claude` or `codex` command on your Mac, as you would in a terminal. The model you pick decides which: a GPT model runs on Codex, the rest on Claude Code. To be sure a round uses your plan:

- every variable that would switch the agent to an API key, a token or another provider is removed from the environment it starts with;
- before each round the agent must report a plan login (`claude auth status` a claude.ai login, `codex login status` a ChatGPT login), and the top bar shows the plan in use;
- a Claude round stops at once if Claude Code reports it would use an API key; a Codex round is started so that only a ChatGPT login is accepted.

Usage counts against your plan's limits. See [Anthropic's](https://code.claude.com/docs/en/legal-and-compliance) and OpenAI's terms for what your plan covers. On Codex, research is done by the agent itself; the side-by-side research scouts are a Claude Code feature.

## A board folder

- `board.json`: the board. The agent edits it directly and Edie shows each save as it lands.
- `samples/`: the clips and stills the agent makes. `refs/`: what you paste or drop. `renders/`: full previews.
- `.board/`: rounds, the agent's session, and what was last sent.

New boards go in `~/Movies/Edie`. Keep boards out of folders iCloud syncs with "Optimize Mac Storage": macOS may offload a clip, and it shows black until it downloads again.

## Product usage data

Edie sends small anonymous usage events (a hashed random install id, the model and effort of a round, how long it took, which features were used), never your prompts, replies, footage, names or paths. Turn it off with `DO_NOT_TRACK=1`. [TELEMETRY.md](./TELEMETRY.md) lists every event.

## Releasing

For maintainers. A release is a signed, notarized build uploaded to a GitHub release; installed copies find it there.

1. Set the new `version` in `apps/desktop/package.json`.
2. With a Developer ID Application certificate in the keychain and `APPLE_API_KEY`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` set for notarization, run `bun run dist` in `apps/desktop`.
3. Create the release `v<version>` and upload from `apps/desktop/release`: both `.dmg` files, both `.zip` files and both `update-*.json` files.

## Feedback and contributing

- Found a bug? [Open an issue](https://github.com/casuro/edie/issues) with the steps to see it.
- Small, focused pull requests are welcome. For anything bigger, open an issue first.

## Credits

- Chat parts from [Kokonut UI](https://kokonutui.com) (MIT): AI Prompt, AI Model Selector, AI Loading, Agent Lanes. The canvas is [React Flow](https://reactflow.dev) (MIT). Icons are [Phosphor](https://phosphoricons.com) (MIT). Type is Funnel Sans and Geist Mono (SIL OFL).
- The Claude mark is Anthropic's, from [svglogos.dev](https://svglogos.dev), and the OpenAI mark is OpenAI's. Edie is not made or endorsed by Anthropic or OpenAI.

## License

The source code is licensed under the [MIT License](./LICENSE). The license covers the code, not the Edie name or logo: if you publish a fork, give it your own name and branding.
