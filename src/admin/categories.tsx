import { useEffect, useRef, useState } from "preact/hooks";
import { plain, plural, slugify } from "../lib/shared";
import { db, message, publish, type AdminCategory, type Product } from "./db";
import { loadAll, products } from "./products";
import { Bar, Failed, Icon, Loading, open, setGuard, useWide } from "./ui";
import { CategoryTabs } from "./tree";

type Problem = { code?: string; message?: string } | null;
let cache: AdminCategory[] | null = null;
export const knownCategories = () => cache;
export const forgetCategories = () => { cache = null; };
export async function loadCategories(fresh = false): Promise<AdminCategory[]> {
  if (cache && !fresh) return cache;
  const { data, error } = await db.from("categories").select("id,parent_id,name,slug,position").order("position").order("id");
  if (error) throw error;
  cache = data;
  dispatchEvent(new Event("catalogue"));
  return data;
}

export const kids = (all: AdminCategory[], id: number | null) => all.filter((c) => c.parent_id === id);
// De la catégorie principale jusqu'à celle-ci.
export function pathOf(all: AdminCategory[], id: number | null): AdminCategory[] {
  const c = all.find((x) => x.id === id);
  return c ? [...pathOf(all, c.parent_id), c] : [];
}
export const under = (all: AdminCategory[], id: number): number[] => [id, ...kids(all, id).flatMap((c) => under(all, c.id))];
const height = (all: AdminCategory[], id: number): number => 1 + Math.max(0, ...kids(all, id).map((c) => height(all, c.id)));

// Choisir une catégorie : chercher par nom, ou ouvrir une catégorie puis sa sous-catégorie.
export function CategoryPicker({ all, title, allowed = () => true, top, onPick, onClose }: {
  all: AdminCategory[]; title: string; allowed?: (c: AdminCategory) => boolean; top?: string; onPick: (id: number | null) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const d = ref.current!, from = document.activeElement as HTMLElement | null;
    d.showModal();
    document.documentElement.classList.add("locked");
    return () => { document.documentElement.classList.remove("locked"); d.close(); setTimeout(() => { if (from?.isConnected) from.focus(); }); };
  }, []);
  const here = all.find((c) => c.id === at);
  const useful = (c: AdminCategory): boolean => allowed(c) || kids(all, c.id).some(useful);
  const pick = (id: number | null) => { onPick(id); onClose(); };
  const words = plain(query).split(/\s+/).filter(Boolean);
  const text = (c: AdminCategory) => plain(pathOf(all, c.id).map((x) => x.name).join(" "));
  // Le nom d'abord, puis les catégories dont seule la parente correspond.
  const own = (c: AdminCategory) => words.every((w) => plain(c.name).includes(w));
  const found = words.length ? all.filter((c) => allowed(c) && words.every((w) => text(c).includes(w))).sort((a, b) => Number(own(b)) - Number(own(a))) : [];
  const row = (c: AdminCategory, name: string, small?: string) => <li key={c.id} class={c.id === at ? "whole" : ""}><button type="button" onClick={() => pick(c.id)}><span><strong>{name}</strong>{small && <small>{small}</small>}</span></button></li>;
  return (
    <dialog ref={ref} class="picker" aria-label={title} onCancel={(e) => { e.preventDefault(); if (here && !words.length) setAt(here.parent_id); else onClose(); }}>
      <header>
        {here && !words.length ? <button type="button" class="round" aria-label="Retour" onClick={() => setAt(here.parent_id)}><Icon name="back" /></button> : null}
        <h2>{here && !words.length ? here.name : title}</h2>
        <button type="button" class="round" aria-label="Fermer" onClick={onClose}><Icon name="close" /></button>
      </header>
      <input type="search" class="find" placeholder="Chercher une catégorie" aria-label="Chercher une catégorie" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
      <ul class="rows">
        {words.length ? found.map((c) => row(c, c.name, pathOf(all, c.parent_id).map((x) => x.name).join(" › "))) : <>
          {!here && top && <li><button type="button" onClick={() => pick(null)}><span><strong>{top}</strong></span></button></li>}
          {here && allowed(here) && row(here, `Choisir « ${here.name} »`)}
          {kids(all, at).filter(useful).map((c) => kids(all, c.id).some(useful)
            ? <li key={c.id}><button type="button" onClick={() => { setAt(c.id); ref.current?.scrollTo(0, 0); }}><span><strong>{c.name}</strong></span><Icon name="next" /></button></li>
            : row(c, c.name))}
        </>}
      </ul>
      {words.length > 0 && !found.length && <p class="empty hint">Aucune catégorie trouvée.</p>}
    </dialog>
  );
}

