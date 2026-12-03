import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/rules/**/*.rules.test.ts"],
    testTimeout: 15000,
    fileParallelism: false,
  },
});
