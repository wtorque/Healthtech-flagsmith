import Redis from 'ioredis';

// Create Redis client
export const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD || undefined,
  db: parseInt(process.env.REDIS_DB || '0'),
  keyPrefix: process.env.REDIS_PREFIX || 'hospital_os:',
  retryStrategy: () => null, // Don't retry if connection fails
  maxRetriesPerRequest: 1,
  lazyConnect: true, // Don't connect immediately (allows app to start without Redis)
  enableReadyCheck: false,
});

// Handle connection events
redis.on('connect', () => {
  console.log('✅ Redis connected successfully');
});

redis.on('ready', () => {
  console.log('✅ Redis ready for commands');
});

redis.on('error', (err) => {
  // Silently ignore Redis errors in development
  if (process.env.NODE_ENV !== 'production') {
    // Don't log repeated errors
  } else {
    console.error('❌ Redis error:', err.message);
  }
});

redis.on('close', () => {
  if (process.env.NODE_ENV !== 'production') {
    // Silent in development
  } else {
    console.log('⚠️  Redis connection closed');
  }
});

redis.on('reconnecting', () => {
  // Silent in development
});

// Don't try to connect in development without Redis
if (process.env.NODE_ENV === 'production') {
  redis.connect().catch((err) => {
    console.warn('⚠️  Redis not available:', err.message);
    console.log('📝 App will continue without Redis caching');
  });
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  await redis.quit().catch(() => {});
});

process.on('SIGINT', async () => {
  await redis.quit().catch(() => {});
  process.exit(0);
});

export default redis;
