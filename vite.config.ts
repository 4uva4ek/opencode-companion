import { defineConfig } from "vite";

// Older desktop releases and user archives may still live in dist/.
export default defineConfig({ build: { outDir: "build/frontend" } });
