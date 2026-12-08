# Product usage data

Edie sends small product usage events so we can see how many people use it and which parts help. Your prompts, the agent's replies, your footage, file names, paths, board names, links and your Claude login are never included.

## What is sent

Events go to PostHog under a hashed random install id. On first run Edie makes a random id, keeps it in its app data folder (`telemetry-id`), and only its SHA-256 hash leaves your machine. It never comes from your Claude account.

Every event carries the Edie version, whether it runs from source or a release, the platform, the processor type and the OS version.

| Event | What it adds |
| --- | --- |
| `app.open` | how many boards are in your recent list |
| `board.create` | whether it had a brief, how many source files |
| `board.open` | from the recent list or a folder |
| `turn.completed` | model (one Edie lists, else `custom`), effort, plan type (e.g. `max`), what started the round (first round, message, storyboard, vertical short, ...), outcome, duration, number of helpers, new previews, token counts |
| `render.created` | nothing more |
| `feature.used` | a feature name such as `inspiration.like`, `comment.add` (and where: script, preview, ...), `board.publish`, `board.delete`, `theme.set` |

## Turn it off

- Set `DO_NOT_TRACK=1` or `EDIE_TELEMETRY_ENABLED=false` in your shell profile and restart Edie. `DO_NOT_TRACK` wins over everything. Edie reads your login shell's variables, so this works when it is opened from Finder too.
- CI (`CI`, `GITHUB_ACTIONS`, `GITLAB_CI`, `JENKINS_URL`, ...) turns it off unless `EDIE_TELEMETRY_ENABLED=true`.
- `EDIE_TELEMETRY_HOST` and `EDIE_TELEMETRY_KEY` send events to your own PostHog instead.

When it is off, nothing is sent and no id is made.

## How it is sent

Events are batched (20 at a time, every 10 seconds) and tried again with growing waits for up to 30 minutes if the network fails. Quitting waits at most one second for the last batch. The code is `apps/desktop/electron/telemetry.cjs`.
