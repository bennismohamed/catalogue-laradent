import { useEffect, useState } from "preact/hooks";
import { byName, photo, plain, plural } from "../lib/shared";
import { CategoryPicker, loadCategories, pathOf } from "./categories";
import { db, message, publish, type AdminCategory, type Product } from "./db";
import { makeBanner, uploadBanner } from "./image";
import { products } from "./products";
import { Bar, Failed, Icon, Loading, setGuard } from "./ui";

type Row = { id: number; image: string; link: string; active: boolean };
type Problem = { code?: string; message?: string } | null;
type Data = { rows: Row[]; categories: AdminCategory[]; products: Product[] };
const LATER = "C'est enregistré. Le site sera à jour dans l'heure.";

async function read(): Promise<Row[]> {
  const { data, error } = await db.from("banners").select("id,image,link,active").order("position").order("id");
  if (error) throw error;
  return data;
}

function targetName(data: Data, link: string): string | undefined {
  const [, kind, slug] = link.split("/");
  return kind === "produit" ? data.products.find((p) => p.slug === slug)?.name : data.categories.find((c) => c.slug === slug)?.name;
}

const Pick = ({ text, onFile, plain: quiet }: { text: string; onFile: (f: File) => void; plain?: boolean }) => (
  <label class={`button ${quiet ? "ghost" : ""} pick`}><Icon name="camera" />{text}
    <input type="file" accept="image/*" onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) onFile(f); }} /></label>
);

export function Banners() {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ row: Row | null; file: File | null } | null>(null);

  const load = async () => {
    setLoadError("");
    try {
      const [rows, cats, list] = await Promise.all([read(), loadCategories(true), products()]);
      setData({ rows, categories: cats, products: list });
    } catch (e) { setLoadError(message(e as Problem)); }
  };
  useEffect(() => { load(); }, []);
  if (!data) return <><Bar title="Bannières" back="reglages" /><main>{loadError ? <Failed text={loadError} retry={load} /> : <Loading />}</main></>;

  const rows = (r: Row[]) => setData((d) => ({ ...d!, rows: r }));
  // L'écran change tout de suite ; en cas d'échec on relit la base.
  const change = async (next: Row[], job: () => PromiseLike<{ error: Problem }>) => {
    if (busy) return;
    setBusy(true); setError(""); setInfo(""); rows(next);
    const { error } = await job();
    if (error) { setError(message(error)); await load(); } else if (!(await publish())) setInfo(LATER);
    setBusy(false);
  };
  const move = (i: number, by: number) => {
    const next = [...data.rows];
    next.splice(i + by, 0, ...next.splice(i, 1));
    change(next, () => db.rpc("order_banners", { p_ids: next.map((r) => r.id) }));
  };
  const toggle = (row: Row) => change(data.rows.map((r) => (r === row ? { ...r, active: !r.active } : r)), () => db.from("banners").update({ active: !row.active }).eq("id", row.id));
  const done = async (text: string) => {
    setEdit(null); setInfo(text); scrollTo(0, 0);
    try { rows(await read()); } catch (e) { setError(message(e as Problem)); }
  };

  if (edit) return <Editor key={edit.row?.id ?? "new"} {...edit} data={data} onClose={() => setEdit(null)} onDone={done} />;
  const shown = data.rows.filter((r) => r.active).length;
  return (
    <>
      <Bar title="Bannières" back="reglages" />
      <main class="banner-page">
        <p class="hint">Les images en haut de la page d'accueil. Format conseillé : 2000 × 800 pixels, soit 2,5 fois plus large que haut.</p>
        <Pick text="Ajouter une bannière" onFile={(file) => { setInfo(""); setError(""); setEdit({ row: null, file }); }} />
        {error && <p class="error" role="alert">{error}</p>}
        {info && <p class="ok" role="status">{info}</p>}
        {!data.rows.length ? <p class="empty hint">Aucune bannière. L'accueil commence par les catégories.</p> : (
          <><p class="hint">{shown ? `${plural(shown, "bannière visible", "bannières visibles")}, dans cet ordre.` : "Aucune bannière visible sur le site."}{shown > 5 && " Au-delà de 5, peu de clients les voient toutes."}</p>
            <ul class="banner-list">{data.rows.map((r, i) => (
              <li key={r.id} class={r.active ? "" : "off"}>
                <button type="button" class="banner-open" aria-label={`Modifier la bannière ${i + 1}`} onClick={() => { setInfo(""); setError(""); setEdit({ row: r, file: null }); }}><img src={photo(r.image, "l")} width="1080" height="540" alt="" loading="lazy" /></button>
                <p class="hint">{r.link ? targetName(data, r.link) ? `Ouvre : ${targetName(data, r.link)}` : "Le produit lié n'existe plus." : "Sans lien"}</p>
                <div class="banner-tools">
                  <label class="tick-row"><input type="checkbox" checked={r.active} disabled={busy} onChange={() => toggle(r)} />Visible</label>
                  <button type="button" class="round" aria-label="Monter" disabled={busy || !i} onClick={() => move(i, -1)}><Icon name="up" /></button>
                  <button type="button" class="round" aria-label="Descendre" disabled={busy || i === data.rows.length - 1} onClick={() => move(i, 1)}><Icon name="down" /></button>
                  <button type="button" class="link" onClick={() => { setInfo(""); setError(""); setEdit({ row: r, file: null }); }}>Modifier</button>
                </div>
              </li>
            ))}</ul></>
        )}
      </main>
    </>
  );
}

