import { defineConfig } from "vitest/config";
import path from "node:path";

// Standalone test config — avoids loading the React/PWA plugins from
// vite.config.ts and provides a DOM (for localStorage-backed store tests).
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
