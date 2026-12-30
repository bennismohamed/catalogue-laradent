import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { photo, plain, plural, slugify } from "../lib/shared";
import { loadBrands } from "./brands";
import { db, message, publish, type AdminCategory, type Product } from "./db";
import { Bar, Failed, Icon, Loading, open, setGuard } from "./ui";

const FIELDS = "id,slug,name,brand,description,options,images,category_ids,active";
let cache: Product[] | null = null;
let categories: AdminCategory[] | null = null;
let view = { query: "", filter: "all", y: 0 };
export const forgetProducts = () => { cache = null; categories = null; view = { query: "", filter: "all", y: 0 }; };

export const products = async () => cache ?? (await loadAll());
export async function loadAll(): Promise<Product[]> {
  const all: Product[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from("products").select(FIELDS).order("id", { ascending: false }).range(from, from + 499);
    if (error) throw error;
    all.push(...(data as Product[]));
    if (data.length < 500) break;
  }
  return (cache = all);
}

const FILTERS: [string, string, (p: Product) => boolean][] = [
  ["all", "Tous", () => true],
  ["hidden", "Masqués", (p) => !p.active],
  ["text", "Sans description", (p) => !p.description.trim()],
  ["photo", "Sans photo", (p) => !p.images.length],
];

export function Products() {
  const [list, setList] = useState(cache);
  const [error, setError] = useState("");
  const [query, setQuery] = useState(view.query);
  const [filter, setFilter] = useState(view.filter);
  const load = () => { setError(""); loadAll().then(setList, (e) => { if (!cache) setError(message(e)); }); };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (list) scrollTo(0, view.y); }, [!list]);
  view = { ...view, query, filter };

  const shown = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const keep = FILTERS.find((f) => f[0] === filter)![2];
    return (list ?? []).filter((p) => keep(p) && words.every((w) => plain(`${p.name} ${p.brand}`).includes(w)));
  }, [list, query, filter]);

  return (
    <>
      <Bar title="Produits"><button type="button" class="button small" onClick={() => open("produits/nouveau")}><Icon name="plus" />Ajouter</button></Bar>
      <main>
        <input type="search" class="find" placeholder="Nom ou marque" aria-label="Chercher un produit" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
        <button type="button" class="link manage" onClick={() => open("marques")}>Gérer les marques</button>
        <div class="chips">{FILTERS.map(([k, name, test]) => <button type="button" key={k} class="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{name}{list && k !== "all" ? ` (${list.filter(test).length})` : ""}</button>)}</div>
        {error ? <Failed text={error} retry={load} /> : !list ? <Loading /> : (
          <><p class="hint count">{plural(shown.length, "produit")}</p>
            <ul class="products">{shown.map((p) => (
              <li key={p.id}><button type="button" onClick={() => { view.y = scrollY; open(`produits/${p.id}`); }}>
                <span class="thumb">{p.images[0] && <img src={photo(p.images[0], "s")} alt="" loading="lazy" />}</span>
                <span><strong>{p.name}</strong><small>{p.brand || "Sans marque"}{!p.active && <em> · Masqué</em>}</small></span>
              </button></li>
            ))}</ul></>
        )}
      </main>
    </>
  );
}

// Photo du téléphone -> deux versions légères sur fond blanc.
async function resize(file: File): Promise<{ s: Blob; l: Blob; ext: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const draw = (max: number, type: string, quality: number) => new Promise<Blob>((ok, no) => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? ok(b) : no(new Error("photo"))), type, quality);
    });
    const s = await draw(400, "image/webp", 0.76);
    // Safari ancien ne sait pas écrire du WebP et rend du PNG : JPEG à la place.
    if (s.type !== "image/webp") return { s: await draw(400, "image/jpeg", 0.8), l: await draw(1100, "image/jpeg", 0.84), ext: "jpg" };
    return { s, l: await draw(1100, "image/webp", 0.82), ext: "webp" };
  } finally { URL.revokeObjectURL(url); }
}

async function upload(file: File): Promise<string> {
  const { s, l, ext } = await resize(file);
  const name = `${crypto.randomUUID().replace(/-/g, "")}.${ext}`;
  const options = { cacheControl: "31536000", contentType: s.type };
  const results = await Promise.all([db.storage.from("photos").upload(`s/${name}`, s, options), db.storage.from("photos").upload(`l/${name}`, l, options)]);
  for (const r of results) if (r.error) throw r.error;
  return name;
}

