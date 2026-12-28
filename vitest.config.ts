import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      main: "./worker/index.ts",
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { bindings: { EMAIL_TO_CONSOLE: "1", MIGRATIONS: await readD1Migrations("migrations") } },
    }),
  ],
}));
