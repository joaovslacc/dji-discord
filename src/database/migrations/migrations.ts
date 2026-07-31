export interface Migration {
  id: string;
  sql: string;
}

/**
 * Migrations are embedded as strings (rather than loaded from .sql files at
 * runtime) so the compiled dist/ output never depends on non-.js files
 * being copied alongside it.
 */
export const migrations: Migration[] = [
  {
    id: '001_create_playlists',
    sql: `
      CREATE TABLE IF NOT EXISTS playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_playlists_owner_name
        ON playlists (owner_id, name COLLATE NOCASE);
    `,
  },
  {
    id: '002_create_playlist_tracks',
    sql: `
      CREATE TABLE IF NOT EXISTS playlist_tracks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        playlist_id INTEGER NOT NULL REFERENCES playlists (id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        video_id TEXT NOT NULL,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        duration_seconds INTEGER,
        thumbnail_url TEXT,
        added_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE INDEX IF NOT EXISTS idx_playlist_tracks_playlist_position
        ON playlist_tracks (playlist_id, position);
    `,
  },
];
