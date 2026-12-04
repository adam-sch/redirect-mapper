import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Spaces out request starts per host. Each call to {@link HostGate.wait}
 * reserves the next free slot for the host, so concurrent callers queue up
 * instead of all firing at once.
 */
export class HostGate {
  readonly #defaultDelayMs: number;
  readonly #delays = new Map<string, number>();
  readonly #nextSlot = new Map<string, number>();

  constructor(defaultDelayMs: number) {
    this.#defaultDelayMs = defaultDelayMs;
  }

  /** Overrides the delay for one host, for example from a robots.txt Crawl-delay. */
  setDelay(host: string, delayMs: number): void {
    this.#delays.set(host, delayMs);
  }

  delayFor(host: string): number {
    return this.#delays.get(host) ?? this.#defaultDelayMs;
  }

  async wait(host: string): Promise<void> {
    const delay = this.delayFor(host);
    if (delay <= 0) return;
    const now = Date.now();
    const slot = Math.max(now, this.#nextSlot.get(host) ?? 0);
    this.#nextSlot.set(host, slot + delay);
    if (slot > now) await sleep(slot - now);
  }
}
