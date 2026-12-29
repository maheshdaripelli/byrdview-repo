import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  test: { environment: "node", globals: false },
  resolve: {
    alias: {
      "@freebyrd/kernel": fileURLToPath(
        new URL("./packages/kernel/src/index.ts", import.meta.url),
      ),
      "@freebyrd/contracts": fileURLToPath(
        new URL("./packages/contracts/src/index.ts", import.meta.url),
      ),
      "@freebyrd/runtime-config": fileURLToPath(
        new URL("./packages/runtime-config/src/index.ts", import.meta.url),
      ),
      "@freebyrd/providers": fileURLToPath(
        new URL("./packages/providers/src/index.ts", import.meta.url),
      ),
    },
  },
});
