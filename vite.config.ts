import { defineConfig } from "vite";

// Relative base so the build works on GitHub Pages under /<repo>/; esnext for top-level await in main.ts.
// Hex hashes keep every built file name lowercase (pwa-kit rule for GitHub Pages).
export default defineConfig({ base: "./", build: { target: "esnext", rollupOptions: { output: { hashCharacters: "hex" } } } });
