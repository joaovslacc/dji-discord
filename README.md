# DJiDJi — Discord Music Bot

A self-hosted Discord music bot written in TypeScript. It joins a voice channel, plays
audio from YouTube videos, playlists, or search queries, keeps a fully independent
queue per server, and lets users save personal playlists that persist in a local
SQLite database.

## Features

- Slash commands only (no legacy prefix commands).
- Independent playback state per server: voice channel, text channel, current track,
  queue, pause state, loop mode, and voice connection never leak between guilds.
- `/djplay` accepts a YouTube video URL, a YouTube playlist URL, or free text (which
  triggers a YouTube search with a selectable results menu).
- Queue management: play-next, insert at a position, skip, skip-to, remove, move,
  shuffle, clear, loop (off/track/queue), pause/resume, stop, disconnect.
- Personal playlists saved in SQLite: create, delete, list, show, add, remove,
  rename, play, shuffle, clear — each playlist has an owner, and only its owner can
  modify or delete it.
- Rich embeds for now-playing, queue (paginated with buttons), and search results,
  plus quick-access playback buttons (pause/resume, skip, stop, queue) on the
  now-playing message.
- No audio is ever written to disk — YouTube audio is streamed in memory through
  `yt-dlp` and `ffmpeg` directly into Discord's voice connection.
- Auto-disconnect after a configurable period alone in a channel, and after a
  configurable period with an empty queue.
- Structured logging, global error handlers, and per-track error isolation — a
  single unplayable video is skipped with a message instead of crashing the bot.

## Tech stack and why

