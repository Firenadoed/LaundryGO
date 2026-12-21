// lib/rate-limit.ts
// Simple in-memory rate limiter (per server instance; use a shared store
// such as Redis if this ever runs multi-instance).

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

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
  const ip = opts.key ?? getClientIp(request);
  const now = Date.now();

  const bucket = buckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + windowMs });
    return { success: true };
  }

  bucket.count += 1;
  if (bucket.count > limit) return { success: false };
  return { success: true };
}
