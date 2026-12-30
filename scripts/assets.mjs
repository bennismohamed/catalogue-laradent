// Publication sans Wrangler connecté : « manifest » liste les fichiers de dist, « upload » les envoie
// avec le jeton court de la session d'envoi (UPLOAD_JWT), et affiche le jeton de fin.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname } from "node:path";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const files = readdirSync("dist", { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== ".DS_Store")
  .map((f) => { const path = `${f.parentPath}/${f.name}`, body = readFileSync(path), ext = extname(path); return { url: path.slice(4), body, type: TYPES[ext], hash: createHash("sha256").update(body.toString("base64") + ext).digest("hex").slice(0, 32) }; });
if (process.argv[2] === "manifest") console.log(JSON.stringify(Object.fromEntries(files.map((f) => [f.url, { hash: f.hash, size: f.body.length }]))));
else {
  const form = new FormData();
  for (const hash of new Set(files.map((f) => f.hash))) {
    const f = files.find((x) => x.hash === hash);
    form.append(hash, new File([f.body.toString("base64")], hash, { type: f.type }), hash);
  }
  const { account_id } = JSON.parse(readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, ""));
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account_id}/workers/assets/upload?base64=true`, { method: "POST", headers: { Authorization: `Bearer ${process.env.UPLOAD_JWT}` }, body: form });
  console.log(res.status, await res.text());
}
