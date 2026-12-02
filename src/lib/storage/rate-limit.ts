import "server-only";

import { createHash } from "node:crypto";
import { Redis } from "@upstash/redis";
import type { NextRequest } from "next/server";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

const DEFAULT_LIMIT = 20;
const DEFAULT_WINDOW_SECONDS = 600;

interface MemoryWindowEntry {
  count: number;
  resetAtMs: number;
}

const globalForRateLimit = globalThis as typeof globalThis & {
  __tailproofRateLimitMap?: Map<string, MemoryWindowEntry>;
};

function getMemoryMap(): Map<string, MemoryWindowEntry> {
  if (!globalForRateLimit.__tailproofRateLimitMap) {
    globalForRateLimit.__tailproofRateLimitMap = new Map();
  }
  return globalForRateLimit.__tailproofRateLimitMap;
}

function getUpstashClient(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) {
    return null;
  }
  return new Redis({ url, token });
}

export function extractClientIpHash(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const firstForwarded = forwarded ? forwarded.split(",")[0]?.trim() : "";
  const realIp = request.headers.get("x-real-ip")?.trim() ?? "";
  const rawIp = firstForwarded || realIp || "local";

  return createHash("sha256").update(rawIp).digest("hex").slice(0, 16);
}

/**
 * Fixed-window IP rate limiter (default 20 requests / 10 minutes per hashed IP).
 * Uses Upstash Redis INCR + EXPIRE in production and an in-memory Map locally.
 */
export async function checkAnalyzeRateLimit(
  request: NextRequest,
  options: { limit?: number; windowSeconds?: number } = {}
): Promise<RateLimitResult> {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const windowSeconds = options.windowSeconds ?? DEFAULT_WINDOW_SECONDS;
  const nowSec = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(nowSec / windowSeconds);
  const retryAfterSeconds = Math.max(
    1,
    (bucket + 1) * windowSeconds - nowSec
  );
  const ipHash = extractClientIpHash(request);
  const key = `tailproof:ratelimit:analyze:${ipHash}:${bucket}`;

  const redis = getUpstashClient();
  if (redis) {
    try {
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, windowSeconds + 5);
      }
      return {
        allowed: count <= limit,
        limit,
        remaining: Math.max(0, limit - count),
        retryAfterSeconds,
      };
    } catch {
      // Fall through to in-memory limiter if Redis transiently errors
    }
  }

  const map = getMemoryMap();
  const nowMs = Date.now();

  // Opportunistic cleanup of expired buckets
  if (map.size > 500) {
    for (const [k, v] of map.entries()) {
      if (v.resetAtMs <= nowMs) {
        map.delete(k);
      }
    }
  }

  const existing = map.get(key);
  const resetAtMs = (bucket + 1) * windowSeconds * 1000;
  const nextCount =
    existing && existing.resetAtMs > nowMs ? existing.count + 1 : 1;

  map.set(key, { count: nextCount, resetAtMs });

  return {
    allowed: nextCount <= limit,
    limit,
    remaining: Math.max(0, limit - nextCount),
    retryAfterSeconds,
  };
}
