import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      "@pureluxe/domain-src": fileURLToPath(new URL("../../packages/domain/src", import.meta.url)),
    },
  },
  test: {
    name: "studio:unit",
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
  },
});
