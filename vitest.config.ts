import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so tests run in Node without the Cloudflare
// plugin or a remote AI binding.
export default defineConfig({
  test: { include: ["test/**/*.test.ts"] }
});
