import type Database from 'better-sqlite3';
import { GuildPlayerManager } from '../music/guild-player.js';
import { PlaylistRepository } from '../playlists/playlist-repository.js';
import { PlaylistService } from '../playlists/playlist-service.js';
import { YoutubeTrackResolver } from '../music/search-service.js';
import { env } from '../config/environment.js';
import type { PendingSearchRegistry } from './search-selection.js';

/**
 * Everything a slash command handler needs, bundled once at startup and
 * passed to every command's execute() function. Keeping this as a plain
 * object (rather than global singletons) makes commands easy to unit test
 * by constructing a fake context.
 */
export interface BotContext {
  db: Database.Database;
  players: GuildPlayerManager;
  playlists: PlaylistService;
  pendingSearches: PendingSearchRegistry;
}

export function createBotContext(
  db: Database.Database,
  pendingSearches: PendingSearchRegistry,
): BotContext {
  const players = new GuildPlayerManager({
    maxQueueSize: env.MAX_QUEUE_SIZE,
    emptyChannelTimeoutMs: env.EMPTY_CHANNEL_TIMEOUT_SECONDS * 1000,
    idleQueueTimeoutMs: env.IDLE_QUEUE_TIMEOUT_SECONDS * 1000,
  });

  const playlists = new PlaylistService(new PlaylistRepository(db), new YoutubeTrackResolver(), {
    maxPlaylistsPerUser: env.MAX_PLAYLISTS_PER_USER,
    maxTracksPerPlaylist: env.MAX_TRACKS_PER_PLAYLIST,
  });

  return { db, players, playlists, pendingSearches };
}
