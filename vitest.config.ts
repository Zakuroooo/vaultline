import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    // Integration tests use a separate database and storage folder so they never touch demo data.
    env: {
      MONGODB_URI: process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017/securedocs_test",
      STORAGE_DIR: "./.test-storage",
      SEED_PASSWORD: "password123",
    },
    fileParallelism: false, // tests share one test DB
    testTimeout: 20000,
  },
});
