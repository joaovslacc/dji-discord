import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

loadDotenv();

const booleanFromString = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  DISCORD_TOKEN: z.string().min(1, 'DISCORD_TOKEN is required'),
  DISCORD_CLIENT_ID: z.string().min(1, 'DISCORD_CLIENT_ID is required'),
  DISCORD_DEV_GUILD_ID: z.string().optional(),

  DATABASE_PATH: z.string().default('./data/djidji.db'),

  MAX_PLAYLISTS_PER_USER: z.coerce.number().int().positive().default(25),
  MAX_TRACKS_PER_PLAYLIST: z.coerce.number().int().positive().default(500),
  MAX_QUEUE_SIZE: z.coerce.number().int().positive().default(1000),
  MAX_PLAYLIST_IMPORT_SIZE: z.coerce.number().int().positive().default(100),

  EMPTY_CHANNEL_TIMEOUT_SECONDS: z.coerce.number().int().nonnegative().default(120),
  IDLE_QUEUE_TIMEOUT_SECONDS: z.coerce.number().int().nonnegative().default(180),

  SEARCH_RESULT_COUNT: z.coerce.number().int().min(1).max(10).default(5),
  SEARCH_SELECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  AUTO_PLAY_FIRST_RESULT: booleanFromString,

  QUEUE_PAGE_SIZE: z.coerce.number().int().positive().default(10),

  YTDLP_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  FFMPEG_PATH: z.string().default('ffmpeg'),
  YTDLP_PATH: z.string().optional(),

  // Default playback volume applied to every track (0 = silent, 1 = full
  // input volume, unamplified). Discord clients tend to receive audio at
  // a level that feels loud on the first track, so this defaults below
  // 1.0; users can still turn it up on their own client afterward.
  DEFAULT_VOLUME: z.coerce.number().min(0).max(2).default(0.5),

  // Optional: if set, all slash commands are only accepted in a text channel
  // with this exact name (case-insensitive) in each guild.
  MUSIC_CHANNEL_NAME: z.string().optional(),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

export type Env = z.infer<typeof envSchema>;

/**
 * .env files commonly leave optional variables present but blank (e.g.
 * `YTDLP_PATH=`), which dotenv loads as an empty string rather than
 * omitting the key. An empty string is a "valid" value for z.string(), so
 * `.optional()`/`.default()` would never kick in and callers doing
 * `env.FOO ?? fallback` would silently use `''` instead of the fallback.
 * Normalizing blank values to undefined here fixes that for every field.
 */
function blankToUndefined(source: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(source)) {
    result[key] = value === '' ? undefined : value;
  }
  return result;
}

function loadEnv(): Env {
  const parsed = envSchema.safeParse(blankToUndefined(process.env));
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    // Intentionally use console here: the logger itself depends on env being
    // valid, so we cannot rely on it yet.
    console.error(`Invalid environment configuration:\n${issues}`);
    process.exit(1);
  }
  return parsed.data;
}

export const env = loadEnv();
