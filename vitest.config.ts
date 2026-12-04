import agents from "agents/vite";
import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so tests run in Node without the Cloudflare
// plugin or a remote AI binding.
export default defineConfig({
  // Transforms the @callable decorator, as in the app build
  plugins: [agents()],
  test: { include: ["test/**/*.test.ts"] }
});
