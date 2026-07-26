import { Request, Response, NextFunction } from 'express';
import { redis } from '../lib/redis';

export class RateLimiter {
  /**
   * Apply rate limit to a key
   */
  static async limit(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
    try {
      const current = await redis.incr(key);

      if (current === 1) {
        // First request in window, set expiration
        await redis.expire(key, windowSeconds);
      }

      const ttl = await redis.ttl(key);
      const resetAt = Date.now() + (ttl * 1000);

      const allowed = current <= maxRequests;
      const remaining = Math.max(0, maxRequests - current);

      return { allowed, remaining, resetAt };
    } catch (error) {
      // If Redis fails, allow the request (fail open)
      if (process.env.NODE_ENV === 'production') console.error('Rate limit error:', error);
      return { allowed: true, remaining: maxRequests, resetAt: Date.now() + windowSeconds * 1000 };
    }
  }
}

/**
 * Rate limit middleware factory
 */
export function rateLimitMiddleware(
  maxRequests: number = 100,
  windowSeconds: number = 900 // 15 minutes
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    // Get identifier (user ID or IP)
    const userId = (req as any).session?.userId || (req as any).user?.id;
    const identifier = userId || req.ip || 'unknown';
    const key = `rate_limit:${identifier}`;

    const { allowed, remaining, resetAt } = await RateLimiter.limit(
      key,
      maxRequests,
      windowSeconds
    );

    // Add rate limit headers
    res.setHeader('X-RateLimit-Limit', maxRequests.toString());
    res.setHeader('X-RateLimit-Remaining', remaining.toString());
    res.setHeader('X-RateLimit-Reset', resetAt.toString());

    if (!allowed) {
      return res.status(429).json({
        success: false,
        message: 'Too many requests, please try again later.',
        retryAfter: Math.ceil((resetAt - Date.now()) / 1000),
      });
    }

    next();
  };
}

/**
 * Strict rate limit for sensitive endpoints (auth)
 */
export function strictRateLimitMiddleware() {
  return rateLimitMiddleware(5, 900); // 5 requests per 15 minutes
}

/**
 * Rate limit per endpoint
 */
export function endpointRateLimitMiddleware(endpoint: string, maxRequests: number = 20) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const userId = (req as any).session?.userId || (req as any).user?.id;
    const identifier = userId || req.ip || 'unknown';
    const key = `rate_limit:${endpoint}:${identifier}`;

    const { allowed, remaining, resetAt } = await RateLimiter.limit(
      key,
      maxRequests,
      300 // 5 minutes
    );

    res.setHeader('X-RateLimit-Limit', maxRequests.toString());
    res.setHeader('X-RateLimit-Remaining', remaining.toString());
    res.setHeader('X-RateLimit-Reset', resetAt.toString());

    if (!allowed) {
      return res.status(429).json({
        success: false,
        message: `Too many ${endpoint} requests, please try again later.`,
        retryAfter: Math.ceil((resetAt - Date.now()) / 1000),
      });
    }

    next();
  };
}

export default rateLimitMiddleware;
