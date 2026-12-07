import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" so the build works on GitHub Pages under /<repo>/
export default defineConfig({
  base: "./",
  plugins: [react()],
  define: { "process.env": {}, global: "globalThis" },
  resolve: { dedupe: ["@solana/web3.js", "@anchor-lang/core", "@solana/spl-token"] },
});
