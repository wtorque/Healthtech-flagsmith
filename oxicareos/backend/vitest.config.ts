import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: './tests/global-setup.ts',
    fileParallelism: false,
    testTimeout: 20000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgresql://harshh@127.0.0.1:5432/oxicare_os_test?schema=public',
      JWT_SECRET: 'test-jwt-secret',
      JWT_REFRESH_SECRET: 'test-refresh-secret',
      SESSION_SECRET: 'test-session-secret',
      FLAGSMITH_IDENTITY_SALT: 'test-identity-salt',
      FLAGSMITH_SERVER_KEY: '',
      AI_PROVIDER: '',
      AI_SERVICE_URL: '',
      AI_SERVICE_KEY: '',
      RATE_LIMIT_MAX: '100000',
      UPLOAD_DIR: './tests/.uploads',
    },
  },
});
