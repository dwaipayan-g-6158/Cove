/**
 * A fixed number of slots, handed out in the order they were asked for. A caller can give an AbortSignal: if it fires while the
 * caller is still queued, the caller leaves the queue and `acquire` answers false, so work nobody is waiting for never starts.
 * A caller that got a slot keeps it until it calls `release`, whatever the signal does later.
 */
export interface Slots {
  /** True once a slot is yours (call `release` when done); false if the signal fired first (nothing to release). */
  acquire(signal?: AbortSignal): Promise<boolean>;
  release(): void;
  readonly active: number;
  readonly waiting: number;
}

export function createSlots(max: number): Slots {
  let active = 0;
  const queue: Array<() => void> = [];
  return {
    acquire(signal) {
      if (signal?.aborted) return Promise.resolve(false);
      if (active < max) {
        active++;
        return Promise.resolve(true);
      }
      return new Promise<boolean>((resolve) => {
        // The slot is counted the moment it is handed over, so nobody can slip in between the release and the waiter waking.
        const grant = () => {
          signal?.removeEventListener("abort", giveUp);
          active++;
          resolve(true);
        };
        const giveUp = () => {
          const i = queue.indexOf(grant);
          if (i >= 0) queue.splice(i, 1);
          resolve(false);
        };
        queue.push(grant);
        signal?.addEventListener("abort", giveUp, { once: true });
      });
    },
    release() {
      active--;
      queue.shift()?.();
    },
    get active() {
      return active;
    },
    get waiting() {
      return queue.length;
    },
  };
}
