import { defineConfig } from "vite";

// Relative base so the build works on GitHub Pages under /<repo>/; esnext for top-level await in main.ts.
export default defineConfig({ base: "./", build: { target: "esnext" } });
