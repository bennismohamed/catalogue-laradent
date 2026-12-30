// Worker du catalogue : sert les pages et une copie du catalogue gardée dans KV.
// Le site reste donc en ligne même si la base de données est en pause.
import type { Catalogue, CatalogueProduct } from "../src/lib/types";

interface Env {
  ASSETS: Fetcher;
  CATALOGUE: KVNamespace;
  SUPABASE_URL: string;
  SUPABASE_KEY: string;
}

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

async function refresh(env: Env) {
  await Promise.all((Object.keys(COPIES) as Copy[]).map(async (copy) => {
    const [fresh, current] = await Promise.all([fromDatabase(env, copy), env.CATALOGUE.get(copy)]);
    if (fresh !== current) await env.CATALOGUE.put(copy, fresh);
  }));
}

async function read(env: Env, ctx: ExecutionContext, copy: Copy): Promise<string> {
  const saved = await env.CATALOGUE.get(copy);
  if (saved) return saved;
  const body = await fromDatabase(env, copy);
  ctx.waitUntil(env.CATALOGUE.put(copy, body));
  return body;
}

const json = (body: string, status = 200, cache = "no-store") =>
  new Response(body, { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cache } });

const PHOTOS = (env: Env) => `${env.SUPABASE_URL}/storage/v1/object/public/photos`;

const PAGES: Record<string, [string, string]> = {
  "/": ["Laradent, produits médico-dentaires au Maroc", "Catalogue Laradent : matériaux, instruments et consommables pour cabinets dentaires. Commandez en ligne ou sur WhatsApp."],
  "/commande": ["Ma commande | Laradent", "Votre liste de produits Laradent."],
  "/recherche": ["Recherche | Laradent", "Cherchez un produit dans le catalogue Laradent."],
  "/marques": ["Toutes les marques | Laradent", "Les marques du catalogue Laradent."],
};

const slugify = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function describe(path: string, catalogue: Catalogue): { title: string; text: string; product?: CatalogueProduct } | null {
  if (PAGES[path]) return { title: PAGES[path][0], text: PAGES[path][1] };
  const [, kind, slug, extra] = path.split("/");
  if (!slug || extra) return null;
  if (kind === "produit") {
    const p = catalogue.products.find((x) => x.slug === slug);
    if (!p) return null;
    const name = p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? `${p.name} ${p.brand}` : p.name;
    return { title: `${name} | Laradent`, text: `${name} : commandez chez Laradent, en ligne ou sur WhatsApp.`, product: p };
  }
  if (kind === "categorie") {
    const c = catalogue.categories.find((x) => x.slug === slug);
    return c ? { title: `${c.name} | Laradent`, text: `${c.name} : tous les produits du catalogue Laradent.` } : null;
  }
  if (kind === "marque") {
    const p = catalogue.products.find((x) => x.brand && slugify(x.brand) === slug);
    return p ? { title: `${p.brand} | Laradent`, text: `Les produits ${p.brand} du catalogue Laradent.` } : null;
  }
  return null;
}

async function page(req: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const shell = await env.ASSETS.fetch(new URL("/", url));
  let meta: ReturnType<typeof describe>;
  try {
    meta = describe(url.pathname, JSON.parse(await read(env, ctx, "catalogue")));
  } catch {
    meta = { title: PAGES["/"][0], text: PAGES["/"][1] };
  }
  const found = meta ?? { title: "Page introuvable | Laradent", text: "" };
  const head = [`<link rel="canonical" href="${url.origin}${encodeURI(decodeURI(url.pathname))}">`];
  const image = meta?.product?.images[0];
  if (image) head.push(`<meta property="og:image" content="${PHOTOS(env)}/l/${image}">`);
  const res = new HTMLRewriter()
    .on("title", { element: (e) => { e.setInnerContent(found.title); } })
    .on('meta[name="description"], meta[property="og:description"]', { element: (e) => { e.setAttribute("content", found.text); } })
    .on('meta[property="og:title"]', { element: (e) => { e.setAttribute("content", found.title); } })
    .on("head", { element: (e) => { e.append(head.join(""), { html: true }); } })
    .transform(new Response(shell.body, { status: meta ? 200 : 404, headers: shell.headers }));
  res.headers.delete("ETag");
  res.headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  return res;
}

function sitemap(origin: string, c: Catalogue): Response {
  const paths = ["/", "/marques", ...c.categories.map((x) => `/categorie/${x.slug}`), ...c.products.map((x) => `/produit/${x.slug}`)];
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>`,
    { headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" } },
  );
}

async function handle(req: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const path = url.pathname;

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
    await refresh(env);
    return json('{"ok":true}');
  }
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Méthode non autorisée", { status: 405 });
  if (path === "/api/catalogue" || path === "/api/descriptions") {
    try {
      return json(await read(env, ctx, path.slice(5) as Copy), 200, "public, max-age=60, stale-while-revalidate=86400");
    } catch {
      return json('{"error":"indisponible"}', 503);
    }
  }
  if (path === "/robots.txt") {
    return new Response(`User-agent: *\nDisallow: /admin/\nDisallow: /commande\nSitemap: ${url.origin}/sitemap.xml\n`, { headers: { "Content-Type": "text/plain" } });
  }
  if (path === "/sitemap.xml") return sitemap(url.origin, JSON.parse(await read(env, ctx, "catalogue")));
  if (path.startsWith("/api/")) return json('{"error":"introuvable"}', 404);
  if (path === "/admin" || path.startsWith("/admin/") || /\.[a-z0-9]+$/i.test(path)) return env.ASSETS.fetch(req);
  if (path.length > 1 && path.endsWith("/")) return Response.redirect(url.origin + path.slice(0, -1) + url.search, 301);
  return page(req, env, ctx, url);
}

const CSP = (env: Env) => [
  "default-src 'self'",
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
    if (res.headers.get("Content-Type")?.includes("text/html")) res.headers.set("Content-Security-Policy", CSP(env));
    // L'adresse de test et l'admin restent hors de Google.
    if (url.hostname.endsWith(".workers.dev") || url.pathname.startsWith("/admin")) res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  },
  // Copie rafraîchie chaque heure : garde aussi la base gratuite active.
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(refresh(env));
  },
} satisfies ExportedHandler<Env>;
