import { randomUUID } from 'node:crypto';
import { QueueError } from '../shared/errors/app-error.js';

export type LoopMode = 'off' | 'track' | 'queue';

/** A single track sitting in a guild's queue (or currently playing). */
export interface Track {
  /** Unique id for this specific queue entry (stable even if the same video is queued twice). */
  readonly queueItemId: string;
  readonly videoId: string;
  readonly title: string;
  readonly url: string;
  readonly durationSeconds: number | null;
  readonly thumbnailUrl: string | null;
  readonly author: string | null;
  readonly requestedBy: string;
}

export type TrackInput = Omit<Track, 'queueItemId'>;

function toTrack(input: TrackInput): Track {
  return { ...input, queueItemId: randomUUID() };
}

/**
 * Pure, in-memory representation of a single guild's playback queue.
 *
 * This class has zero dependencies on discord.js or @discordjs/voice so it
 * can be unit tested in isolation. `guild-player.ts` is the thin adapter
 * that drives an actual voice connection/audio player from this state.
 *
 * Every guild owns exactly one instance; the caller (GuildPlayer) is
 * responsible for serializing concurrent mutations (see shared/utils/mutex).
 */
export class GuildQueue {
  private current: Track | undefined;
  private upcoming: Track[] = [];
  private loopMode: LoopMode = 'off';
  private paused = false;

  constructor(private readonly maxQueueSize: number = 1000) {}

  getCurrent(): Track | undefined {
    return this.current;
  }

  getUpcoming(): readonly Track[] {
    return this.upcoming;
  }

  size(): number {
    return this.upcoming.length + (this.current ? 1 : 0);
  }

  isEmpty(): boolean {
    return !this.current && this.upcoming.length === 0;
  }

  getLoopMode(): LoopMode {
    return this.loopMode;
  }

  setLoopMode(mode: LoopMode): void {
    this.loopMode = mode;
  }

  isPaused(): boolean {
    return this.paused;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  totalDurationSeconds(): number {
    const tracks = this.current ? [this.current, ...this.upcoming] : this.upcoming;
    return tracks.reduce((sum, t) => sum + (t.durationSeconds ?? 0), 0);
  }

  private assertCapacity(): void {
    if (this.size() >= this.maxQueueSize) {
      throw new QueueError(
        `The queue is full (max ${this.maxQueueSize} tracks). Remove some tracks before adding more.`,
      );
    }
  }

  /**
   * Adds a track to the end of the queue. If nothing is currently playing,
   * it becomes the current track immediately (position 0 in the result).
   */
  addToEnd(input: TrackInput): { track: Track; position: number } {
    this.assertCapacity();
    const track = toTrack(input);
    if (!this.current) {
      this.current = track;
      return { track, position: 0 };
    }
    this.upcoming.push(track);
    return { track, position: this.upcoming.length };
  }

  /** Inserts a track as the very next one to play after the current track. */
  addNext(input: TrackInput): { track: Track; position: number } {
    this.assertCapacity();
    const track = toTrack(input);
    if (!this.current) {
      this.current = track;
      return { track, position: 0 };
    }
    this.upcoming.unshift(track);
    return { track, position: 1 };
  }

  /**
   * Inserts a track at a specific 1-indexed position within `upcoming`.
   * Position `1` is equivalent to addNext; position `upcoming.length + 1` is
   * equivalent to addToEnd. The currently playing track is never an
   * addressable position.
   */
  addAtPosition(position: number, input: TrackInput): { track: Track; position: number } {
    this.assertCapacity();
    if (!this.current) {
      const track = toTrack(input);
      this.current = track;
      return { track, position: 0 };
    }
    if (!Number.isInteger(position) || position < 1 || position > this.upcoming.length + 1) {
      throw new QueueError(
        `Invalid position ${position}. The queue currently has ${this.upcoming.length} upcoming track(s), so valid positions are 1-${this.upcoming.length + 1}.`,
      );
    }
    const track = toTrack(input);
    this.upcoming.splice(position - 1, 0, track);
    return { track, position };
  }

  /** Removes and returns the upcoming track at a 1-indexed position. */
  removeAt(position: number): Track {
    this.assertValidUpcomingPosition(position);
    const [removed] = this.upcoming.splice(position - 1, 1);
    return removed!;
  }

  /** Moves the upcoming track at `from` to `to` (both 1-indexed). */
  move(from: number, to: number): Track {
    this.assertValidUpcomingPosition(from);
    this.assertValidUpcomingPosition(to);
    const [track] = this.upcoming.splice(from - 1, 1);
    this.upcoming.splice(to - 1, 0, track!);
    return track!;
  }

  private assertValidUpcomingPosition(position: number): void {
    if (!Number.isInteger(position) || position < 1 || position > this.upcoming.length) {
      throw new QueueError(
        this.upcoming.length === 0
          ? 'The queue has no upcoming tracks.'
          : `Invalid position ${position}. Valid positions are 1-${this.upcoming.length}.`,
      );
    }
  }

  /** Randomizes the order of upcoming tracks (current track is untouched). */
  shuffle(rng: () => number = Math.random): void {
    for (let i = this.upcoming.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [this.upcoming[i], this.upcoming[j]] = [this.upcoming[j]!, this.upcoming[i]!];
    }
  }

  /** Removes every upcoming track. The current track (if any) keeps playing. */
  clearUpcoming(): void {
    this.upcoming = [];
  }

  /** Clears everything, including the current track. */
  clearAll(): void {
    this.current = undefined;
    this.upcoming = [];
  }

  /**
   * Called by the player when a track finishes playing on its own (i.e. NOT
   * a manual skip). Honors loop mode: `track` replays the same track,
   * `queue` recycles it to the end of the queue, `off` discards it.
   * Returns the new current track (or undefined if the queue is now empty).
   */
  advanceAfterFinish(): Track | undefined {
    const finished = this.current;
    if (this.loopMode === 'track' && finished) {
      return this.current;
    }
    if (this.loopMode === 'queue' && finished) {
      this.upcoming.push(finished);
    }
    this.current = this.upcoming.shift();
    return this.current;
  }

  /**
   * Called on a manual /skip. Always advances past the current track even
   * under `loop: track`. Under `loop: queue`, the skipped track is still
   * recycled to the end so the queue keeps cycling.
   */
  skip(): Track | undefined {
    const finished = this.current;
    if (this.loopMode === 'queue' && finished) {
      this.upcoming.push(finished);
    }
    this.current = this.upcoming.shift();
    return this.current;
  }

  /**
   * Discards all upcoming tracks before `position` (1-indexed) and the
   * current track, then starts playing the track that was at `position`.
   */
  skipTo(position: number): Track {
    this.assertValidUpcomingPosition(position);
    const target = this.upcoming[position - 1]!;
    this.upcoming.splice(0, position);
    this.current = target;
    return target;
  }
}
