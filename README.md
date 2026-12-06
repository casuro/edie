<p><img src="assets/logo.svg" alt="Edie" width="72" height="72" /></p>

# Edie

Edie edits video with you. A desktop app where Claude Code lays out your video as small playable clips on a free canvas: ideas, takes to choose between, references, questions. You star, reject, move and comment on single clips, then send it back; Claude answers each comment and makes new takes. When the design is settled, Claude renders full previews that you watch and comment on at a moment.

It runs on **your own Claude subscription** through the Claude Code you already have installed. It never asks for your Claude login and never uses an API key.

## What you need

- macOS (Apple silicon or Intel)
- [Claude Code](https://code.claude.com), signed in with your Claude account: run `claude` once in a terminal and sign in
- [ffmpeg](https://ffmpeg.org): `brew install ffmpeg`
- [Bun](https://bun.sh) to build the app

## Run

```sh
git clone https://github.com/casuro/edie
cd edie
bun install
node node_modules/electron/install.js   # first time only, if Electron's binary is missing
bun run start                           # or: bun run start -- "/path/to/a board folder"
```

Open or create a board folder, describe the video and add your footage, then press **Draft the board**.

## Your subscription, never an API key

The app starts the `claude` command on your machine, as you would in a terminal. To make sure that uses your Claude plan:

- every variable that would switch Claude Code to an API key, a token or another provider is removed from the environment it starts with;
- before each round, `claude auth status` must report a claude.ai login, and the top bar shows your plan;
- a round stops at once if Claude Code reports it would use an API key.

Each person who uses the app runs it on their own plan, signed in with their own account. Usage counts against that plan's limits. See Anthropic's [terms for Claude Code](https://code.claude.com/docs/en/legal-and-compliance) for what your plan covers.

## Product usage data

Edie sends small anonymous usage events (a hashed random install id, the model and effort of a round, how long it took, which features were used), never your prompts, replies, footage, names or paths. Turn it off with `DO_NOT_TRACK=1`. See [TELEMETRY.md](TELEMETRY.md).

## Using it

- **Canvas**: every card is a clip or a still. Hover to play; star (`S`), reject (`R`) or comment. Takes of one idea stack into one card with A/B/C tabs. Enlarge a clip to watch it big and step through the board with the arrow keys.
- **Tools**: select (`V`) or hand (`H`, or hold Space). Double-click for a note, paste an image or a link for a reference, drop files. Select cards and press `⌘G` to group them; drag a group by its name and its cards come along.
- **Claude**: the side panel is the session. Your marks and comments go with your next message. Pick the model and how long it thinks; ask questions while it works and they go when the round ends.
- **Previews**: full renders, newest first, each with its place on disk. Pause where something is off and comment at that moment.

## A board folder

- `board.json`: the board. Claude edits it directly and the app shows each save as it lands.
- `samples/`: the short clips and stills Claude makes. `refs/`: what you paste or drop. `renders/`: full previews.
- `.board/`: rounds, the Claude session, and the snapshot each round's changes are measured against.

Keep boards outside folders iCloud syncs with "Optimize Mac Storage": macOS may offload clips, and an offloaded clip shows black until it downloads again.

## Credits

- Chat parts from [Kokonut UI](https://kokonutui.com) (MIT): AI Prompt, AI Model Selector, AI Loading. The canvas is [React Flow](https://reactflow.dev) (MIT). Icons are [Phosphor](https://phosphoricons.com) (MIT). Type is Funnel Sans and Geist Mono (SIL OFL).
- The Claude mark is Anthropic's, from [svglogos.dev](https://svglogos.dev).
- This project is not made or endorsed by Anthropic.

## License

[MIT](LICENSE)
