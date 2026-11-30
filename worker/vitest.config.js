import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

export default defineConfig(async () => {
  const migrations = await readD1Migrations('migrations');
  return {
    plugins: [cloudflareTest({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: { bindings: { TEST_MIGRATIONS: migrations, ACCESS_DISABLED: 'test' } },
    })],
    test: { include: ['tests/worker/*.test.js'], setupFiles: ['tests/worker/setup.js'] },
  };
});
