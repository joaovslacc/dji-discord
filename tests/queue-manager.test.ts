import { describe, expect, it } from 'vitest';
import { GuildQueue, type TrackInput } from '../src/music/queue-manager.js';
import { QueueError } from '../src/shared/errors/app-error.js';

function track(title: string, overrides: Partial<TrackInput> = {}): TrackInput {
  return {
    videoId: title,
    title,
    url: `https://youtube.com/watch?v=${title}`,
    durationSeconds: 100,
    thumbnailUrl: null,
    author: null,
    requestedBy: 'user-1',
    ...overrides,
  };
}

describe('GuildQueue - adding tracks', () => {
  it('starts playing immediately when the queue is empty', () => {
    const queue = new GuildQueue();
    const { position } = queue.addToEnd(track('A'));
    expect(position).toBe(0);
    expect(queue.getCurrent()?.title).toBe('A');
    expect(queue.getUpcoming()).toHaveLength(0);
  });

  it('adds subsequent tracks to the end of the queue', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    const { position } = queue.addToEnd(track('B'));
    queue.addToEnd(track('C'));

    expect(position).toBe(1);
    expect(queue.getUpcoming().map((t) => t.title)).toEqual(['B', 'C']);
  });

  it('addNext inserts right after the current track', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));
    queue.addNext(track('C'));

    expect(queue.getUpcoming().map((t) => t.title)).toEqual(['C', 'B']);
  });

  it('addAtPosition inserts at an exact 1-indexed spot', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));
    queue.addToEnd(track('C'));

    const { position } = queue.addAtPosition(2, track('X'));

    expect(position).toBe(2);
    expect(queue.getUpcoming().map((t) => t.title)).toEqual(['B', 'X', 'C']);
  });

  it('addAtPosition rejects positions outside the valid range', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A')); // becomes current
    queue.addToEnd(track('B')); // upcoming: [B]
    queue.addToEnd(track('C')); // upcoming: [B, C]

    expect(() => queue.addAtPosition(0, track('X'))).toThrow(QueueError);
    expect(() => queue.addAtPosition(3, track('X'))).not.toThrow(); // upcoming.length + 1 (3) is valid (append)
    expect(() => queue.addAtPosition(10, track('Y'))).toThrow(QueueError);
  });

  it('never treats the currently playing track as an addressable position', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('Current'));
    // upcoming is empty; position 1 should mean "insert before nothing", i.e. append.
    const { position } = queue.addAtPosition(1, track('Next'));
    expect(position).toBe(1);
    expect(queue.getCurrent()?.title).toBe('Current');
  });

  it('enforces the max queue size', () => {
    const queue = new GuildQueue(2);
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));
    expect(() => queue.addToEnd(track('C'))).toThrow(QueueError);
  });
});

describe('GuildQueue - removing / moving / shuffling', () => {
  it('removes a track at a given position and shifts the rest', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));
    queue.addToEnd(track('C'));

    const removed = queue.removeAt(1);
    expect(removed.title).toBe('B');
    expect(queue.getUpcoming().map((t) => t.title)).toEqual(['C']);
  });

  it('throws when removing an invalid position', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    expect(() => queue.removeAt(1)).toThrow(QueueError);
  });

  it('moves a track from one position to another', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));
    queue.addToEnd(track('C'));
    queue.addToEnd(track('D'));

    queue.move(3, 1);
    expect(queue.getUpcoming().map((t) => t.title)).toEqual(['D', 'B', 'C']);
  });

  it('shuffle only reorders upcoming tracks, never the current one', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('Current'));
    for (const name of ['A', 'B', 'C', 'D', 'E']) queue.addToEnd(track(name));

    // Deterministic "rng" that reverses the array via a fixed sequence.
    let calls = 0;
    const fixedRng = () => {
      const sequence = [0.9, 0.1, 0.9, 0.1];
      return sequence[calls++ % sequence.length]!;
    };
    queue.shuffle(fixedRng);

    expect(queue.getCurrent()?.title).toBe('Current');
    expect(queue.getUpcoming()).toHaveLength(5);
    expect(new Set(queue.getUpcoming().map((t) => t.title))).toEqual(
      new Set(['A', 'B', 'C', 'D', 'E']),
    );
  });
});

describe('GuildQueue - skip / skip-to', () => {
  it('skip advances to the next track and discards the current one when loop is off', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));

    const next = queue.skip();
    expect(next?.title).toBe('B');
    expect(queue.getUpcoming()).toHaveLength(0);
  });

  it('skip returns undefined when nothing is left to play', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    const next = queue.skip();
    expect(next).toBeUndefined();
    expect(queue.getCurrent()).toBeUndefined();
  });

  it('skipTo discards skipped-over tracks and starts the target track', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));
    queue.addToEnd(track('C'));
    queue.addToEnd(track('D'));

    const target = queue.skipTo(2);
    expect(target.title).toBe('C');
    expect(queue.getCurrent()?.title).toBe('C');
    expect(queue.getUpcoming().map((t) => t.title)).toEqual(['D']);
  });

  it('skipTo rejects an out-of-range position', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));
    expect(() => queue.skipTo(5)).toThrow(QueueError);
  });
});

describe('GuildQueue - loop modes', () => {
  it('loop "track": a natural finish replays the same track', () => {
    const queue = new GuildQueue();
    queue.setLoopMode('track');
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));

    const afterFinish = queue.advanceAfterFinish();
    expect(afterFinish?.title).toBe('A');
    expect(queue.getUpcoming().map((t) => t.title)).toEqual(['B']);
  });

  it('loop "track": a manual skip still advances past the track', () => {
    const queue = new GuildQueue();
    queue.setLoopMode('track');
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));

    const afterSkip = queue.skip();
    expect(afterSkip?.title).toBe('B');
  });

  it('loop "queue": a natural finish recycles the track to the end', () => {
    const queue = new GuildQueue();
    queue.setLoopMode('queue');
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));

    const afterFinish = queue.advanceAfterFinish();
    expect(afterFinish?.title).toBe('B');
    expect(queue.getUpcoming().map((t) => t.title)).toEqual(['A']);
  });

  it('loop "queue": manual skip also recycles the skipped track', () => {
    const queue = new GuildQueue();
    queue.setLoopMode('queue');
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));

    const afterSkip = queue.skip();
    expect(afterSkip?.title).toBe('B');
    expect(queue.getUpcoming().map((t) => t.title)).toEqual(['A']);
  });

  it('loop "off": a natural finish simply drops the finished track', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));

    const afterFinish = queue.advanceAfterFinish();
    expect(afterFinish?.title).toBe('B');
    expect(queue.getUpcoming()).toHaveLength(0);
  });
});

describe('GuildQueue - misc', () => {
  it('computes total duration across current + upcoming, treating unknown durations as 0', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A', { durationSeconds: 100 }));
    queue.addToEnd(track('B', { durationSeconds: null }));
    queue.addToEnd(track('C', { durationSeconds: 50 }));

    expect(queue.totalDurationSeconds()).toBe(150);
  });

  it('clearUpcoming keeps the current track but empties the rest', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));
    queue.clearUpcoming();
    expect(queue.getCurrent()?.title).toBe('A');
    expect(queue.getUpcoming()).toHaveLength(0);
  });

  it('clearAll empties everything', () => {
    const queue = new GuildQueue();
    queue.addToEnd(track('A'));
    queue.addToEnd(track('B'));
    queue.clearAll();
    expect(queue.getCurrent()).toBeUndefined();
    expect(queue.isEmpty()).toBe(true);
  });
});
