/**
 * A tiny async mutex used to serialize concurrent operations on a single
 * guild's queue (two users running /djplay at once, a skip racing a stop,
 * etc). Each guild gets its own lock via KeyedMutex so unrelated guilds
 * never block each other.
 */
export class Mutex {
  private tail: Promise<unknown> = Promise.resolve();

  /** Runs `fn` once all previously queued operations on this mutex finish. */
  run<T>(fn: () => Promise<T> | T): Promise<T> {
    const result = this.tail.then(() => fn());
    result.catch(() => undefined);
    this.tail = result.catch(() => undefined);
    return result;
  }
}

/** Lazily creates and reuses one Mutex per string key (e.g. per guild ID). */
export class KeyedMutex {
  private readonly mutexes = new Map<string, Mutex>();

  run<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    let mutex = this.mutexes.get(key);
    if (!mutex) {
      mutex = new Mutex();
      this.mutexes.set(key, mutex);
    }
    return mutex.run(fn);
  }

  delete(key: string): void {
    this.mutexes.delete(key);
  }
}
