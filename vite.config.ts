import { defineConfig, type Plugin } from "vite";
import preact from "@preact/preset-vite";

// Page du catalogue : le style part dans la page et la police est demandée tout de suite,
// donc rien ne retarde le premier affichage.
const inline: Plugin = {
  name: "style-dans-la-page",
  enforce: "post",
  generateBundle(_, bundle) {
    const page = bundle["index.html"];
    if (page?.type !== "asset") throw new Error("index.html absent");
    const font = Object.keys(bundle).find((f) => /figtree-latin-wght-normal.*woff2$/.test(f));
    page.source = String(page.source)
      .replace(/<link rel="stylesheet"[^>]*href="\/([^"]+)"[^>]*>/g, (_, file) => {
        const css = bundle[file];
        if (css?.type !== "asset") throw new Error(`style absent : ${file}`);
        return `<style>${String(css.source)}</style>`;
      })
      .replace("<title>", `<link rel="preload" href="/${font}" as="font" type="font/woff2" crossorigin />\n    <title>`);
  },
};

// Deux pages : le catalogue public et l'admin (jamais chargé par les clients).
export default defineConfig({
  plugins: [preact(), inline],
  build: { target: "es2020", assetsInlineLimit: 0, rollupOptions: { input: { site: "index.html", admin: "admin/index.html" } } },
});
