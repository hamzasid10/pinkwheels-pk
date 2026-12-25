import { ApiError } from "./errors.ts";

interface Bucket {
  count: number;
  expiresAt: number;
}

/**
 * Bounded, per-process fixed-window limiter. An outer shared limiter is required
 * for multi-instance deployment; this is defense in depth, not a global quota.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private nextSweep = 0;
  private readonly now: () => number;
  private readonly maxEntries: number;

  constructor(now = Date.now, maxEntries = 10_000) {
    this.now = now;
    this.maxEntries = maxEntries;
  }

  take(key: string, max: number, windowMs: number): void {
    const now = this.now();
    if (now >= this.nextSweep || this.buckets.size >= this.maxEntries) {
      for (const [name, bucket] of this.buckets) {
        if (bucket.expiresAt <= now) this.buckets.delete(name);
      }
      this.nextSweep = now + 60_000;
    }
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.expiresAt <= now) {
      // Never evict a live bucket, which would allow arbitrary-key quota bypass.
      if (!bucket && this.buckets.size >= this.maxEntries) {
        throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again later.", 60);
      }
      bucket = { count: 0, expiresAt: now + windowMs };
      this.buckets.set(key, bucket);
    }
    if (bucket.count >= max) {
      throw new ApiError(
        429,
        "RATE_LIMITED",
        "Too many requests. Try again later.",
        Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000)),
      );
    }
    bucket.count += 1;
  }
}

export async function fingerprint(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}
