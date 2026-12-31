// Worker du catalogue : sert les pages et une copie du catalogue gardée dans KV.
// Le site reste donc en ligne même si la base de données est en pause.
import type { Catalogue, CatalogueProduct } from "../src/lib/types";
import { build, type Shop } from "../src/site/data";
import { draw } from "./draw";

interface Env {
  ASSETS: Fetcher;
  CATALOGUE: KVNamespace;
  SUPABASE_URL: string;
  SUPABASE_KEY: string;
}

// L'adresse du site. Les autres (www, adresse de test) y renvoient ou la citent.
const HOST = "laradent-store.ma";
const SITE = `https://${HOST}`;

const COPIES = { catalogue: "catalogue", descriptions: "descriptions" } as const;
type Copy = keyof typeof COPIES;

async function fromDatabase(env: Env, copy: Copy): Promise<string> {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${COPIES[copy]}`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_KEY, "Content-Type": "application/json" },
    body: "{}",
  });
  const body = await res.text();
  // Une réponse vide ou en erreur ne remplace jamais une bonne copie.
  if (!res.ok || !body.startsWith("{") || (copy === "catalogue" && !body.includes('"slug"'))) {
    throw new Error(`${copy}: ${res.status}`);
  }
  return body;
}

async function save(env: Env, copy: Copy, body: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(body)));
  const version = Array.from(hash.slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
  await env.CATALOGUE.put(copy, body, { metadata: { version } });
  return version;
}

// « force » après un enregistrement dans l'admin : la copie lue pour comparer peut dater d'une minute.
async function refresh(env: Env, force: boolean) {
  await Promise.all((Object.keys(COPIES) as Copy[]).map(async (copy) => {
    const fresh = await fromDatabase(env, copy);
    if (force || fresh !== (await env.CATALOGUE.get(copy))) await save(env, copy, fresh);
  }));
}

async function readCopy(env: Env, copy: Copy): Promise<{ body: string; version: string }> {
  const { value, metadata } = await env.CATALOGUE.getWithMetadata<{ version: string }>(copy);
  if (value) return { body: value, version: metadata?.version ?? "" };
  const body = await fromDatabase(env, copy);
  return { body, version: await save(env, copy, body) };
}
const read = async (env: Env, copy: Copy) => (await readCopy(env, copy)).body;

const json = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

const PAGES: Record<string, [string, string]> = {
  "/": ["Laradent, produits médico-dentaires au Maroc", "Catalogue Laradent : matériaux, instruments et consommables pour cabinets dentaires. Commandez en ligne ou sur WhatsApp."],
  "/commande": ["Ma commande | Laradent", "Votre liste de produits Laradent."],
  "/recherche": ["Recherche | Laradent", "Cherchez un produit dans le catalogue Laradent."],
  "/marques": ["Toutes les marques | Laradent", "Les marques du catalogue Laradent."],
};

function describe(path: string, shop: Shop): { title: string; text: string; product?: CatalogueProduct } | null {
  if (PAGES[path]) return { title: PAGES[path][0], text: PAGES[path][1] };
  const [, kind, slug, extra] = path.split("/");
  if (!slug || extra) return null;
  if (kind === "produit") {
    const p = shop.bySlug.get(slug);
    if (!p) return null;
    const name = p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? `${p.name} ${p.brand}` : p.name;
    return { title: `${name} | Laradent`, text: `${name} : commandez chez Laradent, en ligne ou sur WhatsApp.`, product: p };
  }
  if (kind === "categorie") {
    const c = shop.categoryBySlug.get(slug);
    return c ? { title: `${c.name} | Laradent`, text: `${c.name} : tous les produits du catalogue Laradent.` } : null;
  }
  if (kind === "marque") {
    const b = shop.brands.find((x) => x.slug === slug);
    return b ? { title: `${b.name} | Laradent`, text: `Les produits ${b.name} du catalogue Laradent.` } : null;
  }
  return null;
}

// Gardé en mémoire entre deux visites. Au-delà d'une minute, la page part avec cette copie et la
// suivante est relue derrière ; le navigateur revérifie de toute façon le catalogue à l'ouverture.
type Memory = { shop: Shop; descriptions: string; at: number };
let memory: Memory | null = null;
let shell: string | null = null;

// Un bouton touché avant que la page soit active est retenu, puis appuyé dès qu'elle l'est (src/site/main.tsx).
const EARLY = 'addEventListener("click",window.early=e=>{window.tapped=e.target.closest&&e.target.closest("button")||window.tapped},true)';
let earlyHash: string | null = null;
async function allowEarly(): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(EARLY)));
  return (earlyHash = `'sha256-${btoa(String.fromCharCode(...hash))}'`);
}

async function remember(env: Env): Promise<Memory> {
  const [catalogue, descriptions] = await Promise.all([read(env, "catalogue"), read(env, "descriptions").catch(() => "{}")]);
  return (memory = { shop: build(JSON.parse(catalogue)), descriptions, at: Date.now() });
}
async function recall(env: Env, ctx: ExecutionContext): Promise<Memory> {
  const age = memory ? Date.now() - memory.at : Infinity;
  if (!memory || age > 600_000) return remember(env);
  if (age > 60_000) { memory.at = Date.now() - 1; ctx.waitUntil(remember(env).catch(() => {})); }
  return memory;
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function page(env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const [html, known] = await Promise.all([
    shell ?? env.ASSETS.fetch(new URL("/", url)).then((r) => r.text()).then((t) => (shell = t)),
    recall(env, ctx).catch(() => null),
  ]);
  let meta: ReturnType<typeof describe> = { title: PAGES["/"][0], text: PAGES["/"][1] };
  let body = "", head = `<script>${EARLY}</script><link rel="canonical" href="${escape(SITE + url.pathname)}">`;
  if (known) {
    let { shop, descriptions } = known;
    meta = describe(url.pathname, shop);
    // Peut-être un produit ajouté à l'instant.
    if (!meta) { ({ shop, descriptions } = await remember(env)); meta = describe(url.pathname, shop); }
    const product = meta?.product;
    const text = product ? (JSON.parse(descriptions) as Record<string, string>)[product.id] ?? "" : "";
    try {
      body = draw(shop, url.pathname + url.search, product && { id: product.id, text });
    } catch (error) {
      // Le navigateur sait dessiner la page tout seul.
      console.error("draw", url.pathname, String(error));
    }
    if (product) {
      if (product.images[0]) head += `<meta property="og:image" content="${SITE}/photos/l/${product.images[0]}">`;
      body += `</div><script type="application/json" id="description">${JSON.stringify({ id: product.id, text }).replace(/</g, "\\u003c")}</script><div>`;
    }
  }
  const { title, text } = meta ?? { title: "Page introuvable | Laradent", text: "" };
  const out = html
    .replace(/<title>[^<]*/, () => `<title>${escape(title)}`)
    .replace(/(<meta property="og:title" content=")[^"]*/, (_, a) => a + escape(title))
    .replace(/(<meta (?:name="|property="og:)description" content=")[^"]*/g, (_, a) => a + escape(text))
    .replace("<!--head-->", () => head)
    .replace("<!--page-->", () => body);
  return new Response(out, { status: meta ? 200 : 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate" } });
}

// Les photos du départ sont servies directement par Cloudflare. Ici : celles ajoutées depuis dans l'admin.
async function newPhoto(env: Env, path: string): Promise<Response> {
  if (!/^\/photos\/[sl]\/[\w-]+\.\w+$/.test(path)) return new Response("Photo introuvable", { status: 404 });
  const res = await fetch(`${env.SUPABASE_URL}/storage/v1/object/public${path}`, { cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 31536000, "400-599": 0 } } });
  if (!res.ok) return new Response("Photo introuvable", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(res.body, { headers: { "Content-Type": res.headers.get("Content-Type") ?? "image/webp", "Cache-Control": "public, max-age=31536000, immutable" } });
}

function sitemap(c: Catalogue): Response {
  const paths = ["/", "/marques", ...c.categories.map((x) => `/categorie/${x.slug}`), ...c.products.map((x) => `/produit/${x.slug}`)];
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${SITE}${p}</loc></url>`).join("")}</urlset>`,
    { headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" } },
  );
}

async function handle(req: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const path = url.pathname;
  if (url.hostname === `www.${HOST}` || (url.hostname === HOST && url.protocol === "http:")) return Response.redirect(SITE + path + url.search, 301);

  if (path === "/api/refresh") {
    if (req.method !== "POST") return json('{"error":"method"}', 405);
    const authorization = req.headers.get("Authorization");
    if (!authorization) return json('{"error":"auth"}', 401);
    const check = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/est_admin`, {
      method: "POST",
      headers: { apikey: env.SUPABASE_KEY, Authorization: authorization, "Content-Type": "application/json" },
      body: "{}",
    });
    if (!check.ok || (await check.text()) !== "true") return json('{"error":"auth"}', 403);
    await refresh(env, true);
    return json('{"ok":true}');
  }
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Méthode non autorisée", { status: 405 });
  if (path === "/api/catalogue" || path === "/api/descriptions") {
    try {
      // Toujours revérifié : un produit modifié se voit dès l'ouverture suivante.
      const { body, version } = await readCopy(env, path.slice(5) as Copy);
      const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate", ...(version ? { ETag: `W/"${version}"` } : {}) };
      return version && req.headers.get("If-None-Match")?.includes(version) ? new Response(null, { status: 304, headers }) : new Response(body, { headers });
    } catch {
      return json('{"error":"indisponible"}', 503);
    }
  }
  if (path === "/robots.txt") {
    return new Response(`User-agent: *\nDisallow: /admin/\nDisallow: /commande\nSitemap: ${SITE}/sitemap.xml\n`, { headers: { "Content-Type": "text/plain" } });
  }
  if (path === "/sitemap.xml") return sitemap(JSON.parse(await read(env, "catalogue")));
  if (path.startsWith("/api/")) return json('{"error":"introuvable"}', 404);
  if (path.startsWith("/photos/")) return newPhoto(env, path);
  if (path === "/admin" || path.startsWith("/admin/") || /\.[a-z0-9]+$/i.test(path)) return env.ASSETS.fetch(req);
  if (path.length > 1 && path.endsWith("/")) return Response.redirect(url.origin + path.slice(0, -1) + url.search, 301);
  return page(env, ctx, url);
}

const CSP = (env: Env, script: string) => [
  "default-src 'self'",
  `script-src 'self' ${script}`,
  `img-src 'self' data: blob: ${env.SUPABASE_URL}`,
  `connect-src 'self' ${env.SUPABASE_URL}`,
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    let res: Response;
    try {
      res = await handle(req, env, ctx, url);
    } catch (error) {
      console.error(url.pathname, String(error));
      res = new Response("Un problème est survenu. Rechargez la page.", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    res = new Response(res.body, res);
    res.headers.set("X-Content-Type-Options", "nosniff");
    res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    res.headers.set("Strict-Transport-Security", "max-age=31536000");
    if (res.headers.get("Content-Type")?.includes("text/html")) res.headers.set("Content-Security-Policy", CSP(env, earlyHash ?? (await allowEarly())));
    // L'adresse de test et l'admin restent hors de Google.
    if (url.hostname.endsWith(".workers.dev") || url.pathname.startsWith("/admin")) res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  },
  // Copie rafraîchie chaque heure : garde aussi la base gratuite active.
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(refresh(env, false));
  },
} satisfies ExportedHandler<Env>;
