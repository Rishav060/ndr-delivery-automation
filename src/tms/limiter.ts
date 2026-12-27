/** Sliding-window rate limiter with two queues, so a person clicking the console is not stuck behind a sync. */
export class RateLimiter {
  private sent: number[] = [];
  private high: (() => void)[] = [];
  private low: (() => void)[] = [];
  private timer: NodeJS.Timeout | null = null;

  private max: number;
  private windowMs: number;

  constructor(max = 28, windowMs = 60_000) { // TMS allows 30; keep a small margin
    this.max = max;
    this.windowMs = windowMs;
  }

  acquire(priority: 'high' | 'low' = 'low'): Promise<void> {
    return new Promise((resolve) => {
      (priority === 'high' ? this.high : this.low).push(resolve);
      this.drain();
    });
  }

  private drain() {
    if (this.timer) return;
    const now = Date.now();
    this.sent = this.sent.filter((t) => now - t < this.windowMs);
    while (this.sent.length < this.max) {
      const next = this.high.shift() ?? this.low.shift();
      if (!next) return;
      this.sent.push(now);
      next();
    }
    if (this.high.length || this.low.length) {
      this.timer = setTimeout(() => { this.timer = null; this.drain(); }, this.windowMs - (now - this.sent[0]) + 5);
    }
  }
}
