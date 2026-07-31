import type { AppDatabase } from '../database/database.js';

export interface PlaylistRow {
  id: number;
  ownerId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlaylistTrackRow {
  id: number;
  playlistId: number;
  position: number;
  videoId: string;
  title: string;
  url: string;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  addedBy: string;
  createdAt: string;
}

export interface NewPlaylistTrack {
  videoId: string;
  title: string;
  url: string;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  addedBy: string;
}

interface RawPlaylistRow {
  id: number;
  owner_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

interface RawTrackRow {
  id: number;
  playlist_id: number;
  position: number;
  video_id: string;
  title: string;
  url: string;
  duration_seconds: number | null;
  thumbnail_url: string | null;
  added_by: string;
  created_at: string;
}

function mapPlaylist(row: RawPlaylistRow): PlaylistRow {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTrack(row: RawTrackRow): PlaylistTrackRow {
  return {
    id: row.id,
    playlistId: row.playlist_id,
    position: row.position,
    videoId: row.video_id,
    title: row.title,
    url: row.url,
    durationSeconds: row.duration_seconds,
    thumbnailUrl: row.thumbnail_url,
    addedBy: row.added_by,
    createdAt: row.created_at,
  };
}

/**
 * Thin, synchronous data-access layer over SQLite for playlists and their
 * tracks. Contains no business rules (ownership, limits, dedupe) — that
 * lives in playlist-service.ts so it can be unit tested without a real
 * database connection where possible, and so the rules are in one place.
 */
export class PlaylistRepository {
  constructor(private readonly db: AppDatabase) {}

  countPlaylistsByOwner(ownerId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as count FROM playlists WHERE owner_id = ?')
      .get(ownerId) as { count: number };
    return row.count;
  }

  getPlaylistByName(ownerId: string, name: string): PlaylistRow | undefined {
    const row = this.db
      .prepare('SELECT * FROM playlists WHERE owner_id = ? AND name = ? COLLATE NOCASE')
      .get(ownerId, name) as RawPlaylistRow | undefined;
    return row ? mapPlaylist(row) : undefined;
  }

  getPlaylistById(id: number): PlaylistRow | undefined {
    const row = this.db.prepare('SELECT * FROM playlists WHERE id = ?').get(id) as
      RawPlaylistRow | undefined;
    return row ? mapPlaylist(row) : undefined;
  }

  listPlaylistsByOwner(ownerId: string): PlaylistRow[] {
    const rows = this.db
      .prepare('SELECT * FROM playlists WHERE owner_id = ? ORDER BY name COLLATE NOCASE ASC')
      .all(ownerId) as RawPlaylistRow[];
    return rows.map(mapPlaylist);
  }

  createPlaylist(ownerId: string, name: string): PlaylistRow {
    const result = this.db
      .prepare('INSERT INTO playlists (owner_id, name) VALUES (?, ?)')
      .run(ownerId, name);
    return this.getPlaylistById(Number(result.lastInsertRowid))!;
  }

  renamePlaylist(id: number, newName: string): void {
    this.db
      .prepare(
        `UPDATE playlists
         SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`,
      )
      .run(newName, id);
  }

  touchPlaylist(id: number): void {
    this.db
      .prepare(
        `UPDATE playlists SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
      )
      .run(id);
  }

  deletePlaylist(id: number): void {
    // playlist_tracks rows cascade via ON DELETE CASCADE.
    this.db.prepare('DELETE FROM playlists WHERE id = ?').run(id);
  }

  countTracks(playlistId: number): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as count FROM playlist_tracks WHERE playlist_id = ?')
      .get(playlistId) as { count: number };
    return row.count;
  }

  listTracks(playlistId: number): PlaylistTrackRow[] {
    const rows = this.db
      .prepare('SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
      .all(playlistId) as RawTrackRow[];
    return rows.map(mapTrack);
  }

  /** Appends a track at the end of the playlist (position = max + 1). */
  addTrack(playlistId: number, track: NewPlaylistTrack): PlaylistTrackRow {
    const insertAndTouch = this.db.transaction(() => {
      const row = this.db
        .prepare(
          'SELECT COALESCE(MAX(position), 0) + 1 as nextPosition FROM playlist_tracks WHERE playlist_id = ?',
        )
        .get(playlistId) as { nextPosition: number };

      const result = this.db
        .prepare(
          `INSERT INTO playlist_tracks
             (playlist_id, position, video_id, title, url, duration_seconds, thumbnail_url, added_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          playlistId,
          row.nextPosition,
          track.videoId,
          track.title,
          track.url,
          track.durationSeconds,
          track.thumbnailUrl,
          track.addedBy,
        );

      this.touchPlaylist(playlistId);
      return result.lastInsertRowid;
    });

    const insertedId = insertAndTouch();
    const inserted = this.db
      .prepare('SELECT * FROM playlist_tracks WHERE id = ?')
      .get(insertedId) as RawTrackRow;
    return mapTrack(inserted);
  }

  /** Removes the track at `position` and re-numbers the remaining tracks. */
  removeTrackAtPosition(playlistId: number, position: number): PlaylistTrackRow | undefined {
    const removeAndRenumber = this.db.transaction(() => {
      const row = this.db
        .prepare('SELECT * FROM playlist_tracks WHERE playlist_id = ? AND position = ?')
        .get(playlistId, position) as RawTrackRow | undefined;
      if (!row) return undefined;

      this.db.prepare('DELETE FROM playlist_tracks WHERE id = ?').run(row.id);
      this.db
        .prepare(
          `UPDATE playlist_tracks SET position = position - 1
           WHERE playlist_id = ? AND position > ?`,
        )
        .run(playlistId, position);
      this.touchPlaylist(playlistId);
      return row;
    });

    const removed = removeAndRenumber();
    return removed ? mapTrack(removed) : undefined;
  }

  clearTracks(playlistId: number): void {
    this.db.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ?').run(playlistId);
    this.touchPlaylist(playlistId);
  }

  /** Persists a shuffled order for a playlist's tracks. */
  setTrackOrder(playlistId: number, orderedTrackIds: number[]): void {
    const reorder = this.db.transaction(() => {
      const stmt = this.db.prepare('UPDATE playlist_tracks SET position = ? WHERE id = ?');
      orderedTrackIds.forEach((trackId, index) => {
        stmt.run(index + 1, trackId);
      });
      this.touchPlaylist(playlistId);
    });
    reorder();
  }
}
