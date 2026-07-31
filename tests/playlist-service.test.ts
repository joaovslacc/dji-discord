import { describe, expect, it } from 'vitest';
import { openDatabase, type AppDatabase } from '../src/database/database.js';
import { PlaylistRepository } from '../src/playlists/playlist-repository.js';
import {
  PlaylistService,
  type ResolvedTrackInfo,
  type TrackResolver,
} from '../src/playlists/playlist-service.js';
import { PlaylistError } from '../src/shared/errors/app-error.js';

class FakeResolver implements TrackResolver {
  calls: string[] = [];

  async resolveSingle(query: string): Promise<ResolvedTrackInfo> {
    this.calls.push(query);
    return {
      videoId: `id-${query}`,
      title: `Title for ${query}`,
      url: `https://youtube.com/watch?v=id-${query}`,
      durationSeconds: 120,
      thumbnailUrl: null,
      author: 'Some Channel',
    };
  }
}

function createService(
  overrides: Partial<{ maxPlaylistsPerUser: number; maxTracksPerPlaylist: number }> = {},
) {
  const db: AppDatabase = openDatabase(':memory:');
  const repo = new PlaylistRepository(db);
  const resolver = new FakeResolver();
  const service = new PlaylistService(
    repo,
    resolver,
    { maxPlaylistsPerUser: 3, maxTracksPerPlaylist: 3, ...overrides },
    0, // disable the dedupe window by default; individual tests override via a fresh instance
  );
  return { db, repo, resolver, service };
}

describe('PlaylistService - ownership', () => {
  it('lets a user create, list, and delete their own playlist', () => {
    const { service } = createService();
    const created = service.createPlaylist('user-1', 'Road Trip');
    expect(created.name).toBe('Road Trip');
    expect(service.listPlaylists('user-1')).toHaveLength(1);

    service.deletePlaylist('user-1', 'Road Trip');
    expect(service.listPlaylists('user-1')).toHaveLength(0);
  });

  it('allows two different users to use the same playlist name', () => {
    const { service } = createService();
    service.createPlaylist('user-1', 'Favorites');
    expect(() => service.createPlaylist('user-2', 'Favorites')).not.toThrow();
  });

  it('rejects a duplicate playlist name for the same user (case-insensitive)', () => {
    const { service } = createService();
    service.createPlaylist('user-1', 'Favorites');
    expect(() => service.createPlaylist('user-1', 'favorites')).toThrow(PlaylistError);
  });

  it('prevents a user from deleting a playlist that belongs to someone else', () => {
    const { service } = createService();
    service.createPlaylist('user-1', 'Mine');
    expect(() => service.deletePlaylist('user-2', 'Mine')).toThrow(PlaylistError);
  });

  it('prevents a user from adding tracks to a playlist they do not own', async () => {
    const { service } = createService();
    service.createPlaylist('user-1', 'Mine');
    await expect(service.addTrack('user-2', 'Mine', 'some song')).rejects.toThrow(PlaylistError);
  });
});

describe('PlaylistService - limits', () => {
  it('enforces the maximum number of playlists per user', () => {
    const { service } = createService({ maxPlaylistsPerUser: 2 });
    service.createPlaylist('user-1', 'One');
    service.createPlaylist('user-1', 'Two');
    expect(() => service.createPlaylist('user-1', 'Three')).toThrow(PlaylistError);
  });

  it('enforces the maximum number of tracks per playlist', async () => {
    const { service } = createService({ maxTracksPerPlaylist: 2 });
    service.createPlaylist('user-1', 'Small');
    await service.addTrack('user-1', 'Small', 'song 1');
    await service.addTrack('user-1', 'Small', 'song 2');
    await expect(service.addTrack('user-1', 'Small', 'song 3')).rejects.toThrow(PlaylistError);
  });
});

describe('PlaylistService - track operations', () => {
  it('adds, removes, and re-numbers tracks correctly', async () => {
    const { service } = createService();
    service.createPlaylist('user-1', 'List');
    await service.addTrack('user-1', 'List', 'a');
    await service.addTrack('user-1', 'List', 'b');
    await service.addTrack('user-1', 'List', 'c');

    const removed = service.removeTrack('user-1', 'List', 2);
    expect(removed.title).toBe('Title for b');

    const { tracks } = service.getPlaylistDetail('user-1', 'List');
    expect(tracks.map((t) => t.title)).toEqual(['Title for a', 'Title for c']);
    expect(tracks.map((t) => t.position)).toEqual([1, 2]);
  });

  it('clears every track without deleting the playlist', async () => {
    const { service } = createService();
    service.createPlaylist('user-1', 'List');
    await service.addTrack('user-1', 'List', 'a');
    service.clearPlaylist('user-1', 'List');
    expect(service.getPlaylistDetail('user-1', 'List').tracks).toHaveLength(0);
  });

  it('renaming to an already-used name for the same user fails', () => {
    const { service } = createService();
    service.createPlaylist('user-1', 'A');
    service.createPlaylist('user-1', 'B');
    expect(() => service.renamePlaylist('user-1', 'A', 'B')).toThrow(PlaylistError);
  });
});

describe('PlaylistService - duplicate-request guard', () => {
  it('rejects an identical create request submitted twice within the dedupe window', () => {
    const db = openDatabase(':memory:');
    const repo = new PlaylistRepository(db);
    const service = new PlaylistService(repo, new FakeResolver(), {
      maxPlaylistsPerUser: 10,
      maxTracksPerPlaylist: 10,
    }); // default dedupe window applies

    service.createPlaylist('user-1', 'Quick Click');
    // Same exact create request repeated immediately (e.g. a double-tapped
    // button or a network retry) should be rejected as a duplicate, not
    // treated as "name already exists" or silently ignored.
    expect(() => service.createPlaylist('user-1', 'Quick Click')).toThrow(PlaylistError);
  });

  it('rejects two near-simultaneous /playlist add calls for the same query', async () => {
    const db = openDatabase(':memory:');
    const repo = new PlaylistRepository(db);
    const service = new PlaylistService(repo, new FakeResolver(), {
      maxPlaylistsPerUser: 10,
      maxTracksPerPlaylist: 10,
    });
    service.createPlaylist('user-1', 'List');

    const results = await Promise.allSettled([
      service.addTrack('user-1', 'List', 'same song'),
      service.addTrack('user-1', 'List', 'same song'),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(service.getPlaylistDetail('user-1', 'List').tracks).toHaveLength(1);
  });
});
