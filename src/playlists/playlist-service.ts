import { PlaylistError } from '../shared/errors/app-error.js';
import { sanitizePlaylistName } from '../shared/utils/sanitize.js';
import type { TrackInput } from '../music/queue-manager.js';
import type {
  PlaylistRepository,
  NewPlaylistTrack,
  PlaylistRow,
  PlaylistTrackRow,
} from './playlist-repository.js';

export interface ResolvedTrackInfo {
  videoId: string;
  title: string;
  url: string;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  author: string | null;
}

/** Anything capable of turning a URL or search query into track metadata. */
export interface TrackResolver {
  resolveSingle(query: string): Promise<ResolvedTrackInfo>;
}

export interface PlaylistLimits {
  maxPlaylistsPerUser: number;
  maxTracksPerPlaylist: number;
}

const DEFAULT_DEDUPE_WINDOW_MS = 4000;

/**
 * Business rules for user playlists: ownership, per-user/per-playlist
 * limits, name uniqueness, and guarding against accidental double
 * submission (e.g. a user double-clicking a button or a command being
 * retried). Pure data access lives in PlaylistRepository.
 */
export class PlaylistService {
  private readonly recentRequests = new Map<string, number>();

  constructor(
    private readonly repo: PlaylistRepository,
    private readonly resolver: TrackResolver,
    private readonly limits: PlaylistLimits,
    private readonly dedupeWindowMs: number = DEFAULT_DEDUPE_WINDOW_MS,
  ) {}

  private guardAgainstDuplicateRequest(key: string): void {
    const now = Date.now();
    const last = this.recentRequests.get(key);
    if (last !== undefined && now - last < this.dedupeWindowMs) {
      throw new PlaylistError(
        'That request was just submitted a moment ago — please wait a couple of seconds before trying again.',
      );
    }
    this.recentRequests.set(key, now);
    // Opportunistically clean up old entries so this map doesn't grow forever.
    if (this.recentRequests.size > 1000) {
      for (const [k, ts] of this.recentRequests) {
        if (now - ts > this.dedupeWindowMs) this.recentRequests.delete(k);
      }
    }
  }

  private requireOwnedPlaylist(ownerId: string, name: string): PlaylistRow {
    const playlist = this.repo.getPlaylistByName(ownerId, name);
    if (!playlist) {
      throw new PlaylistError(`You don't have a playlist named "${name}".`);
    }
    if (playlist.ownerId !== ownerId) {
      throw new PlaylistError('You can only modify your own playlists.');
    }
    return playlist;
  }

  createPlaylist(ownerId: string, rawName: string): PlaylistRow {
    this.guardAgainstDuplicateRequest(`create:${ownerId}:${rawName}`);
    const name = sanitizePlaylistName(rawName);

    if (this.repo.getPlaylistByName(ownerId, name)) {
      throw new PlaylistError(`You already have a playlist named "${name}".`);
    }

    const count = this.repo.countPlaylistsByOwner(ownerId);
    if (count >= this.limits.maxPlaylistsPerUser) {
      throw new PlaylistError(
        `You've reached the maximum of ${this.limits.maxPlaylistsPerUser} playlists. Delete one before creating another.`,
      );
    }

    return this.repo.createPlaylist(ownerId, name);
  }

  deletePlaylist(ownerId: string, name: string): void {
    const playlist = this.requireOwnedPlaylist(ownerId, name);
    this.repo.deletePlaylist(playlist.id);
  }

  listPlaylists(ownerId: string): PlaylistRow[] {
    return this.repo.listPlaylistsByOwner(ownerId);
  }

  getPlaylistDetail(
    ownerId: string,
    name: string,
  ): { playlist: PlaylistRow; tracks: PlaylistTrackRow[] } {
    const playlist = this.requireOwnedPlaylist(ownerId, name);
    return { playlist, tracks: this.repo.listTracks(playlist.id) };
  }

  renamePlaylist(ownerId: string, currentName: string, rawNewName: string): PlaylistRow {
    const playlist = this.requireOwnedPlaylist(ownerId, currentName);
    const newName = sanitizePlaylistName(rawNewName);

    const existing = this.repo.getPlaylistByName(ownerId, newName);
    if (existing && existing.id !== playlist.id) {
      throw new PlaylistError(`You already have a playlist named "${newName}".`);
    }

    this.repo.renamePlaylist(playlist.id, newName);
    return this.repo.getPlaylistById(playlist.id)!;
  }

  async addTrack(ownerId: string, playlistName: string, query: string): Promise<PlaylistTrackRow> {
    const playlist = this.requireOwnedPlaylist(ownerId, playlistName);
    this.guardAgainstDuplicateRequest(`add:${ownerId}:${playlist.id}:${query}`);

    const trackCount = this.repo.countTracks(playlist.id);
    if (trackCount >= this.limits.maxTracksPerPlaylist) {
      throw new PlaylistError(
        `"${playlist.name}" has reached the maximum of ${this.limits.maxTracksPerPlaylist} tracks.`,
      );
    }

    const resolved = await this.resolver.resolveSingle(query);

    const newTrack: NewPlaylistTrack = {
      videoId: resolved.videoId,
      title: resolved.title,
      url: resolved.url,
      durationSeconds: resolved.durationSeconds,
      thumbnailUrl: resolved.thumbnailUrl,
      addedBy: ownerId,
    };
    return this.repo.addTrack(playlist.id, newTrack);
  }

  removeTrack(ownerId: string, playlistName: string, position: number): PlaylistTrackRow {
    const playlist = this.requireOwnedPlaylist(ownerId, playlistName);
    const removed = this.repo.removeTrackAtPosition(playlist.id, position);
    if (!removed) {
      throw new PlaylistError(`"${playlist.name}" has no track at position ${position}.`);
    }
    return removed;
  }

  clearPlaylist(ownerId: string, playlistName: string): void {
    const playlist = this.requireOwnedPlaylist(ownerId, playlistName);
    this.repo.clearTracks(playlist.id);
  }

  shufflePlaylist(ownerId: string, playlistName: string, rng: () => number = Math.random): void {
    const playlist = this.requireOwnedPlaylist(ownerId, playlistName);
    const tracks = this.repo.listTracks(playlist.id);
    const ids = tracks.map((t) => t.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    }
    this.repo.setTrackOrder(playlist.id, ids);
  }

  /** Loads a playlist's tracks as queue-ready TrackInput objects. */
  getPlayableTracks(ownerId: string, playlistName: string, requestedBy: string): TrackInput[] {
    const playlist = this.requireOwnedPlaylist(ownerId, playlistName);
    const tracks = this.repo.listTracks(playlist.id);
    return tracks.map((t) => ({
      videoId: t.videoId,
      title: t.title,
      url: t.url,
      durationSeconds: t.durationSeconds,
      thumbnailUrl: t.thumbnailUrl,
      author: null,
      requestedBy,
    }));
  }
}
