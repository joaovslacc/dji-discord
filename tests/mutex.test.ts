import { describe, expect, it } from 'vitest';
import { KeyedMutex, Mutex } from '../src/shared/utils/mutex.js';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Mutex', () => {
  it('runs queued operations strictly one at a time, in order', async () => {
    const mutex = new Mutex();
    const order: number[] = [];

    const op = (id: number, ms: number) =>
      mutex.run(async () => {
        order.push(id);
        await delay(ms);
        order.push(-id);
      });

    // Fire three operations "simultaneously" — simulates two users adding
    // to the queue at once, or a skip racing a stop.
    await Promise.all([op(1, 20), op(2, 5), op(3, 1)]);

    // Even though op(1) is the slowest, nothing from op(2)/op(3) can start
    // until op(1) fully finishes, because they were all queued in order.
    expect(order).toEqual([1, -1, 2, -2, 3, -3]);
  });

  it('a failing operation does not permanently block the mutex', async () => {
    const mutex = new Mutex();
    await expect(mutex.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');

    const result = await mutex.run(() => 'still works');
    expect(result).toBe('still works');
  });
});

describe('KeyedMutex', () => {
  it('serializes operations for the same key but not across different keys', async () => {
    const mutex = new KeyedMutex();
    const order: string[] = [];

    const guildA = async () => {
      await mutex.run('guild-a', async () => {
        order.push('a-start');
        await delay(15);
        order.push('a-end');
      });
    };
    const guildB = async () => {
      await mutex.run('guild-b', async () => {
        order.push('b-start');
        await delay(1);
        order.push('b-end');
      });
    };

    await Promise.all([guildA(), guildB()]);

    // guild-b (unrelated guild) should be able to finish independently
    // without waiting for guild-a's slower operation.
    expect(order.indexOf('b-end')).toBeLessThan(order.indexOf('a-end'));
  });
});
