import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { PassThrough, type Readable } from 'node:stream';
import ytdlpDefault from 'youtube-dl-exec';
import { env } from '../config/environment.js';
import { AudioSourceError } from '../shared/errors/app-error.js';
import { logger } from '../shared/logger/logger.js';
import { withTimeout } from '../shared/utils/timeout.js';

const require = createRequire(import.meta.url);

/**
 * The published type declarations for youtube-dl-exec don't line up with
 * its actual runtime shape for this version (the default export's call
 * signature doesn't resolve under NodeNext module resolution, and
 * `.constants` — used to locate the auto-downloaded yt-dlp binary — isn't
 * declared at all). We fall back to a minimal, manually-declared shape
 * rather than fighting the upstream types.
 */
const youtubeDl = ytdlpDefault as unknown as (
  url: string,
  flags?: Record<string, unknown>,
  options?: Record<string, unknown>,
) => Promise<unknown>;

/** Resolves the yt-dlp binary that youtube-dl-exec downloads on `npm install`. */
function resolveBundledYtDlpPath(): string {
  const packageJsonPath = require.resolve('youtube-dl-exec/package.json');
  const binaryName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  return path.join(path.dirname(packageJsonPath), 'bin', binaryName);
}

export interface YoutubeTrackMetadata {
  videoId: string;
  title: string;
  url: string;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  author: string | null;
}

const URL_PATTERN = /^https?:\/\//i;
const PLAYLIST_ID_PATTERN = /[?&]list=([\w-]+)/i;
const WATCH_PARAM_PATTERN = /[?&]v=/i;

/** True if the input looks like any http(s) URL (not necessarily YouTube). */
export function isUrl(input: string): boolean {
  return URL_PATTERN.test(input.trim());
}

/**
 * True if the URL points at a YouTube playlist (as opposed to a single
 * video). A URL that contains both `list=` and `v=` is treated as a single
 * video *within* a playlist, matching how most users expect `/djplay` to
 * behave when they paste a "watch" link copied while browsing a playlist.
 */
export function isPlaylistUrl(input: string): boolean {
  return PLAYLIST_ID_PATTERN.test(input) && !WATCH_PARAM_PATTERN.test(input);
}

function fallbackThumbnail(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function watchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

interface YtDlpEntry {
  id: string;
  title?: string;
  webpage_url?: string;
  url?: string;
  duration?: number | null;
  thumbnail?: string;
  thumbnails?: Array<{ url: string }>;
  uploader?: string;
  channel?: string;
}

type YtDlpResult = YtDlpEntry | { entries: YtDlpEntry[] };

function hasEntries(result: YtDlpResult): result is { entries: YtDlpEntry[] } {
  return Array.isArray((result as { entries?: unknown }).entries);
}

function mapEntry(entry: YtDlpEntry): YoutubeTrackMetadata {
  const videoId = entry.id;
  return {
    videoId,
    title: entry.title ?? 'Unknown title',
    url: entry.webpage_url ?? watchUrl(videoId),
    durationSeconds:
      typeof entry.duration === 'number' && Number.isFinite(entry.duration)
        ? Math.round(entry.duration)
        : null,
    thumbnailUrl: entry.thumbnail ?? entry.thumbnails?.at(-1)?.url ?? fallbackThumbnail(videoId),
    author: entry.uploader ?? entry.channel ?? null,
  };
}

/** Avoids ever logging full query strings that could contain unnecessary detail. */
function redactQuery(query: string): string {
  return query.length > 120 ? `${query.slice(0, 120)}…` : query;
}

async function dumpJson(
  query: string,
  extraFlags: Record<string, string | boolean | number> = {},
): Promise<YtDlpResult> {
  try {
    const result = await withTimeout(
      youtubeDl(query, {
        dumpSingleJson: true,
        noWarnings: true,
        noCheckCertificates: true,
        preferFreeFormats: true,
        skipDownload: true,
        ...extraFlags,
      }),
      env.YTDLP_TIMEOUT_MS,
      'yt-dlp metadata resolution',
    );
    return result as YtDlpResult;
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), query: redactQuery(query) },
      'yt-dlp resolution failed',
    );
    throw new AudioSourceError(
      'Could not fetch that track from YouTube. It may be unavailable, private, age-restricted, or region-locked.',
      { cause: error },
    );
  }
}

