import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, ".") } },
  test: {
    include: ["tests/**/*.test.ts", "auditor/test/**/*.test.{ts,mjs}"],
    passWithNoTests: true,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // DB tests create their own throwaway databases; run files serially to keep logs readable.
    fileParallelism: false,
  },
});
