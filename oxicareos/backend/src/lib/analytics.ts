import { redis } from './redis';

export class Analytics {
  /**
   * Track active users (sorted set with timestamp)
   */
  static async trackActiveUser(userId: string): Promise<void> {
    try {
      const key = 'analytics:active_users';
      await redis.zadd(key, Date.now(), userId);

      // Remove users inactive for > 30 minutes
      const thirtyMinutesAgo = Date.now() - 30 * 60 * 1000;
      await redis.zremrangebyscore(key, 0, thirtyMinutesAgo);
    } catch (error) {
      if (process.env.NODE_ENV === 'production') console.error('Track active user error:', error);
    }
  }

  /**
   * Get active user count
   */
  static async getActiveUserCount(): Promise<number> {
    try {
      const key = 'analytics:active_users';
      return await redis.zcard(key);
    } catch (error) {
      return 0;
    }
  }

  /**
   * Get list of active users
   */
  static async getActiveUsers(): Promise<string[]> {
    try {
      const key = 'analytics:active_users';
      return await redis.zrange(key, 0, -1);
    } catch (error) {
      return [];
    }
  }

  /**
   * Track API endpoint calls
   */
  static async trackApiCall(endpoint: string, method: string = 'GET'): Promise<void> {
    try {
      const today = new Date().toISOString().split('T')[0];
      const key = `analytics:api:${today}:${method}:${endpoint}`;
      await redis.incr(key);
      await redis.expire(key, 86400 * 7); // Keep for 7 days
    } catch (error) {
      if (process.env.NODE_ENV === 'production') console.error('Track API call error:', error);
    }
  }

  /**
   * Get API call count for endpoint
   */
  static async getApiCallCount(endpoint: string, method: string = 'GET', date?: string): Promise<number> {
    try {
      const day = date || new Date().toISOString().split('T')[0];
      const key = `analytics:api:${day}:${method}:${endpoint}`;
      const count = await redis.get(key);
      return count ? parseInt(count) : 0;
    } catch (error) {
      return 0;
    }
  }

  /**
   * Track operation metrics (appointments created, bills paid, etc.)
   */
  static async incrementMetric(metric: string): Promise<void> {
    try {
      const today = new Date().toISOString().split('T')[0];
      await redis.hincrby(`analytics:metrics:${today}`, metric, 1);
      await redis.expire(`analytics:metrics:${today}`, 86400 * 30); // Keep for 30 days
    } catch (error) {
      if (process.env.NODE_ENV === 'production') console.error('Increment metric error:', error);
    }
  }

  /**
   * Get all metrics for a date
   */
  static async getMetrics(date?: string): Promise<Record<string, number>> {
    try {
      const day = date || new Date().toISOString().split('T')[0];
      const metrics = await redis.hgetall(`analytics:metrics:${day}`);

      // Convert string values to numbers
      const result: Record<string, number> = {};
      for (const [key, value] of Object.entries(metrics)) {
        result[key] = parseInt(value);
      }
      return result;
    } catch (error) {
      return {};
    }
  }

  /**
   * Track specific metric with value
   */
  static async setMetric(metric: string, value: number): Promise<void> {
    try {
      const today = new Date().toISOString().split('T')[0];
      await redis.hset(`analytics:metrics:${today}`, metric, value.toString());
      await redis.expire(`analytics:metrics:${today}`, 86400 * 30);
    } catch (error) {
      console.error('Set metric error:', error);
    }
  }

  /**
   * Get metric value
   */
  static async getMetric(metric: string, date?: string): Promise<number> {
    try {
      const day = date || new Date().toISOString().split('T')[0];
      const value = await redis.hget(`analytics:metrics:${day}`, metric);
      return value ? parseInt(value) : 0;
    } catch (error) {
      return 0;
    }
  }

  /**
   * Track real-time events (for dashboard)
   */
  static async trackEvent(eventType: string, data: any): Promise<void> {
    try {
      const event = {
        type: eventType,
        data,
        timestamp: Date.now(),
      };
      
      // Store in list (latest events)
      await redis.lpush('analytics:events:recent', JSON.stringify(event));
      
      // Keep only last 100 events
      await redis.ltrim('analytics:events:recent', 0, 99);
      
      // Set TTL
      await redis.expire('analytics:events:recent', 3600); // 1 hour
    } catch (error) {
      console.error('Track event error:', error);
    }
  }

  /**
   * Get recent events
   */
  static async getRecentEvents(limit: number = 20): Promise<any[]> {
    try {
      const events = await redis.lrange('analytics:events:recent', 0, limit - 1);
      return events.map(e => JSON.parse(e));
    } catch (error) {
      return [];
    }
  }

  /**
   * Track failed login attempts
   */
  static async trackFailedLogin(identifier: string): Promise<number> {
    try {
      const key = `security:failed_login:${identifier}`;
      const count = await redis.incr(key);
      
      if (count === 1) {
        // First failed attempt, set 15 minute expiration
        await redis.expire(key, 900);
      }
      
      return count;
    } catch (error) {
      return 0;
    }
  }

  /**
   * Check if account is locked due to failed attempts
   */
  static async isAccountLocked(identifier: string): Promise<boolean> {
    try {
      const count = await this.getFailedLoginCount(identifier);
      return count >= 5; // Lock after 5 failed attempts
    } catch (error) {
      return false;
    }
  }

  /**
   * Get failed login count
   */
  static async getFailedLoginCount(identifier: string): Promise<number> {
    try {
      const key = `security:failed_login:${identifier}`;
      const count = await redis.get(key);
      return count ? parseInt(count) : 0;
    } catch (error) {
      return 0;
    }
  }

  /**
   * Clear failed login attempts
   */
  static async clearFailedLogins(identifier: string): Promise<void> {
    try {
      const key = `security:failed_login:${identifier}`;
      await redis.del(key);
    } catch (error) {
      console.error('Clear failed logins error:', error);
    }
  }
}

export default Analytics;
