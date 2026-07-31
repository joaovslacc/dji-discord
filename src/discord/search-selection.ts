import type { YoutubeTrackMetadata } from '../music/audio-source.js';

export interface PendingSearchEntry {
  userId: string;
  guildId: string;
  voiceChannelId: string;
  textChannelId: string;
  results: YoutubeTrackMetadata[];
  mode: 'play' | 'play-next';
}

interface StoredEntry extends PendingSearchEntry {
  timer: NodeJS.Timeout;
}

/**
 * Tracks in-flight `/djplay <search text>` selection menus so that only the
 * user who ran the command can pick a result, and so stale menus expire
 * automatically instead of accumulating forever.
 */
export class PendingSearchRegistry {
  private readonly entries = new Map<string, StoredEntry>();

  create(key: string, entry: PendingSearchEntry, ttlMs: number, onExpire: () => void): void {
    this.clear(key);
    const timer = setTimeout(() => {
      this.entries.delete(key);
      onExpire();
    }, ttlMs);
    this.entries.set(key, { ...entry, timer });
  }

  get(key: string): PendingSearchEntry | undefined {
    return this.entries.get(key);
  }

  /** Retrieves and removes an entry (used once a selection is made). */
  consume(key: string): PendingSearchEntry | undefined {
    const entry = this.entries.get(key);
    if (entry) {
      clearTimeout(entry.timer);
      this.entries.delete(key);
    }
    return entry;
  }

  clear(key: string): void {
    const entry = this.entries.get(key);
    if (entry) clearTimeout(entry.timer);
    this.entries.delete(key);
  }
}