/** Resolves a single video URL, or the first result of a search query. */
export async function resolveSingle(query: string): Promise<YoutubeTrackMetadata> {
  if (isUrl(query)) {
    const data = await dumpJson(query, { noPlaylist: true });
    if (hasEntries(data)) {
      const first = data.entries[0];
      if (!first) throw new AudioSourceError('That link did not contain any playable video.');
      return mapEntry(first);
    }
    return mapEntry(data);
  }

  const data = await dumpJson(`ytsearch1:${query}`, { flatPlaylist: true });
  const entries = hasEntries(data) ? data.entries : [data];
  const first = entries[0];
  if (!first) {
    throw new AudioSourceError(`No results found for "${redactQuery(query)}".`);
  }
  // Flat search results don't include full metadata (duration/thumbnail may
  // be missing); do a second precise lookup by URL for accurate embed data.
  return resolveSingle(watchUrl(first.id));
}

/** Expands a YouTube playlist URL into up to `limit` tracks. */
export async function resolvePlaylist(url: string, limit: number): Promise<YoutubeTrackMetadata[]> {
  const data = await dumpJson(url, { flatPlaylist: true, playlistEnd: limit, yesPlaylist: true });
  const entries = hasEntries(data) ? data.entries : [data];
  if (entries.length === 0) {
    throw new AudioSourceError('That playlist appears to be empty or unavailable.');
  }
  return entries.slice(0, limit).map(mapEntry);
}

/** Runs a text search and returns up to `count` candidate results. */
export async function search(query: string, count: number): Promise<YoutubeTrackMetadata[]> {
  const data = await dumpJson(`ytsearch${count}:${query}`, { flatPlaylist: true });
  const entries = hasEntries(data) ? data.entries : [data];
  if (entries.length === 0) {
    throw new AudioSourceError(`No results found for "${redactQuery(query)}".`);
  }
  return entries.map(mapEntry);
}

export interface AudioStreamHandle {
  stream: Readable;
  stop: () => void;
}

/**
 * Streams a YouTube video's audio as raw PCM (s16le, 48kHz, stereo) ready
 * to hand to @discordjs/voice's createAudioResource with StreamType.Raw.
 *
 * Implementation: yt-dlp writes the best available audio format to stdout,
 * which is piped directly into ffmpeg for transcoding. Nothing is ever
 * written to disk — both processes stream in memory only.
 */
export function createAudioStream(url: string): AudioStreamHandle {
  const ytDlpBinary = env.YTDLP_PATH ?? resolveBundledYtDlpPath();

  const ytDlp = spawn(
    ytDlpBinary,
    [
      url,
      '-f',
      'bestaudio/best',
      '-o',
      '-',
      '--no-playlist',
      '--no-warnings',
      '--quiet',
      '--no-check-certificates',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const ffmpeg = spawn(
    env.FFMPEG_PATH,
    [
      '-analyzeduration',
      '0',
      '-loglevel',
      'error',
      '-i',
      'pipe:0',
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      'pipe:1',
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );

  ytDlp.stdout.pipe(ffmpeg.stdin);

  let ytDlpStderr = '';
  ytDlp.stderr.on('data', (chunk: Buffer) => {
    ytDlpStderr += chunk.toString('utf8').slice(0, 2000);
  });
  let ffmpegStderr = '';
  ffmpeg.stderr.on('data', (chunk: Buffer) => {
    ffmpegStderr += chunk.toString('utf8').slice(0, 2000);
  });

  const output = new PassThrough({ highWaterMark: 1 << 22 });

  const stop = (): void => {
    output.unpipe();
    output.end();
    if (!ytDlp.killed) ytDlp.kill('SIGKILL');
    if (!ffmpeg.killed) ffmpeg.kill('SIGKILL');
  };

  ffmpeg.stdout.pipe(output);

  ytDlp.on('error', (err) => {
    logger.error({ err: err.message }, 'yt-dlp process failed to start');
    output.destroy(new AudioSourceError('Failed to start the YouTube downloader (yt-dlp).'));
    stop();
  });
  ffmpeg.on('error', (err) => {
    logger.error({ err: err.message }, 'ffmpeg process failed to start');
    output.destroy(new AudioSourceError('Failed to start ffmpeg for audio transcoding.'));
    stop();
  });

  ytDlp.on('close', (code) => {
    if (code !== 0 && code !== null) {
      logger.warn({ code, stderr: ytDlpStderr.slice(0, 500) }, 'yt-dlp exited with an error');
    }
  });
  ffmpeg.on('close', (code) => {
    if (code !== 0 && code !== null) {
      logger.warn({ code, stderr: ffmpegStderr.slice(0, 500) }, 'ffmpeg exited with an error');
    }
    output.end();
  });

  return { stream: output, stop };
}
