import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { byName, dirhams, photo, plain, plural, slugify } from "../lib/shared";
import { loadBrands } from "./brands";
import { CategoryPicker, forgetCategories, knownCategories, loadCategories, pathOf, under } from "./categories";
import { db, message, publish, type AdminCategory, type Product } from "./db";
import { uploadPhoto } from "./image";
import { Choices, withTyped, type Choice } from "./options";
import { Bar, Failed, Icon, Loading, open, setGuard, useWide } from "./ui";

const FIELDS = "id,slug,name,brand,description,options,images,category_ids,active,price";
let cache: Product[] | null = null;
const VIEW = { query: "", filter: "all", brand: "", category: 0, y: 0 };
let view = VIEW;
export const forgetProducts = () => { cache = null; forgetCategories(); view = VIEW; };

// Déjà lus : affichés tout de suite, puis relus.
export const knownProducts = () => cache;
export const products = async () => cache ?? (await loadAll());
export async function loadAll(): Promise<Product[]> {
  const all: Product[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from("products").select(FIELDS).order("id", { ascending: false }).range(from, from + 499);
    if (error) throw error;
    all.push(...(data as Product[]));
    if (data.length < 500) break;
  }
  cache = all;
  dispatchEvent(new Event("catalogue"));
  return all;
}

const FILTERS: [string, string, (p: Product) => boolean][] = [
  ["all", "Tous", () => true],
  ["hidden", "Masqués", (p) => !p.active],
  ["text", "Sans description", (p) => !p.description.trim()],
  ["photo", "Sans photo", (p) => !p.images.length],
  ["category", "Sans catégorie", (p) => !p.category_ids.length],
  ["price", "Avec un prix", (p) => p.price !== null],
];

