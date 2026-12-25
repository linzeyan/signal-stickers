import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "./",
  worker: {
    format: "es",
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "shared", test: /src\/(source|canvas|geometry|limits)\.ts$/ }],
        },
      },
    },
  },
  optimizeDeps: { include: ["mediabunny", "gifuct-js", "@lottiefiles/dotlottie-web", "fflate"] },
  build: { outDir: "build/site", target: "es2023" },
  test: { include: ["tests/**/*.test.ts"] },
});
