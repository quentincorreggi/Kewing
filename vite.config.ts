import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages serves the build under https://<user>.github.io/Kewing/, so
// production assets need a `/Kewing/` base prefix. Dev keeps `/` so links
// and HMR work as usual.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: command === "build" ? "/Kewing/" : "/",
  server: {
    host: true,
    port: 5173,
  },
}));
