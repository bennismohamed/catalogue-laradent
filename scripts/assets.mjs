// Publication sans Wrangler connecté : « manifest » liste les fichiers de dist, « upload » les envoie
// avec le jeton court de la session d'envoi (UPLOAD_JWT) et affiche le jeton de fin. Les adresses données après « upload » limitent l'envoi.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname } from "node:path";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
// Le nom d'une photo est déjà l'empreinte de son contenu.
const photoHash = (path) => { const m = path.match(/photos\/([sl])\/([0-9a-f]{16})\.webp$/); return m && m[2] + (m[1] === "s" ? "0" : "1").repeat(16); };
const files = readdirSync("dist", { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && ![".DS_Store", "_headers"].includes(f.name))
  .map((f) => { const path = `${f.parentPath}/${f.name}`, body = readFileSync(path), ext = extname(path); return { url: path.slice(4), body, type: TYPES[ext], hash: photoHash(path) ?? createHash("sha256").update(body.toString("base64") + ext).digest("hex").slice(0, 32) }; });
if (process.argv[2] === "manifest") {
  console.log(JSON.stringify(Object.fromEntries(files.map((f) => [f.url, { hash: f.hash, size: f.body.length }]))));
} else {
  const { account_id } = JSON.parse(readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, ""));
  const unique = [...new Map(files.filter((f) => !process.argv[3] || process.argv.slice(3).includes(f.url)).map((f) => [f.hash, f])).values()];
  const groups = [];
  for (let i = 0; i < unique.length; i += 25) groups.push(unique.slice(i, i + 25));
  const send = async (group, tries = 5) => {
    const form = new FormData();
    for (const f of group) form.append(f.hash, new File([f.body.toString("base64")], f.hash, { type: f.type }), f.hash);
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account_id}/workers/assets/upload?base64=true`, { method: "POST", headers: { Authorization: `Bearer ${process.env.UPLOAD_JWT}` }, body: form }).catch(() => null);
    if (!res || res.status >= 500) { if (tries > 1) return send(group, tries - 1); throw new Error("envoi impossible"); }
    const body = await res.json().catch(() => ({}));
    if (res.status !== 202) console.log(res.status, body.result?.jwt ?? JSON.stringify(body));
  };
  const queue = [...groups];
  await Promise.all([1, 2, 3].map(async () => { while (queue.length) await send(queue.shift()); }));
}
