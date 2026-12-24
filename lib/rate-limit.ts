// lib/rate-limit.ts
// Shared Postgres-backed rate limiter via Supabase RPC (`public.check_rate_limit`)
// using the public anon key (stateless client, no service_role key), with a
// graceful in-memory fallback when Supabase is unreachable in local dev/tests.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
let cachedClient: SupabaseClient | null = null;
let cachedClientKey = '';

function getPublicSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;

  const cacheKey = `${url}|${anonKey}`;
  if (!cachedClient || cachedClientKey !== cacheKey) {
    cachedClient = createClient(url, anonKey, {
      auth: { persistSession: false },
    });
    cachedClientKey = cacheKey;
  }
  return cachedClient;
}

function rateLimitInMemory(
  key: string,
  limit: number,
  windowMs: number
): { success: boolean } {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { success: true };
  }

  bucket.count += 1;
  if (bucket.count > limit) return { success: false };
  return { success: true };
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'anonymous';
}

export async function rateLimit(
  request: Request,
  opts: { limit?: number; windowMs?: number; key?: string } = {}
): Promise<{ success: boolean }> {
  const limit = opts.limit ?? 10;
  const windowMs = opts.windowMs ?? 60 * 1000;
  let pathname = '';
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    pathname = '';
  }
  const ip = getClientIp(request);
  const key = opts.key ?? (pathname ? `${pathname}:${ip}` : ip);
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));

  const supabase = getPublicSupabaseClient();
  if (supabase) {
    try {
      const { data, error } = await supabase.rpc('check_rate_limit', {
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });

      if (!error && typeof data === 'boolean') {
        return { success: data };
      }

      if (error) {
        console.warn('[rate-limit] RPC check_rate_limit failed, falling back to in-memory:', error.message);
      }
    } catch (err) {
      console.warn('[rate-limit] RPC check_rate_limit threw, falling back to in-memory:', err);
    }
  }

  return rateLimitInMemory(key, limit, windowMs);
}