| Concern                    | Choice                                                             | Why                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Language / runtime         | TypeScript on Node.js 22 (current LTS)                             | Type safety across a fairly large command surface; Node 22 is the active LTS line.                                                |
| Discord API                | `discord.js` v14                                                   | The standard, actively maintained Discord library for Node.                                                                       |
| Voice                      | `@discordjs/voice`                                                 | Official companion library for joining channels and playing audio resources.                                                      |
| YouTube resolution & audio | `yt-dlp` (via the `youtube-dl-exec` npm wrapper) + system `ffmpeg` | See "Why yt-dlp" below.                                                                                                           |
| Database                   | SQLite via `better-sqlite3`                                        | Zero external services to run for a self-hosted bot; synchronous API keeps playlist code simple; easy to back up (it's one file). |
| Validation                 | `zod`                                                              | Validates every environment variable at startup with clear error messages.                                                        |
| Logging                    | `pino` (+ `pino-pretty` in development)                            | Fast structured JSON logging in production, readable output while developing.                                                     |
| Lint/format                | ESLint (flat config, typescript-eslint) + Prettier                 | Standard, actively maintained combo for TS projects.                                                                              |
| Tests                      | Vitest                                                             | Fast, native ESM/TS support, Jest-compatible API.                                                                                 |

### Why yt-dlp instead of a pure-JS YouTube library

Libraries that reimplement YouTube's player/cipher logic in pure JavaScript
(`ytdl-core` and its forks, `play-dl`, etc.) tend to break every time YouTube ships a
player update, and historically several of them have gone through long stretches
without fixes. `yt-dlp` is a very actively maintained fork of `youtube-dl` (frequent
releases, large contributor base) that is generally the fastest project to adapt
when YouTube changes something. Rather than depending on it as a system package the
bot has to assume is present, it uses the `youtube-dl-exec` npm wrapper, which is
itself actively maintained and — as of the version pinned in `package.json` —
downloads the actual `yt-dlp` binary (not the old `youtube-dl`) straight from
`yt-dlp`'s GitHub releases during `npm install`. That keeps the "one library to
resolve/search/stream YouTube" surface small while tracking upstream fixes quickly.

`ffmpeg` is used only to transcode whatever audio stream `yt-dlp` produces into raw
PCM for `@discordjs/voice`; it is expected to be installed on the host (see
Prerequisites) rather than bundled via an npm postinstall download, because
postinstall binary downloads are one of the most common sources of broken installs
behind proxies, in CI, and in minimal Docker base images.

### Known compatibility risk

YouTube can change things at any time in ways that break audio extraction
(`yt-dlp` will usually catch up within days, sometimes hours, but it is not
instantaneous). When that happens, `/djplay` will fail for affected videos with a
clear error message rather than crashing the bot; keeping `yt-dlp` updated
(`npx youtube-dl-exec update`, or reinstalling the `youtube-dl-exec` dependency)
is the usual fix. Age-restricted, region-locked, private, members-only, and
livestream videos may also fail to resolve — this is expected and is not something
the bot attempts to work around (see "Limitations" below).

## Project structure

```
src/
  commands/
    music/            One file per music slash command
    playlist/          The /playlist command (subcommands)
    command.ts         Shared Command interface
  discord/
    client.ts               Discord.js client construction (intents)
    command-loader.ts       Static registry of all commands
    interaction-handler.ts  Routes slash commands / buttons / select menus
    button-handler.ts       Queue pagination + playback control buttons
    select-handler.ts       Search-result select menu handling
    voice-guard.ts          Voice-channel permission checks shared by commands
    voice-state-handler.ts  Empty-channel detection, manual-move tracking
    components.ts           Embeds' buttons/select menus + queue pagination view
    embeds.ts                Embed builders
    context.ts               Wires together the services every command needs
    enqueue-helper.ts        Shared "add a resolved track to a guild's queue" logic
    search-selection.ts      Registry of pending /djplay search selections
  music/
    queue-manager.ts   Pure, dependency-free per-guild queue (unit tested)
    guild-player.ts     Owns a guild's voice connection + audio player + queue
    voice-connection.ts Joins voice channels, handles reconnection
    audio-source.ts     yt-dlp/ffmpeg process orchestration, YouTube metadata
    search-service.ts   Thin service layer over audio-source.ts
  playlists/
    playlist-service.ts     Ownership/limits/dedupe business rules (unit tested)
    playlist-repository.ts  SQLite data access
  database/
    database.ts               Opens the DB, runs migrations
    migrations/migrations.ts  Embedded SQL migrations
  config/
    environment.ts   Validates all environment variables at startup (zod)
  shared/
    errors/    AppError hierarchy (user-facing vs. unexpected errors)
    logger/    pino logger
    utils/     format, sanitize, mutex, pagination, timeout helpers
  index.ts     Entrypoint
scripts/
  register-commands.ts   Registers/updates slash commands with Discord
tests/          Vitest unit tests
```

## Prerequisites

- **Node.js 22** (see `.nvmrc`). Any current Node 20+ LTS will work; 22 is what this
  project targets.
- **ffmpeg** installed and available on `PATH` (or point `FFMPEG_PATH` at a binary).
  - Debian/Ubuntu: `sudo apt-get install ffmpeg`
  - macOS (Homebrew): `brew install ffmpeg`
  - Windows: install from https://ffmpeg.org/download.html and add it to `PATH`.
- **Python 3** available on `PATH` — `yt-dlp` (downloaded automatically for you, see
  below) needs it on some platforms.
- A Discord application + bot token (instructions below).

You do **not** need to install `yt-dlp` yourself: the `youtube-dl-exec` npm
dependency downloads a matching `yt-dlp` binary into `node_modules/` automatically
during `npm install`. If your environment blocks that download (offline install,
strict corporate proxy, locked-down CI), set `YOUTUBE_DL_SKIP_DOWNLOAD=1` before
installing and instead install `yt-dlp` yourself, pointing `YTDLP_PATH` in `.env` at
its location.

## Setting up the Discord application

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications)
   and click **New Application**.