type Draft = Omit<Product, "id" | "slug" | "options"> & { options: { name: string; values: string }[] };
// Un nom de marque n'a jamais d'espace au début.
const NEW = " nouvelle";
const blank: Draft = { name: "", brand: "", description: "", options: [], images: [], category_ids: [], active: true };
const values = (s: string) => [...new Set(s.split(/[,;\n]/).map((v) => v.trim()).filter(Boolean))];

export function ProductForm({ id }: { id: number | null }) {
  const [draft, setDraft] = useState<Draft | null>(id ? null : blank);
  const [cats, setCats] = useState(categories);
  const [brands, setBrands] = useState<string[]>([]);
  const [newBrand, setNewBrand] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<"" | "photo" | "save">("");
  const start = useRef("");
  const slug = useRef("");

  const load = async () => {
    setLoadError("");
    try {
      if (!categories) {
        const c = await db.from("categories").select("id,parent_id,name,slug").order("position");
        if (c.error) throw c.error;
        categories = c.data;
      }
      setCats(categories);
      setBrands(await loadBrands());
      if (id) {
        // Toujours relu : une autre personne a pu le modifier.
        const { data, error } = await db.from("products").select(FIELDS).eq("id", id).maybeSingle();
        if (error) throw error;
        if (!data) return setLoadError("Ce produit n'existe pas.");
        const { id: _, slug: s, options, ...rest } = data as Product;
        const d: Draft = { ...rest, options: options.map((o) => ({ name: o.name, values: o.values.join(", ") })) };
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
    for (const f of files) {
      try { const name = await upload(f); setDraft((d) => ({ ...d!, images: [...d!.images, name] })); }
      catch { setError(`La photo « ${f.name} » n'a pas pu être ajoutée. Essayez une autre photo.`); }
    }
    setBusy("");
  };

  const save = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    const name = draft.name.trim();
    const options = draft.options.map((o) => ({ name: o.name.trim(), values: values(o.values) })).filter((o) => o.name || o.values.length);
    if (!name) return setError("Donnez un nom au produit.");
    if (!draft.category_ids.length) return setError("Choisissez au moins une catégorie.");
    if (options.some((o) => !o.name || !o.values.length)) return setError("Chaque option a besoin d'un nom et de choix, par exemple Taille : S, M, L.");
    if (new Set(options.map((o) => o.name)).size !== options.length) return setError("Deux options ont le même nom.");
    if (newBrand && !draft.brand.trim()) return setError("Écrivez le nom de la nouvelle marque, ou choisissez « Sans marque ».");
    setBusy("save"); setError("");
    // « bisco » et « BISCO » restent une seule marque.
    const typed = draft.brand.trim();
    const row = { name, brand: brands.find((b) => plain(b) === plain(typed)) ?? typed, description: draft.description.trim(), options, images: draft.images, category_ids: draft.category_ids, active: draft.active };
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
    if (failure) { setBusy(""); return setError(message(failure)); }
    cache = null;
    const live = await publish();
    setBusy(""); setGuard(null);
    if (!live) alert("Le produit est enregistré. Il apparaîtra sur le site dans l'heure.");
    open("produits", true);
  };

  const tree = (parent: number | null) => cats.filter((c) => c.parent_id === parent);
  const toggle = (c: AdminCategory) => {
    if (!draft.category_ids.includes(c.id)) return set({ category_ids: [...draft.category_ids, c.id] });
    // Retirer une catégorie retire aussi ses sous-catégories.
    const drop = new Set([c.id]);
    for (let grew = true; grew;) { grew = false; for (const x of cats) if (x.parent_id && drop.has(x.parent_id) && !drop.has(x.id)) { drop.add(x.id); grew = true; } }
    set({ category_ids: draft.category_ids.filter((x) => !drop.has(x)) });
  };
  const has = (c: AdminCategory): boolean => draft.category_ids.includes(c.id) || tree(c.id).some(has);
  const branch = (parent: number | null, depth: number): preact.ComponentChildren => (
    <div class={`cats d${depth}`}>{tree(parent).map((c) => <div key={c.id}><label class="tick-row"><input type="checkbox" checked={has(c)} onChange={() => toggle(c)} />{c.name}</label>{has(c) && tree(c.id).length > 0 && branch(c.id, depth + 1)}</div>)}</div>
  );

  return (
    <>
      <Bar title={id ? "Modifier le produit" : "Nouveau produit"} back="produits" />
      <main><form class="form" onSubmit={save} noValidate>
        <fieldset><legend>Photos</legend>
          <ul class="photos">
            {draft.images.map((f, i) => (
              <li key={f}><img src={photo(f, "s")} alt={`Photo ${i + 1}`} />
                <button type="button" class="round" aria-label={`Retirer la photo ${i + 1}`} onClick={() => set({ images: draft.images.filter((x) => x !== f) })}><Icon name="close" /></button>
                {i ? <button type="button" class="first" onClick={() => set({ images: [f, ...draft.images.filter((x) => x !== f)] })}>Mettre en 1er</button> : <span class="first">Principale</span>}</li>
            ))}
            <li><label class="add-photo"><Icon name="camera" />{busy === "photo" ? "Envoi…" : "Ajouter"}
              <input type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => { const files = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ""; addPhotos(files); }} /></label></li>
          </ul>
        </fieldset>
        <label class="field"><span>Nom</span><input value={draft.name} maxLength={200} onInput={(e) => set({ name: e.currentTarget.value })} /></label>
        <label class="field"><span>Marque</span>
          <select value={newBrand ? NEW : draft.brand} onChange={(e) => { const v = e.currentTarget.value; setNewBrand(v === NEW); set({ brand: v === NEW ? "" : v }); }}>
            <option value="">Sans marque</option>
            <option value={NEW}>+ Nouvelle marque</option>
            {[...new Set(newBrand || !draft.brand ? brands : [...brands, draft.brand])].map((b) => <option key={b} value={b}>{b}</option>)}
          </select></label>
        {newBrand && <label class="field"><span>Nom de la nouvelle marque</span><input value={draft.brand} maxLength={80} autocomplete="off" onInput={(e) => set({ brand: e.currentTarget.value })} /></label>}
        <fieldset><legend>Catégories</legend>{branch(null, 0)}</fieldset>
        <label class="field"><span>Description</span><textarea rows={9} maxLength={20000} value={draft.description} onInput={(e) => set({ description: e.currentTarget.value })} />
          <small>Une ligne qui commence par « - » devient une puce. Une ligne qui finit par « : » devient un titre.</small></label>
        <fieldset><legend>Options à choisir</legend>
          <p class="hint">Pour une taille, une teinte… Séparez les choix par des virgules.</p>
          {draft.options.map((o, i) => {
            const change = (c: Partial<typeof o>) => set({ options: draft.options.map((x, j) => (j === i ? { ...x, ...c } : x)) });
            return <div class="option-row" key={i}>
              <input aria-label="Nom de l'option" placeholder="Taille" maxLength={40} value={o.name} onInput={(e) => change({ name: e.currentTarget.value })} />
              <button type="button" class="round" aria-label="Retirer cette option" onClick={() => set({ options: draft.options.filter((_, j) => j !== i) })}><Icon name="close" /></button>
              <input class="wide" aria-label="Choix" placeholder="S, M, L" value={o.values} onInput={(e) => change({ values: e.currentTarget.value })} />
            </div>;
          })}
          <button type="button" class="link" onClick={() => set({ options: [...draft.options, { name: "", values: "" }] })}>Ajouter une option</button>
        </fieldset>
        <label class="tick-row switch"><input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.currentTarget.checked })} /><span>Visible sur le site<small>Décochez pour masquer le produit sans le supprimer.</small></span></label>
        {id && draft.active && slug.current && <a class="link" href={`/produit/${slug.current}`} target="_blank" rel="noopener">Voir sur le site</a>}
        <p class="hint">Vos changements se voient sur le site en une minute environ.</p>
        <div class="save">{error && <p class="error" role="alert">{error}</p>}<button class="button full" disabled={!!busy}>{busy === "save" ? "Enregistrement…" : "Enregistrer"}</button></div>
      </form></main>
    </>
  );
}