export function Products() {
  const [list, setList] = useState(cache);
  const [error, setError] = useState("");
  const [query, setQuery] = useState(view.query);
  const [filter, setFilter] = useState(view.filter);
  const wide = useWide();
  const [brand, setBrand] = useState(view.brand);
  const [category, setCategory] = useState(view.category);
  const [cats, setCats] = useState(knownCategories() ?? []);
  useEffect(() => { if (wide) loadCategories().then(setCats, () => {}); }, [wide]);
  const load = () => { setError(""); loadAll().then(setList, (e) => { if (!cache) setError(message(e)); }); };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (list) scrollTo(0, view.y); }, [!list]);
  view = { ...view, query, filter, brand, category };

  const shown = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const keep = FILTERS.find((f) => f[0] === filter)![2];
    const inside = wide && category ? new Set(under(cats, category)) : null;
    return (list ?? []).filter((p) => keep(p) && (!wide || !brand || p.brand === brand) && (!inside || p.category_ids.some((c) => inside.has(c))) && words.every((w) => plain(`${p.name} ${p.brand}`).includes(w)));
  }, [list, query, filter, wide, brand, category, cats]);
  const brands = useMemo(() => [...new Set((list ?? []).map((p) => p.brand).filter(Boolean))].sort(byName), [list]);
  // Marque ou catégorie renommée ou supprimée depuis : le filtre ne cache plus tout.
  useEffect(() => {
    if (list && brand && !brands.includes(brand)) setBrand("");
    if (cats.length && category && !cats.some((c) => c.id === category)) setCategory(0);
  }, [list, cats]);
  const names = useMemo(() => new Map(cats.map((c) => [c.id, c.name])), [cats]);
  const go = (id: number) => { view.y = scrollY; open(`produits/${id}`); };

  return (
    <>
      <Bar title="Produits"><button type="button" class="button small" onClick={() => open("produits/nouveau")}><Icon name="plus" />Ajouter</button></Bar>
      <main>
        <div class="find-row">
          <input type="search" class="find" placeholder="Nom ou marque" aria-label="Chercher un produit" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
          <select class={filter === "all" ? "" : "on"} aria-label="Filtrer les produits" value={filter} onChange={(e) => setFilter(e.currentTarget.value)}>{FILTERS.map(([k, name, test]) => <option key={k} value={k}>{name}{list && k !== "all" ? ` (${list.filter(test).length})` : ""}</option>)}</select>
          {wide && <><select class={brand ? "on" : ""} aria-label="Marque" value={brand} onChange={(e) => setBrand(e.currentTarget.value)}><option value="">Toutes les marques</option>{brands.map((b) => <option key={b} value={b}>{b}</option>)}</select>
            <select class={category ? "on" : ""} aria-label="Catégorie" value={category} onChange={(e) => setCategory(Number(e.currentTarget.value))}><option value={0}>Toutes les catégories</option>{cats.filter((c) => !c.parent_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></>}
        </div>
        {error ? <Failed text={error} retry={load} /> : !list ? <Loading /> : (
          <><p class="hint count">{plural(shown.length, "produit")}</p>
            {wide ? shown.length > 0 && <table class="table"><thead><tr><th>Produit</th><th>Marque</th><th>Catégories</th><th class="num">Prix</th><th>Sur le site</th></tr></thead>
              <tbody>{shown.map((p) => (
                <tr key={p.id} onClick={() => go(p.id)}>
                  <td><div class="cell"><span class="thumb">{p.images[0] && <img src={photo(p.images[0], "s")} alt="" loading="lazy" />}</span><button type="button" onClick={(e) => { e.stopPropagation(); go(p.id); }}>{p.name}</button></div></td>
                  <td>{p.brand || <span class="none">Sans marque</span>}</td>
                  <td>{p.category_ids.map((c) => names.get(c)).filter(Boolean).join(", ") || <span class="none">Sans catégorie</span>}</td>
                  <td class="num">{p.price === null ? <span class="none">Aucun</span> : dirhams(p.price)}</td>
                  <td><span class={`state${p.active ? "" : " off"}`}>{p.active ? "Visible" : "Masqué"}</span></td>
                </tr>))}</tbody></table>
            : <ul class="products">{shown.map((p) => (
              <li key={p.id}><button type="button" onClick={() => go(p.id)}>
                <span class="thumb">{p.images[0] && <img src={photo(p.images[0], "s")} alt="" loading="lazy" />}</span>
                <span><strong>{p.name}</strong><small>{p.brand || "Sans marque"}{!p.active && <em> · Masqué</em>}</small></span>
              </button></li>
            ))}</ul>}
            {wide && !shown.length && <p class="empty hint">Aucun produit trouvé. <button type="button" class="link" onClick={() => { setQuery(""); setFilter("all"); setBrand(""); setCategory(0); }}>Effacer les filtres</button></p>}</>
        )}
      </main>
    </>
  );
}

type Draft = Omit<Product, "id" | "slug" | "options" | "price"> & { options: Choice[]; price: string };
// « 1 250,50 » -> 1250.5. Vide -> pas de prix. Illisible -> undefined.
const readPrice = (text: string): number | null | undefined => {
  const t = text.replace(/\s|dhs?|mad/gi, "").replace(",", ".");
  if (!t) return null;
  return /^\d{1,7}(\.\d{1,2})?$/.test(t) && Number(t) > 0 ? Number(t) : undefined;
};
// Un nom de marque n'a jamais d'espace au début.
const NEW = " nouvelle";
const blank: Draft = { name: "", brand: "", description: "", options: [], images: [], category_ids: [], active: true, price: "" };

export function ProductForm({ id }: { id: number | null }) {
  const wide = useWide();
  const [draft, setDraft] = useState<Draft | null>(id ? null : blank);
  const [cats, setCats] = useState<AdminCategory[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [brands, setBrands] = useState<string[]>([]);
  const [newBrand, setNewBrand] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<"" | "photo" | "save">("");
  const [sending, setSending] = useState("");
  const start = useRef("");
  const slug = useRef("");

  const load = async () => {
    setLoadError("");
    try {
      setCats(await loadCategories(true));
      setBrands(await loadBrands());
      if (id) {
        // Toujours relu : une autre personne a pu le modifier.
        const { data, error } = await db.from("products").select(FIELDS).eq("id", id).maybeSingle();
        if (error) throw error;
        if (!data) return setLoadError("Ce produit n'existe pas.");
        const { id: _, slug: s, options, price, ...rest } = data as Product;
        const d: Draft = { ...rest, price: price === null ? "" : String(price).replace(".", ","), options: options.map((o) => ({ ...o, typed: "" })) };
        slug.current = s;
        start.current = JSON.stringify(d);
        setDraft(d);
      } else start.current = JSON.stringify(blank);
    } catch (e) { setLoadError(message(e as { message?: string })); }
  };
  useEffect(() => { load(); }, [id]);

  const dirty = !!draft && JSON.stringify(draft) !== start.current;
  useEffect(() => {
    setGuard(dirty ? () => confirm("Quitter sans enregistrer les changements ?") : null);
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    addEventListener("beforeunload", warn);
    return () => { removeEventListener("beforeunload", warn); setGuard(null); };
  }, [dirty]);

  if (!draft || !cats) return <><Bar title={id ? "Produit" : "Nouveau produit"} back="produits" /><main>{loadError ? <Failed text={loadError} retry={load} /> : <Loading />}</main></>;
  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d!, ...change }));

  const addPhotos = async (files: File[]) => {
    setBusy("photo"); setError("");
    for (const [i, f] of files.entries()) {
      setSending(files.length > 1 ? `Envoi ${i + 1} sur ${files.length}…` : "Envoi…");
      try { const name = await uploadPhoto(f); setDraft((d) => ({ ...d!, images: [...d!.images, name] })); }
      catch { setError(`La photo « ${f.name} » n'a pas pu être ajoutée. Essayez une autre photo.`); }
    }
    setBusy("");
  };

  const save = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    const name = draft.name.trim();
    const options = draft.options.map(withTyped).filter((o) => o.name || o.values.length);
    if (!name) return setError("Donnez un nom au produit.");
    if (!draft.category_ids.length) return setError("Choisissez au moins une catégorie.");
    const price = readPrice(draft.price);
    if (price === undefined) return setError("Écrivez le prix en chiffres, par exemple 250 ou 250,50. Laissez vide pour ne pas l'afficher.");
    if (options.some((o) => !o.name || !o.values.length)) return setError("Dans « Tailles, teintes… », dites ce que le client choisit et ajoutez au moins une possibilité, ou retirez ce choix.");
    if (new Set(options.map((o) => o.name)).size !== options.length) return setError("Le client ne peut pas choisir deux fois la même chose : retirez un des deux choix.");
    if (newBrand && !draft.brand.trim()) return setError("Écrivez le nom de la nouvelle marque, ou choisissez « Sans marque ».");
    setBusy("save"); setError("");
    // « bisco » et « BISCO » restent une seule marque.
    const typed = draft.brand.trim();
    const row = { name, brand: brands.find((b) => plain(b) === plain(typed)) ?? typed, description: draft.description.trim(), options, images: draft.images, category_ids: draft.category_ids, active: draft.active, price };
    let failure: { code?: string; message?: string } | null = null;
    if (id) {
      const r = await db.from("products").update(row).eq("id", id).select("id");
      failure = r.error ?? (r.data.length ? null : { code: "42501" });
    } else {
      const base = slugify(name) || "produit";
      for (let n = 1; n < 30; n++) {
        const r = await db.from("products").insert({ ...row, slug: n === 1 ? base : `${base}-${n}` });
        failure = r.error;
        if (failure?.code !== "23505") break;
      }
    }
    if (failure) { setBusy(""); return setError(failure.code === "23503" ? "Une des catégories vient d'être supprimée. Rechargez la page." : message(failure)); }
    cache = null;
    // Un nouveau produit est le premier de la liste : on y revient en haut, sans recherche ni filtre.
    if (!id) view = VIEW;
    const live = await publish();
    setBusy(""); setGuard(null);
    if (!live) alert("Le produit est enregistré. Il apparaîtra sur le site dans l'heure.");
    open("produits", true);
  };

  // Choisir une sous-catégorie remplace sa catégorie : le produit y reste visible.
  const pickCategory = (c: number | null) => {
    if (!c) return;
    const above = pathOf(cats, c).map((x) => x.id);
    if (!draft.category_ids.some((x) => pathOf(cats, x).some((y) => y.id === c))) set({ category_ids: [...draft.category_ids.filter((x) => !above.includes(x)), c] });
  };

  const photos = (
        <fieldset><legend>Photos</legend>
          <ul class="photos">
            {draft.images.map((f, i) => (
              <li key={f}><img src={photo(f, "s")} alt={`Photo ${i + 1}`} />
                <button type="button" class="round" aria-label={`Retirer la photo ${i + 1}`} onClick={() => set({ images: draft.images.filter((x) => x !== f) })}><Icon name="close" /></button>
                {i ? <button type="button" class="first" onClick={() => set({ images: [f, ...draft.images.filter((x) => x !== f)] })}>Mettre en 1er</button> : <span class="first">Principale</span>}</li>
            ))}
          </ul>
          {/* Deux boutons : sur Android, un seul champ ne propose pas toujours l'appareil photo. */}
          <div class={wide ? "" : "two"}>{([["Photo", "camera", true], [wide ? "Ajouter des photos" : "Galerie", "gallery", false]] as const).slice(wide ? 1 : 0).map(([text, icon, camera]) => (
            <label key={icon} class="button ghost pick"><Icon name={icon} />{text}
              <input type="file" accept="image/*" multiple={!camera} capture={camera ? "environment" : undefined} disabled={!!busy} onChange={(e) => { const files = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ""; addPhotos(files); }} /></label>
          ))}</div>
          {busy === "photo" && <p class="hint" role="status">{sending}</p>}
        </fieldset>
  );
  const name = (
        <label class="field"><span>Nom</span><input value={draft.name} maxLength={200} onInput={(e) => set({ name: e.currentTarget.value })} /></label>
  );
  const brand = (<>
        <label class="field"><span>Marque</span>
          <select value={newBrand ? NEW : draft.brand} onChange={(e) => { const v = e.currentTarget.value; setNewBrand(v === NEW); set({ brand: v === NEW ? "" : v }); }}>
            <option value="">Sans marque</option>
            <option value={NEW}>+ Nouvelle marque</option>
            {[...new Set(newBrand || !draft.brand ? brands : [...brands, draft.brand])].map((b) => <option key={b} value={b}>{b}</option>)}
          </select></label>
        {newBrand && <label class="field"><span>Nom de la nouvelle marque</span><input value={draft.brand} maxLength={80} autocomplete="off" onInput={(e) => set({ brand: e.currentTarget.value })} /></label>}
  </>);
  const categories = (
        <fieldset><legend>Catégories</legend>
          {draft.category_ids.length > 0 && <ul class="picked">{draft.category_ids.map((c) => { const path = pathOf(cats, c); return (
            <li key={c}><span><strong>{path.at(-1)?.name}</strong>{path.length > 1 && <small>{path.slice(0, -1).map((x) => x.name).join(" › ")}</small>}</span>
              <button type="button" class="round" aria-label={`Retirer ${path.at(-1)?.name}`} onClick={() => set({ category_ids: draft.category_ids.filter((x) => x !== c) })}><Icon name="close" /></button></li>); })}</ul>}
          <button type="button" class="button ghost pick" onClick={() => setPicking(true)}><Icon name="plus" />{draft.category_ids.length ? "Ajouter une autre catégorie" : "Choisir une catégorie"}</button>
          {picking && <CategoryPicker all={cats} title="Choisir une catégorie" onClose={() => setPicking(false)} onPick={pickCategory} />}
        </fieldset>
  );
  const price = (
        <label class="field"><span>Prix en DH <small>(facultatif)</small></span><input value={draft.price} inputMode="decimal" autocomplete="off" maxLength={14} placeholder="Aucun prix" onInput={(e) => set({ price: e.currentTarget.value })} />
          <small>Vide : aucun prix sur le site. Rempli : le prix s'affiche sur ce produit.</small></label>
  );
  const text = (
        <label class="field"><span>Description</span><textarea rows={4} maxLength={20000} value={draft.description} onInput={(e) => set({ description: e.currentTarget.value })} />
          <small>Une ligne qui commence par « - » devient une puce. Une ligne qui finit par « : » devient un titre.</small></label>
  );
  const choices = (
        <Choices value={draft.options} onChange={(options) => set({ options })} />
  );
  const visible = (<>
        <label class="tick-row switch"><input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.currentTarget.checked })} /><span>Visible sur le site<small>Décochez pour masquer le produit sans le supprimer.</small></span></label>
        {id && draft.active && slug.current && <a class="link" href={`/produit/${slug.current}`} target="_blank" rel="noopener">Voir sur le site</a>}
  </>);
  return (
    <>
      <Bar title={id ? "Modifier le produit" : "Nouveau produit"} back="produits" />
      <main><form class="form product-form" onSubmit={save} noValidate>
        {wide
          ? <div class="columns"><div class="form">{name}{text}{choices}</div><div class="form side-card">{photos}{visible}{brand}{categories}{price}</div></div>
          : <>{photos}{name}{brand}{categories}{price}{text}{choices}{visible}</>}
        <p class="hint">Vos changements se voient sur le site en une minute environ.</p>
        <div class="save">{error && <p class="error" role="alert">{error}</p>}<button class="button full" disabled={!!busy}>{busy === "save" ? "Enregistrement…" : "Enregistrer"}</button></div>
      </form></main>
    </>
  );
}