2. Under **Bot**, click **Reset Token** (or **Add Bot** if it's a new app) and copy
   the token — this is your `DISCORD_TOKEN`. Keep it secret; anyone with it can
   control your bot.
3. Still under **Bot**, you do **not** need to enable any privileged gateway
   intents (Presence, Server Members, Message Content) — this bot only uses the
   non-privileged `GUILDS` and `GUILD_VOICE_STATES` intents.
4. Under **General Information**, copy the **Application ID** — this is your
   `DISCORD_CLIENT_ID`.
5. Under **OAuth2 → URL Generator**:
   - Scopes: `bot` and `applications.commands`.
   - Bot permissions: `View Channels`, `Send Messages`, `Embed Links`,
     `Read Message History`, `Connect`, `Speak`, `Use Voice Activity`.
   - Copy the generated URL, open it in a browser, and invite the bot to your
     server.

## Configuration

Copy `.env.example` to `.env` and fill in at least `DISCORD_TOKEN` and
`DISCORD_CLIENT_ID`:

```
cp .env.example .env
```

Every variable is validated at startup (`src/config/environment.ts`); the bot will
refuse to start and print a clear error if something required is missing or the
wrong type. See `.env.example` for the full list with descriptions — it covers
playlist/queue limits, auto-disconnect timeouts, search behavior, and logging.

If you set `DISCORD_DEV_GUILD_ID` to a server ID you own, slash commands registered
via `npm run register-commands` show up in that server instantly. Leave it empty to
register commands globally (Discord can take up to an hour to propagate global
command updates everywhere).

## Running locally

```
npm install
cp .env.example .env   # then fill in DISCORD_TOKEN and DISCORD_CLIENT_ID
npm run register-commands   # registers/updates the slash commands with Discord
npm run dev                 # runs the bot with live reload (tsx)
```

For a production-style run:

```
npm run build
npm run register-commands:prod
npm start
```

## Running with Docker

```
cp .env.example .env   # fill in DISCORD_TOKEN and DISCORD_CLIENT_ID
docker compose up --build
```

The SQLite database is persisted to a `./data` volume on the host so playlists
survive container restarts/rebuilds. Slash commands still need to be registered at
least once — either run `npm run register-commands` locally against the same
Discord application before starting the container, or run it inside the container:

```
docker compose run --rm djidji node dist/scripts/register-commands.js
```

## Control panel

While something is playing, the bot maintains a single message per server —
edited in place rather than reposted — showing the current track, a preview
of the upcoming queue, loop mode, and buttons for pause/resume, skip, stop,
shuffle, and cycling the loop mode. Command replies stay ephemeral (visible
only to whoever ran them) so this panel is the one shared view everyone in
the channel sees.

## Restricting commands to one channel

Set `MUSIC_CHANNEL_NAME` in `.env` to a channel name (e.g. `musicas`) to make
every slash command only work in the text channel with that exact name
(case-insensitive) in each server. Leave it empty to allow commands from any
channel. This does not need a channel ID — just the name as it appears in
Discord.

## Available commands

Playback: `/djplay`, `/play-next`, `/play-position`, `/skip`, `/skip-to`, `/pause`,
`/resume`, `/stop`, `/disconnect`, `/now-playing`, `/queue`, `/remove`, `/clear`,
`/shuffle`, `/move`, `/loop`.

Playlists (`/playlist <subcommand>`): `create`, `delete`, `list`, `show`, `add`,
`remove`, `rename`, `play`, `shuffle`, `clear`.

Voice-channel rules enforced across all playback commands: you must be in a voice
channel to use them, and if the bot is already playing somewhere, you must be in
that same channel to control it — it never automatically follows you to a
different channel while something is playing.

## Development scripts

| Script                           | Purpose                                         |
| -------------------------------- | ----------------------------------------------- |
| `npm run dev`                    | Run the bot with live reload (`tsx watch`)      |
| `npm run build`                  | Type-check and compile to `dist/`               |
| `npm start`                      | Run the compiled bot (`dist/src/index.js`)      |
| `npm run register-commands`      | Register/update slash commands (dev, via `tsx`) |
| `npm run register-commands:prod` | Same, against the compiled output               |
| `npm test`                       | Run the Vitest unit test suite once             |
| `npm run test:watch`             | Run tests in watch mode                         |
| `npm run lint`                   | ESLint, zero warnings allowed                   |
| `npm run lint:fix`               | ESLint with autofix                             |
| `npm run format`                 | Prettier, write mode                            |
| `npm run format:check`           | Prettier, check-only (used in CI)               |

## Testing strategy

The queue (`src/music/queue-manager.ts`) and playlist business rules
(`src/playlists/playlist-service.ts`) have zero dependency on discord.js or a
network connection, so they're covered by fast unit tests in `tests/` that don't
touch Discord or YouTube at all:

- Adding to the end / as next / at a specific position, including invalid-position
  rejection and confirming the currently playing track is never an addressable
  position.
- Remove, move, and shuffle (shuffle is tested with an injected deterministic RNG).
- Skip and skip-to, including all three loop modes (`off`, `track`, `queue`) and
  how a manual skip interacts with each.
- Playlist ownership (can't touch someone else's playlist, same name allowed for
  different users, case-insensitive uniqueness per user).
- Playlist and track count limits.
- The duplicate-request guard that rejects the same create/add request repeated
  within a short window (simulated with `Promise.allSettled` on two "simultaneous"
  calls).
- Basic queue/guild concurrency via the `Mutex`/`KeyedMutex` helpers that every
  guild's playback operations are serialized through.

## Concurrency and stability notes

- Every mutating operation on a guild's player (skip, stop, track-finished,
  reconnect, etc.) runs through a per-guild mutex (`GuildPlayer`'s internal
  `Mutex`), so two near-simultaneous commands — two skips, a stop racing a track
  ending, a reconnect racing a new `/djplay` — are applied one at a time instead of
  corrupting each other.
