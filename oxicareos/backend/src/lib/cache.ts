import { redis } from './redis';

export class CacheService {
  private static isRedisAvailable = true;

  /**
   * Check if Redis is available
   */
  private static async checkRedis(): Promise<boolean> {
    if (!this.isRedisAvailable) return false;
    
    try {
      await redis.ping();
      return true;
    } catch {
      this.isRedisAvailable = false;
      return false;
    }
  }

  /**
   * Get value from cache
   */
  static async get<T>(key: string): Promise<T | null> {
    if (!(await this.checkRedis())) return null;

    try {
      const data = await redis.get(key);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      console.error('Cache get error:', error);
      return null;
    }
  }

  /**
   * Set value in cache with TTL
   */
  static async set(key: string, value: any, ttlSeconds: number = 3600): Promise<void> {
    if (!(await this.checkRedis())) return;

    try {
      await redis.setex(key, ttlSeconds, JSON.stringify(value));
    } catch (error) {
      console.error('Cache set error:', error);
    }
  }

  /**
   * Delete key from cache
   */
  static async del(key: string): Promise<void> {
    if (!(await this.checkRedis())) return;

    try {
      await redis.del(key);
    } catch (error) {
      console.error('Cache del error:', error);
    }
  }

  /**
   * Invalidate all keys matching pattern
   */
  static async invalidatePattern(pattern: string): Promise<void> {
    if (!(await this.checkRedis())) return;

    try {
      const keys = await redis.keys(pattern);
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    } catch (error) {
      console.error('Cache invalidate error:', error);
    }
  }

  /**
   * Check if key exists
   */
  static async exists(key: string): Promise<boolean> {
    if (!(await this.checkRedis())) return false;

    try {
      const result = await redis.exists(key);
      return result === 1;
    } catch (error) {
      return false;
    }
  }

  /**
   * Increment counter
   */
  static async incr(key: string): Promise<number> {
    if (!(await this.checkRedis())) return 0;

    try {
      return await redis.incr(key);
    } catch (error) {
      console.error('Cache incr error:', error);
      return 0;
    }
  }

  /**
   * Set expiration on key
   */
  static async expire(key: string, seconds: number): Promise<void> {
    if (!(await this.checkRedis())) return;

    try {
      await redis.expire(key, seconds);
    } catch (error) {
      console.error('Cache expire error:', error);
    }
  }

  // Domain-specific cache methods

  /**
   * Cache patient list
   */
  static async cachePatientList(page: number, data: any): Promise<void> {
    await this.set(`patients:page:${page}`, data, 300); // 5 minutes
  }

  static async getCachedPatientList(page: number): Promise<any> {
    return await this.get(`patients:page:${page}`);
  }

  static async invalidatePatientCache(): Promise<void> {
    await this.invalidatePattern('patients:*');
  }

  /**
   * Cache doctor schedule
   */
  static async cacheDoctorSchedule(doctorId: string, data: any): Promise<void> {
    await this.set(`doctor:${doctorId}:schedule`, data, 1800); // 30 minutes
  }

  static async getCachedDoctorSchedule(doctorId: string): Promise<any> {
    return await this.get(`doctor:${doctorId}:schedule`);
  }

  static async invalidateDoctorCache(doctorId?: string): Promise<void> {
    if (doctorId) {
      await this.invalidatePattern(`doctor:${doctorId}:*`);
    } else {
      await this.invalidatePattern('doctor:*');
    }
  }

  /**
   * Cache appointment list
   */
  static async cacheAppointmentList(filters: string, data: any): Promise<void> {
    await this.set(`appointments:${filters}`, data, 300); // 5 minutes
  }

  static async getCachedAppointmentList(filters: string): Promise<any> {
    return await this.get(`appointments:${filters}`);
  }

  static async invalidateAppointmentCache(): Promise<void> {
    await this.invalidatePattern('appointments:*');
  }

  /**
   * Cache dashboard stats
   */
  static async cacheDashboardStats(data: any): Promise<void> {
    await this.set('dashboard:stats', data, 60); // 1 minute (frequently updated)
  }

  static async getCachedDashboardStats(): Promise<any> {
    return await this.get('dashboard:stats');
  }

  /**
   * Cache medicine inventory
   */
  static async cacheMedicineList(data: any): Promise<void> {
    await this.set('pharmacy:medicines', data, 600); // 10 minutes
  }

  static async getCachedMedicineList(): Promise<any> {
    return await this.get('pharmacy:medicines');
  }

  static async invalidateMedicineCache(): Promise<void> {
    await this.invalidatePattern('pharmacy:*');
  }
}

export default CacheService;