function Editor({ row, file: first, data, onClose, onDone }: { row: Row | null; file: File | null; data: Data; onClose: () => void; onDone: (text: string) => void }) {
  const [file, setFile] = useState(first);
  const [whole, setWhole] = useState<boolean | null>(null);
  const [made, setMade] = useState<{ blob: Blob; url: string; whole: boolean; fits: boolean; small: boolean } | null>(null);
  const [kind, setKind] = useState(row?.link.split("/")[1] ?? "");
  const [slug, setSlug] = useState(row?.link.split("/")[2] ?? "");
  const [query, setQuery] = useState("");
  const [picking, setPicking] = useState(false);
  const [active, setActive] = useState(row?.active ?? true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!file) return;
    let live = true, url = "";
    setError("");
    makeBanner(file, whole).then((m) => { if (live) { url = URL.createObjectURL(m.blob); setMade({ ...m, url }); } }, () => { if (live) { setMade(null); setError("Cette image n'a pas pu être lue. Essayez une autre image."); } });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [file, whole]);
  const link = kind && slug ? `/${kind}/${slug}` : "";
  const dirty = !!file || link !== (row?.link ?? "") || active !== (row?.active ?? true);
  useEffect(() => { setGuard(dirty ? () => confirm("Quitter sans enregistrer la bannière ?") : null); return () => setGuard(null); }, [dirty]);

  const save = async (e: Event) => {
    e.preventDefault();
    if (busy || (file && !made)) return;
    if (kind && !slug) return setError(kind === "produit" ? "Choisissez le produit à ouvrir." : "Choisissez la catégorie à ouvrir.");
    setBusy(true); setError("");
    try {
      const values = { link, active, ...(made && { image: await uploadBanner(made.blob) }) };
      const last = Math.max(0, ...data.rows.map((_, i) => i + 1)) + 1;
      const r = row ? await db.from("banners").update(values).eq("id", row.id).select("id") : await db.from("banners").insert({ ...values, position: last }).select("id");
      if (r.error) throw r.error;
      if (!r.data.length) throw { code: "42501" };
      const live = await publish();
      onDone(live ? (active ? "La bannière est sur le site." : "La bannière est enregistrée, masquée.") : LATER);
    } catch (err) { setError(message(err as Problem)); setBusy(false); }
  };
  const remove = async () => {
    if (!row || busy || !confirm("Supprimer cette bannière ?")) return;
    setBusy(true);
    const { error } = await db.from("banners").delete().eq("id", row.id);
    if (error) { setBusy(false); return setError(message(error)); }
    onDone((await publish()) ? "La bannière est supprimée." : LATER);
  };

  const words = plain(query).split(/\s+/).filter(Boolean);
  const found = words.length ? data.products.filter((p) => p.active && words.every((w) => plain(`${p.name} ${p.brand}`).includes(w))).slice(0, 8) : [];
  const chosen = slug && targetName(data, `/produit/${slug}`);
  const category = data.categories.find((c) => c.slug === slug);
  return (
    <>
      <header class="top"><button type="button" class="round" aria-label="Retour" onClick={() => { if (!dirty || confirm("Quitter sans enregistrer la bannière ?")) onClose(); }}><Icon name="back" /></button><h1>{row ? "Modifier la bannière" : "Nouvelle bannière"}</h1></header>
      <main><form class="form banner-form" onSubmit={save} noValidate>
        <div class="banner-side">
        <div class="banner-preview">{made ? <img src={made.url} alt="Aperçu de la bannière" /> : row && !file ? <img src={photo(row.image, "l")} alt="Bannière actuelle" /> : <Loading />}</div>
        {made && !made.fits && <div class="tabs"><button type="button" aria-pressed={!made.whole} onClick={() => setWhole(false)}>Remplir le cadre</button><button type="button" aria-pressed={made.whole} onClick={() => setWhole(true)}>Image entière</button></div>}
        {made?.small && <p class="notice">Cette image est petite, elle sera un peu floue.</p>}
        <Pick plain text="Changer l'image" onFile={(f) => { setWhole(null); setMade(null); setFile(f); }} />
        </div>
        <div class="form">
        <label class="field"><span>Quand le client touche la bannière</span>
          <select value={kind} onChange={(e) => { setKind(e.currentTarget.value); setSlug(""); setQuery(""); }}>
            <option value="">Rien ne s'ouvre</option><option value="categorie">Ouvrir une catégorie</option><option value="produit">Ouvrir un produit</option>
          </select></label>
        {kind === "categorie" && <div class="field"><span>Catégorie</span><button type="button" class="choose" onClick={() => setPicking(true)}><span>{category ? pathOf(data.categories, category.id).map((c) => c.name).join(" › ") : "Choisir une catégorie"}</span><Icon name="down" /></button>
          {picking && <CategoryPicker all={data.categories} title="Choisir une catégorie" onClose={() => setPicking(false)} onPick={(c) => setSlug(data.categories.find((x) => x.id === c)?.slug ?? "")} />}</div>}
        {kind === "produit" && (chosen
          ? <div class="field"><span>Produit</span><div class="chosen"><strong>{chosen}</strong><button type="button" class="link" onClick={() => setSlug("")}>Changer</button></div></div>
          : <div><label class="field"><span>Produit</span><input type="search" placeholder="Nom ou marque" value={query} onInput={(e) => setQuery(e.currentTarget.value)} /></label>
              {words.length > 0 && (found.length ? <ul class="products">{[...found].sort((a, b) => byName(a.name, b.name)).map((p) => (
                <li key={p.id}><button type="button" onClick={() => setSlug(p.slug)}><span class="thumb">{p.images[0] && <img src={photo(p.images[0], "s")} alt="" />}</span><span><strong>{p.name}</strong><small>{p.brand || "Sans marque"}</small></span></button></li>
              ))}</ul> : <p class="hint count">Aucun produit trouvé.</p>)}</div>)}
        <label class="tick-row switch"><input type="checkbox" checked={active} onChange={(e) => setActive(e.currentTarget.checked)} /><span>Visible sur le site<small>Décochez pour la garder sans la montrer.</small></span></label>
        {row && <button type="button" class="link danger" disabled={busy} onClick={remove}>Supprimer cette bannière</button>}
        </div>
        <div class="save">{error && <p class="error" role="alert">{error}</p>}<button class="button full" disabled={busy || (!!file && !made)}>{busy ? "Enregistrement…" : "Enregistrer"}</button></div>
      </form></main>
    </>
  );
}
