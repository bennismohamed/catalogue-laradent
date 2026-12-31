import type { Banner, Catalogue, CatalogueProduct, Category } from "../lib/types";
import { byName, plain, slugify } from "../lib/shared";

export type Brand = { name: string; slug: string; count: number };
export type Shop = {
  banners: Banner[];
  products: CatalogueProduct[];
  byId: Map<number, CatalogueProduct>;
  bySlug: Map<string, CatalogueProduct>;
  categories: Category[];
  categoryBySlug: Map<string, Category>;
  children: (id: number | null) => Category[];
  inCategory: (id: number) => CatalogueProduct[];
  brands: Brand[];
  search: (query: string) => CatalogueProduct[];
};

let descriptions: Record<string, string> | null = null;
let loading: Promise<Record<string, string>> | null = null;
// Les descriptions pèsent plus lourd que tout le reste : chargées après la première page.
export function loadDescriptions(): Promise<Record<string, string>> {
  return (loading ??= fetch("/api/descriptions")
    .then((r) => { if (!r.ok) throw new Error("descriptions"); return r.json() as Promise<Record<string, string>>; })
    .then((d) => (descriptions = d), (e) => { loading = null; throw e; }));
}
// Celle du produit ouvert en premier arrive déjà dans la page.
let first: { id: number; text: string } | null = null;
export const setFirst = (value: typeof first) => { first = value; };
export const description = (id: number) => descriptions?.[id] ?? (first?.id === id ? first.text : undefined);

export async function loadShop(): Promise<Shop> {
  const res = await fetch("/api/catalogue");
  if (!res.ok) throw new Error("catalogue");
  return build(await res.json());
}

export function build({ banners = [], categories, products }: Catalogue): Shop {
  const byCat = new Map(categories.map((c) => [c.id, c]));
  // Un produit rangé dans une sous-catégorie appartient aussi à ses parentes.
  const membership = new Map<number, Set<number>>();
  for (const p of products) {
    const all = new Set<number>();
    for (const start of p.cats) for (let c = byCat.get(start); c && !all.has(c.id); c = c.parent ? byCat.get(c.parent) : undefined) all.add(c.id);
    membership.set(p.id, all);
  }
  const lists = new Map<number, CatalogueProduct[]>();
  for (const p of products) for (const id of membership.get(p.id)!) lists.set(id, [...(lists.get(id) ?? []), p]);
  const inCategory = (id: number) => lists.get(id) ?? [];

  const counts = new Map<string, number>();
  for (const p of products) if (p.brand) counts.set(p.brand, (counts.get(p.brand) ?? 0) + 1);
  const brands = [...counts].map(([name, count]) => ({ name, count, slug: slugify(name) })).sort((a, b) => byName(a.name, b.name));

  const words = (s: string) => plain(s).split(/[^a-z0-9.%]+/).filter(Boolean);
  // Préparé à la première recherche, pas au chargement.
  const prepare = () => products.map((p) => ({
    p,
    name: words(p.name),
    joined: words(p.name).join(""),
    other: [...words(p.brand), ...[...membership.get(p.id)!].flatMap((id) => words(byCat.get(id)!.name)), ...p.options.flatMap((o) => o.values.flatMap(words))],
  }));
  let index: ReturnType<typeof prepare>;

  function search(query: string): CatalogueProduct[] {
    const q = words(query);
    if (!q.length) return [];
    index ??= prepare();
    const run = (fuzzy: boolean) => index.map((e) => {
      let score = 0;
      for (const w of q) {
        const stem = w.length > 4 ? w.replace(/[sx]$/, "") : w;
        if (e.name.includes(w)) score += 10;
        else if (e.name.some((n) => n.startsWith(stem))) score += 7;
        else if (e.other.some((n) => n.startsWith(stem))) score += 4;
        else if (w.length > 2 && e.joined.includes(stem)) score += 3;
        else if (w.length > 3 && descriptions && plain(descriptions[e.p.id] ?? "").includes(stem)) score += 1;
        else if (fuzzy && w.length > 3 && [...e.name, ...e.other].some((n) => near(w, n))) score += 2;
        else return null;
      }
      return { p: e.p, score };
    }).filter((r) => r !== null).sort((a, b) => b.score - a.score).map((r) => r.p);
    const exact = run(false);
    // « rely x » pour « RelyX » : le nom collé passe devant.
    const glued = q.join("");
    const joined = q.length > 1 && glued.length > 3 ? index.filter((e) => e.joined.includes(glued)).map((e) => e.p) : [];
    const all = [...new Set([...joined, ...exact])];
    return all.length ? all : run(true);
  }

  return {
    banners,
    products,
    byId: new Map(products.map((p) => [p.id, p])),
    bySlug: new Map(products.map((p) => [p.slug, p])),
    categories,
    categoryBySlug: new Map(categories.map((c) => [c.slug, c])),
    children: (id) => categories.filter((c) => c.parent === id && inCategory(c.id).length),
    inCategory,
    brands,
    search,
  };
}

// Une ou deux fautes de frappe, sur le début du mot (la personne tape encore).
function near(a: string, word: string): boolean {
  const b = word.slice(0, a.length + 1);
  const max = a.length > 6 ? 2 : 1;
  if (b.length < a.length - max) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return Math.min(...row.slice(-3)) <= max;
}
