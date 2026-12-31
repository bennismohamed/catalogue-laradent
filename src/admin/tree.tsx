import { useEffect, useMemo, useState } from "preact/hooks";
import { plain, plural } from "../lib/shared";
import { kids, knownCategories, loadCategories, pathOf } from "./categories";
import type { AdminCategory } from "./db";
import { knownProducts, products } from "./products";
import { Icon, open } from "./ui";

// Sur ordinateur : toutes les catégories restent visibles à gauche.
export function Tree({ id, home }: { id: number; home: boolean }) {
  const [all, setAll] = useState<AdminCategory[]>(knownCategories() ?? []);
  const [list, setList] = useState(knownProducts() ?? []);
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const [query, setQuery] = useState("");
  useEffect(() => {
    // Relu à chaque changement fait dans la partie droite.
    const update = () => { setAll(knownCategories() ?? []); setList(knownProducts() ?? []); };
    addEventListener("catalogue", update);
    // Une erreur de lecture est déjà montrée à droite.
    Promise.all([loadCategories(), products()]).then(update, () => {});
    return () => removeEventListener("catalogue", update);
  }, []);
  const path = pathOf(all, id).map((c) => c.id).join();
  useEffect(() => { if (path) setOpened((o) => new Set([...o, ...path.split(",").map(Number)])); }, [path]);

  const counts = useMemo(() => {
    const n = new Map<number, number>();
    const up = new Map(all.map((c) => [c.id, pathOf(all, c.id).map((x) => x.id)]));
    for (const p of list) for (const c of new Set(p.category_ids.flatMap((x) => up.get(x) ?? []))) n.set(c, (n.get(c) ?? 0) + 1);
    return n;
  }, [all, list]);
  const orphans = list.filter((p) => !p.category_ids.length).length;
  const words = plain(query).split(/\s+/).filter(Boolean);
  const hit = (c: AdminCategory) => words.every((w) => plain(c.name).includes(w));

  const row = (c: AdminCategory, depth: number, path?: string) => {
    const subs = words.length ? [] : kids(all, c.id), on = opened.has(c.id);
    return (
      <li key={c.id}>
        <div class={`branch${c.id === id && !home ? " on" : ""}`} style={{ paddingLeft: `${depth * 18}px` }}>
          {subs.length ? <button type="button" class="fold" aria-expanded={on} aria-label={`${on ? "Fermer" : "Ouvrir"} ${c.name}`} onClick={() => setOpened((o) => { const s = new Set(o); if (!s.delete(c.id)) s.add(c.id); return s; })}><Icon name={on ? "down" : "next"} /></button> : <span class="fold" />}
          <button type="button" class="leaf" aria-current={c.id === id && !home ? "page" : undefined} onClick={() => open(`categories/${c.id}/produits`)}><span>{c.name}{path && <small>{path}</small>}</span><b>{counts.get(c.id) ?? 0}</b></button>
        </div>
        {on && subs.length > 0 && <ul>{subs.map((x) => row(x, depth + 1))}</ul>}
      </li>
    );
  };
  const found = words.length ? all.filter(hit) : kids(all, null);
  return (
    <aside class="pane tree">
      <input type="search" class="find" placeholder="Chercher une catégorie" aria-label="Chercher une catégorie" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
      <div class={`branch${home && !id ? " on" : ""}`}><button type="button" class="leaf" aria-current={home && !id ? "page" : undefined} onClick={() => open("categories")}><span>Toutes les catégories</span></button></div>
      {orphans > 0 && <div class={`branch${!home && !id ? " on" : ""}`}><button type="button" class="leaf warn" aria-label={`Sans catégorie, ${plural(orphans, "produit")}`} onClick={() => open("categories/0/produits")}><span>Sans catégorie</span><b>{orphans}</b></button></div>}
      <ul class="branches">{found.map((c) => row(c, 0, words.length ? pathOf(all, c.parent_id).map((x) => x.name).join(" › ") : ""))}</ul>
      {words.length > 0 && !found.length && <p class="hint">Aucune catégorie trouvée.</p>}
    </aside>
  );
}

// Les deux côtés d'une catégorie, au-dessus de la partie droite.
export const CategoryTabs = ({ id, settings }: { id: number; settings: boolean }) => (
  <div class="tabs" role="group" aria-label="Partie de la catégorie">
    <button type="button" aria-pressed={!settings} onClick={() => open(`categories/${id}/produits`)}>Produits</button>
    <button type="button" aria-pressed={settings} onClick={() => open(`categories/${id}`)}>Nom et sous-catégories</button>
  </div>
);
