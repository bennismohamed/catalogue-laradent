import { useEffect, useMemo, useState } from "preact/hooks";
import { photo, plain, plural } from "../lib/shared";
import { CategoryPicker, knownCategories, loadCategories, pathOf, under } from "./categories";
import { db, message, publish, type Product } from "./db";
import { knownProducts, loadAll } from "./products";
import { Bar, Failed, Icon, Loading, open, setGuard, useWide } from "./ui";
import { CategoryTabs } from "./tree";

// Les produits d'une catégorie : en cocher plusieurs pour les ajouter, les retirer ou les déplacer.
// id 0 : les produits sans catégorie.
export function Shelf({ id, adding }: { id: number; adding: boolean }) {
  const wide = useWide();
  const [cats, setCats] = useState(knownProducts() && knownCategories());
  const [list, setList] = useState<Product[]>(knownProducts() ?? []);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const [query, setQuery] = useState("");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);

  const load = async () => {
    setLoadError("");
    try {
      const [c, p] = await Promise.all([loadCategories(true), loadAll()]);
      setCats(c); setList(p);
    } catch (e) { setLoadError(message(e as { message?: string })); }
  };
  useEffect(() => { load(); }, []);
  const n = ticked.size;
  useEffect(() => { setGuard(adding && n ? () => confirm(`Quitter sans ajouter ${n > 1 ? `les ${n} produits cochés` : "le produit coché"} ?`) : null); return () => setGuard(null); }, [adding, n]);

  const me = cats?.find((c) => c.id === id);
  const inside = useMemo(() => {
    const ids = new Set(cats && id ? under(cats, id) : []);
    return (p: Product) => (id ? p.category_ids.some((c) => ids.has(c)) : !p.category_ids.length);
  }, [cats, id]);
  // Le chemin de chaque catégorie sert à la recherche et à l'affichage.
  const paths = useMemo(() => new Map((cats ?? []).map((c) => [c.id, pathOf(cats!, c.id).map((x) => x.name).join(" › ")])), [cats]);
  const all = useMemo(() => list.filter((p) => inside(p) !== adding), [list, inside, adding]);
  const shown = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    return words.length ? all.filter((p) => { const t = plain([p.name, p.brand, ...p.category_ids.map((c) => paths.get(c) ?? "")].join(" ")); return words.every((w) => t.includes(w)); }) : all;
  }, [all, query, paths]);

  const back = adding ? `categories/${id}/produits` : id ? `categories/${id}` : "categories";
  const title = !id ? "Sans catégorie" : me ? (adding ? `Ajouter à ${me.name}` : me.name) : "Produits";
  if (!cats) return <><Bar title={title} back={back} /><main>{loadError ? <Failed text={loadError} retry={load} /> : <Loading />}</main></>;
  if (id && !me) return <><Bar title="Catégories" back="categories" /><main><p class="empty">Cette catégorie n'existe pas.</p></main></>;

  const tick = (p: number) => setTicked((t) => { const s = new Set(t); if (!s.delete(p)) s.add(p); return s; });
  const every = shown.length > 0 && shown.every((p) => ticked.has(p.id));
  const tickAll = () => setTicked((t) => { const s = new Set(t); for (const p of shown) if (every) s.delete(p.id); else s.add(p.id); return s; });

  const arrange = async (from: number | null, to: number | null, done: string) => {
    if (busy) return;
    setBusy(true); setError(""); setInfo("");
    const { error } = await db.rpc("arrange_products", { p_ids: [...ticked], p_from: from, p_to: to });
    if (error) { setError(error.code === "23503" ? "Cette catégorie vient d'être supprimée." : message(error)); setBusy(false); return; }
    const live = await publish();
    setTicked(new Set()); setQuery("");
    setInfo(live ? done : `${done} Le site sera à jour dans l'heure.`);
    await load();
    setBusy(false);
    scrollTo(0, 0);
  };
  const some = plural(n, "produit"), s = n > 1 ? "s" : "";
  const name = (c: number | null) => cats.find((x) => x.id === c)?.name ?? "";
  const remove = () => {
    // D'une sous-catégorie, le produit revient dans la catégorie du dessus.
    const up = me!.parent_id;
    const mine = new Set(under(cats, id));
    const lost = up ? 0 : list.filter((p) => ticked.has(p.id) && p.category_ids.every((c) => mine.has(c))).length;
    if (lost && !confirm(`${plural(lost, "produit")} n'${lost > 1 ? "auront" : "aura"} plus de catégorie. Vous ${lost > 1 ? "les" : "le"} retrouverez dans Catégories, « Sans catégorie ». Continuer ?`)) return;
    arrange(id, up, `${some} retiré${s} de « ${me!.name} ».${up ? ` Toujours dans « ${name(up)} ».` : ""}`);
  };

  return (
    <>
      <Bar title={title} back={back}>{id > 0 && !adding && <button type="button" class="button small" onClick={() => open(`categories/${id}/ajouter`)}><Icon name="plus" />Ajouter</button>}</Bar>
      <main class="shelf">
        {wide && id > 0 && !adding && <CategoryTabs id={id} settings={false} />}
        {(error || loadError) && <p class="error" role="alert">{error || loadError}</p>}
        {info && <p class="ok" role="status">{info}</p>}
        {!id && all.length > 0 && <p class="hint">Ces produits restent visibles dans la recherche et par marque, mais dans aucune catégorie.</p>}
        {all.length > 0 && <input type="search" class="find" placeholder="Nom, marque ou catégorie" aria-label="Chercher un produit" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />}
        {all.length > 0 && <div class="shelf-top"><span class="hint">{plural(shown.length, "produit")}</span>{shown.length > 1 && <button type="button" class="link" onClick={tickAll}>{every ? "Tout décocher" : "Tout cocher"}</button>}</div>}
        {!all.length ? <p class="empty hint">{id ? adding ? "Tous les produits sont déjà dans cette catégorie." : "Aucun produit ici. Le bouton « Ajouter » est en haut." : "Tous les produits ont une catégorie."}</p>
          : !shown.length && <p class="empty hint">Aucun produit trouvé.</p>}
        <ul class="ticks">{shown.map((p) => {
          const where = p.category_ids.filter((c) => c !== id).map((c) => (wide ? paths.get(c)?.split(" › ").pop() : paths.get(c))).filter(Boolean).join(", ");
          return <li key={p.id}><label><input type="checkbox" checked={ticked.has(p.id)} onChange={() => tick(p.id)} />
            <span class="thumb">{p.images[0] && <img src={photo(p.images[0], "s")} alt="" loading="lazy" />}</span>
            <span><strong>{p.name}</strong><small>{p.brand || "Sans marque"}{!p.active && <em> · Masqué</em>}</small>{where && <small>{where}</small>}</span></label></li>;
        })}</ul>
        {n > 0 && <div class="save"><div class={adding || !id ? "" : "two"}>
          {adding ? <button type="button" class="button full" disabled={busy} onClick={() => arrange(null, id, `${some} ajouté${s} à « ${me!.name} ».`)}>{busy ? "Enregistrement…" : `Ajouter ${some}`}</button>
            : id ? <><button type="button" class="button ghost" disabled={busy} onClick={() => setPicking(true)}>Déplacer ({n})</button><button type="button" class="button" disabled={busy} onClick={remove}>{busy ? "Un instant…" : `Retirer (${n})`}</button></>
            : <button type="button" class="button full" disabled={busy} onClick={() => setPicking(true)}>{busy ? "Enregistrement…" : `Ranger ${some}`}</button>}
        </div></div>}
        {picking && <CategoryPicker all={cats} title={id ? "Déplacer vers" : "Ranger dans"} allowed={(c) => c.id !== id} onClose={() => setPicking(false)} onPick={(to) => { if (to) arrange(id || null, to, `${some} ${id ? "déplacé" : "rangé"}${s} dans « ${name(to)} ».`); }} />}
      </main>
    </>
  );
}