export function Categories({ id }: { id: number | null }) {
  const wide = useWide();
  const [all, setAll] = useState<AdminCategory[] | null>(null);
  const [list, setList] = useState<Product[]>([]);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState("");
  const [sorting, setSorting] = useState(false);
  const [name, setName] = useState("");
  const [parent, setParent] = useState<number | null>(null);
  const [picking, setPicking] = useState<"" | "parent" | "delete">("");

  const load = async (fresh: boolean) => {
    setLoadError("");
    try {
      const [cats, prods] = await Promise.all([loadCategories(true), fresh ? loadAll() : products()]);
      const me = cats.find((c) => c.id === id);
      setAll(cats); setList(prods); setName(me?.name ?? ""); setParent(me?.parent_id ?? null);
    } catch (e) { setLoadError(message(e as Problem)); }
  };
  useEffect(() => { load(true); }, []);

  const me = all?.find((c) => c.id === id);
  const dirty = !!me && (name.trim() !== me.name || parent !== me.parent_id);
  useEffect(() => { setGuard(dirty ? () => confirm("Quitter sans enregistrer la catégorie ?") : null); return () => setGuard(null); }, [dirty]);

  const back = me?.parent_id ? `categories/${me.parent_id}` : id ? "categories" : "reglages";
  if (!all) return <><Bar title="Catégories" back={back} /><main>{loadError ? <Failed text={loadError} retry={() => load(true)} /> : <Loading />}</main></>;
  if (id && !me) return <><Bar title="Catégories" back="categories" /><main><p class="empty">Cette catégorie n'existe pas.</p></main></>;

  const count = (c: number) => { const ids = new Set(under(all, c)); return list.filter((p) => p.category_ids.some((x) => ids.has(x))).length; };
  const run = async (job: () => PromiseLike<{ error: Problem }>, done: string, after?: () => void) => {
    if (busy) return;
    setBusy(true); setError(""); setInfo("");
    const { error } = await job();
    if (error) {
      setError(error.code === "23503" ? "Cette catégorie contient encore des produits ou des sous-catégories." : error.code === "23514" ? "Impossible de la ranger ici : trois niveaux au maximum." : message(error));
      await load(true);
    } else {
      setInfo((await publish()) ? done : `${done} Le site sera à jour dans l'heure.`);
      if (after) after(); else await load(true);
    }
    setBusy(false);
  };
  const same = (n: string, where: number | null, except?: number) => kids(all, where).some((c) => c.id !== except && plain(c.name) === plain(n));

  const add = (e: Event) => {
    e.preventDefault();
    const n = added.trim();
    if (!n) return setError("Écrivez le nom de la catégorie.");
    if (same(n, id)) return setError(`« ${n} » existe déjà ici.`);
    run(async () => {
      const base = slugify(n) || "categorie";
      const row = { name: n, parent_id: id, position: Math.max(0, ...all.map((c) => (c as AdminCategory & { position: number }).position)) + 1 };
      for (let i = 1; ; i++) {
        const r = await db.from("categories").insert({ ...row, slug: i === 1 ? base : `${base}-${i}` });
        if (r.error?.code !== "23505" || i > 30) { if (!r.error) setAdded(""); return r; }
      }
    }, `« ${n} » ajoutée. Elle apparaîtra sur le site avec son premier produit.`);
  };
  const save = (e: Event) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setError("Écrivez le nom de la catégorie.");
    if (same(n, parent, me!.id)) return setError(`« ${n} » existe déjà à cet endroit.`);
    run(() => db.from("categories").update({ name: n, parent_id: parent }).eq("id", me!.id), "Catégorie enregistrée.");
  };
  const move = (i: number, by: number) => {
    const ids = kids(all, id).map((c) => c.id);
    ids.splice(i + by, 0, ...ids.splice(i, 1));
    setAll([...ids.map((x) => all.find((c) => c.id === x)!), ...all.filter((c) => !ids.includes(c.id))]);
    run(() => db.rpc("order_categories", { p_ids: ids }), "Ordre enregistré.");
  };
  const remove = (to: number | null) => {
    const n = count(me!.id), target = to && all.find((c) => c.id === to)!.name;
    if (!confirm(target ? `Déplacer ${plural(n, "produit")} vers « ${target} » et supprimer « ${me!.name} » ?` : `Supprimer « ${me!.name} » ?`)) return;
    setGuard(null);
    run(() => db.rpc("delete_category", { p_id: me!.id, p_to: to }), "", () => { forgetCategories(); open(back, true); });
  };

  const children = kids(all, id);
  const depth = pathOf(all, id).length;
  const n = me ? count(me.id) : 0;
  const orphans = list.filter((p) => !p.category_ids.length).length;
  const mine = me ? new Set(under(all, me.id)) : new Set<number>();
  return (
    <>
      <Bar title={me ? me.name : "Catégories"} back={back} />
      <main class="cat-page">
        {me && wide && <CategoryTabs id={me.id} settings />}
        {error && <p class="error" role="alert">{error}</p>}
        {info && <p class="ok" role="status">{info}</p>}
        {me && <form class="form" onSubmit={save}>
          <label class="field"><span>Nom</span><input value={name} maxLength={120} autocomplete="off" onInput={(e) => setName(e.currentTarget.value)} /></label>
          <div class="field"><span>Rangée dans</span><button type="button" class="choose" onClick={() => setPicking("parent")}><span>{parent ? pathOf(all, parent).map((c) => c.name).join(" › ") : "Aucune, c'est une catégorie principale"}</span><Icon name="down" /></button></div>
          {dirty && <button class="button full" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>}
        </form>}
        {me && !wide && <ul class="menu"><li><button type="button" onClick={() => open(`categories/${me.id}/produits`)}><i><Icon name="products" /></i><span><strong>{n ? `Voir les ${n > 1 ? `${n} produits` : "produits"}` : "Ajouter des produits"}</strong><small>Ajouter, retirer, déplacer</small></span><Icon name="next" /></button></li></ul>}
        {!me && !wide && orphans > 0 && <ul class="menu"><li><button type="button" onClick={() => open("categories/0/produits")}><i><Icon name="products" /></i><span><strong>Sans catégorie</strong><small>{plural(orphans, "produit")} à ranger</small></span><Icon name="next" /></button></li></ul>}
        {depth < 3 && <section>
          {me && <h2>Sous-catégories</h2>}
          <form class="add-brand" onSubmit={add}>
            <input class="find" aria-label={me ? "Nouvelle sous-catégorie" : "Nouvelle catégorie"} placeholder={me ? "Nouvelle sous-catégorie" : "Nouvelle catégorie"} maxLength={120} autocomplete="off" value={added} onInput={(e) => setAdded(e.currentTarget.value)} />
            <button class="button small" disabled={busy}>Ajouter</button>
          </form>
          {children.length > 1 && <button type="button" class="link sort" aria-pressed={sorting} onClick={() => setSorting(!sorting)}>{sorting ? "Terminer" : "Changer l'ordre"}</button>}
          <ul class="rows">{children.map((c, i) => {
            const subs = kids(all, c.id).length;
            const text = <span><strong>{c.name}</strong><small>{plural(count(c.id), "produit")}{subs > 0 && ` · ${plural(subs, "sous-catégorie")}`}</small></span>;
            return <li key={c.id}>{sorting
              ? <div class="row">{text}<button type="button" class="round" aria-label={`Monter ${c.name}`} disabled={busy || !i} onClick={() => move(i, -1)}><Icon name="up" /></button><button type="button" class="round" aria-label={`Descendre ${c.name}`} disabled={busy || i === children.length - 1} onClick={() => move(i, 1)}><Icon name="down" /></button></div>
              : <button type="button" onClick={() => open(`categories/${c.id}`)}>{text}<Icon name="next" /></button>}</li>;
          })}</ul>
        </section>}
        {me && <section class="remove">
          {children.length ? <p class="hint">Pour supprimer cette catégorie, supprimez ou déplacez d'abord ses sous-catégories.</p>
            : n ? <><p class="hint">Cette catégorie contient {plural(n, "produit")}. Pour la supprimer, choisissez où {n > 1 ? "les" : "le"} déplacer.</p><button type="button" class="link danger" disabled={busy} onClick={() => setPicking("delete")}>Déplacer {n > 1 ? "les produits" : "le produit"} et supprimer</button></>
            : <button type="button" class="link danger" disabled={busy} onClick={() => remove(null)}>Supprimer cette catégorie</button>}
        </section>}
        {picking === "parent" && me && <CategoryPicker all={all} title="Ranger dans" top="Aucune, catégorie principale" onClose={() => setPicking("")} onPick={setParent}
          allowed={(c) => !mine.has(c.id) && pathOf(all, c.id).length + height(all, me.id) <= 3} />}
        {picking === "delete" && me && <CategoryPicker all={all} title="Déplacer vers" allowed={(c) => c.id !== me.id} onClose={() => setPicking("")} onPick={(to) => { if (to) remove(to); }} />}
      </main>
    </>
  );
}
