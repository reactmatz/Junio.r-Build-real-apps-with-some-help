import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import pkg from "./package.json" with { type: "json" };

// Fixed port: the .NET host (Debug) loads http://localhost:1430 when Vite is running.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  clearScreen: false,
  base: "./",
  build: { chunkSizeWarningLimit: 6000 },
  server: { port: 1430, strictPort: true, watch: { ignored: ["**/desktop/**"] } },
});