- A failed track (unavailable, private, region-locked, transient network error)
  is caught, reported in the guild's text channel, and the player automatically
  moves on to the next track — it never crashes the process.
- `unhandledRejection` and `uncaughtException` are both logged globally as a last
  resort; in practice, expected failures (bad user input, an unplayable video, a
  voice hiccup) are caught much closer to their source as an `AppError` and never
  reach these handlers.
- Voice disconnects are distinguished from transient renegotiation (e.g. the bot
  being moved between channels) before tearing down a connection, to avoid
  spawning duplicate connections on transient network blips.

## Limitations

- The current queue is **not** persisted across bot restarts — only saved user
  playlists are. Restarting the process disconnects it from all voice channels.
- Only YouTube is supported as an audio source.
- Audio extraction depends entirely on `yt-dlp` keeping up with YouTube; a small
  fraction of videos (DRM-protected, region-locked, age-restricted without
  authentication, members-only, or livestreams) will not play, by design — this
  bot does not attempt to bypass any access or DRM restrictions.
- Nothing is cached or saved permanently on disk; every play re-streams from
  YouTube, which means repeated plays of the same track cost bandwidth/CPU each
  time.
- `/playlist show` displays up to the first 30 tracks in a playlist; larger
  playlists are noted as truncated rather than paginated.
- There is no per-command cooldown/rate-limiting beyond the playlist
  duplicate-request guard; extremely high command volume in a single server could
  still stress the yt-dlp/ffmpeg pipeline.

## Next steps you might want

- Add more audio sources (SoundCloud, direct audio URLs) behind the same
  `TrackResolver`/`audio-source.ts` abstraction.
- Persist the live queue (e.g. to SQLite) so a restart can resume playback.
- Add slash command autocomplete for playlist names.
- Add per-guild configurable permissions (e.g. restrict playback commands to a
  role) instead of the current "anyone in the server can control playback"
  behavior.
- Add automated integration tests against a disposable Discord test server using a
  bot token, if CI access to Discord's API becomes available.
