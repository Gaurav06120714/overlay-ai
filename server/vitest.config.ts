import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    env: {
      DATABASE_URL: 'postgresql://dummy:5432/dummy',
      JWT_SECRET: 'dummy_secret_for_testing_purposes_123456789',
      // Required + 64-hex-validated in config/env.ts, so tests must provide one
      // or the app process.exit(1)s at boot.
      ENCRYPTION_KEY: '0'.repeat(64),
      NODE_ENV: 'test',
      LOG_LEVEL: 'fatal',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
});
