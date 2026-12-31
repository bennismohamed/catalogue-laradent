import { useEffect, useState } from "preact/hooks";
import { byName, photo, plain, plural } from "../lib/shared";
import { db, message, publish, type Product } from "./db";
import { loadAll, products } from "./products";
import { Bar, Failed, Loading, open, setGuard, useWide } from "./ui";

export async function loadBrands(): Promise<string[]> {
  const { data, error } = await db.from("brands").select("name");
  if (error) throw error;
  return data.map((b) => b.name as string).sort(byName);
}

export function Brands({ name: chosen }: { name: string }) {
  const wide = useWide();
  const [all, setAll] = useState<Product[]>([]);
  const [list, setList] = useState<string[] | null>(null);
  const [counts, setCounts] = useState(new Map<string, number>());
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [added, setAdded] = useState("");
  const [edit, setEdit] = useState<{ old: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Où montrer le message : sous l'ajout, ou sur la marque ouverte.
  const [at, setAt] = useState<"add" | "edit">("add");

  const load = async (fresh = false) => {
    setLoadError("");
    try {
      const [names, all] = await Promise.all([loadBrands(), fresh ? loadAll() : products()]);
      const n = new Map<string, number>();
      for (const p of all) n.set(p.brand, (n.get(p.brand) ?? 0) + 1);
      setCounts(n); setList(names); setAll(all);
    } catch (e) { setLoadError(message(e as { message?: string })); }
  };
  useEffect(() => { load(true); }, []);

  // Sur ordinateur, la marque ouverte est dans l'adresse : le retour depuis un produit la retrouve.
  useEffect(() => { if (wide && edit?.old !== chosen) setEdit(chosen && list?.includes(chosen) ? { old: chosen, name: chosen } : null); }, [wide, chosen, list]);
  useEffect(() => { if (wide && !busy) { setError(""); setInfo(""); } }, [chosen]);
  const dirty = wide && !!edit && edit.name.trim() !== edit.old;
  useEffect(() => { setGuard(dirty ? () => confirm("Quitter sans enregistrer le nom de la marque ?") : null); return () => setGuard(null); }, [dirty]);

  const twin = (name: string, except = "") => list?.find((b) => b !== except && plain(b) === plain(name));
  // « live » : le changement touche des produits visibles sur le site.
  const run = async (job: () => PromiseLike<{ error: { code?: string; message?: string } | null }>, done: string, live: boolean, then?: string) => {
    if (busy) return;
    setBusy(true); setError(""); setInfo("");
    const { error } = await job();
    if (error) setError(error.code === "23505" ? "Cette marque existe déjà." : error.code === "23503" ? "Cette marque a encore des produits." : message(error));
    else {
      if (then === undefined) setAdded("");
      else { setEdit(null); if (wide) { setGuard(null); open(then ? `marques/${encodeURIComponent(then)}` : "marques", true); } }
      const ok = !live || (await publish());
      setInfo(ok ? done : `${done} Le site sera à jour dans l'heure.`);
    }
    await load(true);
    setBusy(false);
  };
  const add = (e: Event) => {
    e.preventDefault();
    setAt("add");
    const name = added.trim();
    if (!name) return setError("Écrivez le nom de la marque.");
    if (twin(name)) return setError(`La marque « ${twin(name)} » existe déjà.`);
    run(() => db.from("brands").insert({ name }), `« ${name} » ajoutée.`, false);
  };
  const rename = (e: Event) => {
    e.preventDefault();
    setAt("edit");
    const { old, name } = { ...edit!, name: edit!.name.trim() };
    if (!name) return setError("Écrivez le nom de la marque.");
    if (name === old) return wide ? setEdit({ old, name }) : setEdit(null);
    const same = twin(name, old), n = counts.get(old) ?? 0;
    if (same && !confirm(`« ${same} » existe déjà. Réunir les deux marques ? ${plural(n, "produit")} de « ${old} » ${n > 1 ? "passeront" : "passera"} dans « ${same} ».`)) return;
    run(() => db.rpc("rename_brand", { p_old: old, p_new: same ?? name, p_merge: !!same }), same ? `« ${old} » est réunie avec « ${same} ».` : `« ${old} » s'appelle maintenant « ${name} ».`, n > 0, same ?? name);
  };
  const remove = (name: string) => {
    setAt("edit");
    if (confirm(`Supprimer la marque « ${name} » ?`)) run(() => db.from("brands").delete().eq("name", name), `« ${name} » supprimée.`, false, "");
  };

  const editor = (b: string) => { const n = counts.get(b) ?? 0; return <form class="edit-brand" onSubmit={rename}>
                  <label class="field"><span>Nom de la marque</span><input value={edit!.name} maxLength={80} autocomplete="off" onInput={(e) => setEdit({ ...edit!, name: e.currentTarget.value })} /></label>
                  <p class="hint">{n ? `Le nouveau nom s'appliquera à ${plural(n, "produit")}.` : "Aucun produit n'utilise cette marque."}</p>
                  {error && (!wide || at === "edit") && <p class="error" role="alert">{error}</p>}
                  <div class="two"><button type="button" class="button ghost" disabled={busy} onClick={() => { setEdit(wide ? { old: b, name: b } : null); setError(""); }}>Annuler</button><button class="button" disabled={busy}>{busy ? "Un instant…" : "Enregistrer"}</button></div>
                  {n ? <p class="hint">Pour la supprimer, changez d'abord la marque de {n > 1 ? "ses produits" : "son produit"}.</p>
                    : <button type="button" class="link danger" disabled={busy} onClick={() => remove(b)}>Supprimer cette marque</button>}
                </form>; };
  const page = (
    <>
      <Bar title="Marques" back="reglages" />
      <main>
        {loadError ? <Failed text={loadError} retry={() => load(true)} /> : !list ? <Loading /> : (
          <>
            <form class="add-brand" onSubmit={add}>
              <input class="find" aria-label="Nouvelle marque" placeholder="Nouvelle marque" maxLength={80} autocomplete="off" value={added} onInput={(e) => setAdded(e.currentTarget.value)} />
              <button class="button small" disabled={busy}>Ajouter</button>
            </form>
            {error && (wide ? at === "add" : !edit) && <p class="error" role="alert">{error}</p>}
            {info && (!wide || at === "add") && <p class="ok" role="status">{info}</p>}
            <p class="hint count">{plural(list.length, "marque")}. {wide ? "Cliquez sur" : "Touchez"} une marque pour la modifier.</p>
            <ul class="brands">{list.map((b) => {
              const n = counts.get(b) ?? 0;
              return edit?.old === b && !wide ? (
                <li key={b}>{editor(b)}</li>
              ) : <li key={b}><button type="button" aria-current={edit?.old === b ? "true" : undefined} onClick={() => { if (wide) return open(`marques/${encodeURIComponent(b)}`); setEdit({ old: b, name: b }); setError(""); setInfo(""); }}><strong>{b}</strong><span>{plural(n, "produit")}</span></button></li>;
            })}</ul>
          </>
        )}
      </main>
    </>
  );
  if (!wide) return page;
  const mine = edit ? all.filter((p) => p.brand === edit.old) : [];
  return (
    <div class="split"><aside class="pane">{page}</aside><div class="pane-main">{!edit ? list && <>{info && at === "edit" && <main><p class="ok" role="status">{info}</p></main>}<p class="empty hint">Choisissez une marque dans la liste.</p></> : <>
      <header class="top"><h1>{edit.old}</h1></header>
      <main><section class="narrow">{info && at === "edit" && <p class="ok" role="status">{info}</p>}{editor(edit.old)}</section>
        {mine.length > 0 && <><h2>{plural(mine.length, "produit")}</h2><ul class="products cards">{mine.map((p) => (
          <li key={p.id}><button type="button" onClick={() => open(`produits/${p.id}`)}><span class="thumb">{p.images[0] && <img src={photo(p.images[0], "s")} alt="" loading="lazy" />}</span><span><strong>{p.name}</strong>{!p.active && <small><em>Masqué</em></small>}</span></button></li>
        ))}</ul></>}
      </main></>}</div></div>
  );
}
