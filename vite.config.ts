import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// Deux pages : le catalogue public et l'admin (jamais chargé par les clients).
export default defineConfig({
  plugins: [preact()],
  build: { target: "es2020", assetsInlineLimit: 0, rollupOptions: { input: { site: "index.html", admin: "admin/index.html" } } },
});
