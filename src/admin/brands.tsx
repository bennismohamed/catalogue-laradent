import { useEffect, useState } from "preact/hooks";
import { byName, plain, plural } from "../lib/shared";
import { db, message, publish } from "./db";
import { loadAll, products } from "./products";
import { Bar, Failed, Loading } from "./ui";

export async function loadBrands(): Promise<string[]> {
  const { data, error } = await db.from("brands").select("name");
  if (error) throw error;
  return data.map((b) => b.name as string).sort(byName);
}

export function Brands() {
  const [list, setList] = useState<string[] | null>(null);
  const [counts, setCounts] = useState(new Map<string, number>());
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [added, setAdded] = useState("");
  const [edit, setEdit] = useState<{ old: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async (fresh = false) => {
    setLoadError("");
    try {
      const [names, all] = await Promise.all([loadBrands(), fresh ? loadAll() : products()]);
      const n = new Map<string, number>();
      for (const p of all) n.set(p.brand, (n.get(p.brand) ?? 0) + 1);
      setCounts(n); setList(names);
    } catch (e) { setLoadError(message(e as { message?: string })); }
  };
  useEffect(() => { load(true); }, []);

  const twin = (name: string, except = "") => list?.find((b) => b !== except && plain(b) === plain(name));
  // « live » : le changement touche des produits visibles sur le site.
  const run = async (job: () => PromiseLike<{ error: { code?: string; message?: string } | null }>, done: string, live: boolean) => {
    if (busy) return;
    setBusy(true); setError(""); setInfo("");
    const { error } = await job();
    if (error) setError(error.code === "23505" ? "Cette marque existe déjà." : error.code === "23503" ? "Cette marque a encore des produits." : message(error));
    else {
      setEdit(null); setAdded("");
      const ok = !live || (await publish());
      setInfo(ok ? done : `${done} Le site sera à jour dans l'heure.`);
    }
    await load(true);
    setBusy(false);
  };
  const add = (e: Event) => {
    e.preventDefault();
    const name = added.trim();
    if (!name) return setError("Écrivez le nom de la marque.");
    if (twin(name)) return setError(`La marque « ${twin(name)} » existe déjà.`);
    run(() => db.from("brands").insert({ name }), `« ${name} » ajoutée.`, false);
  };
  const rename = (e: Event) => {
    e.preventDefault();
    const { old, name } = { ...edit!, name: edit!.name.trim() };
    if (!name) return setError("Écrivez le nom de la marque.");
    if (name === old) return setEdit(null);
    const same = twin(name, old), n = counts.get(old) ?? 0;
    if (same && !confirm(`« ${same} » existe déjà. Réunir les deux marques ? ${plural(n, "produit")} de « ${old} » ${n > 1 ? "passeront" : "passera"} dans « ${same} ».`)) return;
    run(() => db.rpc("rename_brand", { p_old: old, p_new: same ?? name, p_merge: !!same }), same ? `« ${old} » est réunie avec « ${same} ».` : `« ${old} » s'appelle maintenant « ${name} ».`, n > 0);
  };
  const remove = (name: string) => {
    if (confirm(`Supprimer la marque « ${name} » ?`)) run(() => db.from("brands").delete().eq("name", name), `« ${name} » supprimée.`, false);
  };

  return (
    <>
      <Bar title="Marques" back="reglages" />
      <main>
        {loadError ? <Failed text={loadError} retry={() => load(true)} /> : !list ? <Loading /> : (
          <>
            <form class="add-brand" onSubmit={add}>
              <input class="find" aria-label="Nouvelle marque" placeholder="Nouvelle marque" maxLength={80} autocomplete="off" value={added} onInput={(e) => setAdded(e.currentTarget.value)} />
              <button class="button small" disabled={busy}>Ajouter</button>
            </form>
            {error && !edit && <p class="error" role="alert">{error}</p>}
            {info && <p class="ok" role="status">{info}</p>}
            <p class="hint count">{plural(list.length, "marque")}. Touchez une marque pour la modifier.</p>
            <ul class="brands">{list.map((b) => {
              const n = counts.get(b) ?? 0;
              return edit?.old === b ? (
                <li key={b}><form class="edit-brand" onSubmit={rename}>
                  <label class="field"><span>Nom de la marque</span><input value={edit.name} maxLength={80} autocomplete="off" onInput={(e) => setEdit({ ...edit, name: e.currentTarget.value })} /></label>
                  <p class="hint">{n ? `Le nouveau nom s'appliquera à ${plural(n, "produit")}.` : "Aucun produit n'utilise cette marque."}</p>
                  {error && <p class="error" role="alert">{error}</p>}
                  <div class="two"><button type="button" class="button ghost" disabled={busy} onClick={() => { setEdit(null); setError(""); }}>Annuler</button><button class="button" disabled={busy}>{busy ? "Un instant…" : "Enregistrer"}</button></div>
                  {n ? <p class="hint">Pour la supprimer, changez d'abord la marque de {n > 1 ? "ses produits" : "son produit"}.</p>
                    : <button type="button" class="link danger" disabled={busy} onClick={() => remove(b)}>Supprimer cette marque</button>}
                </form></li>
              ) : <li key={b}><button type="button" onClick={() => { setEdit({ old: b, name: b }); setError(""); setInfo(""); }}><strong>{b}</strong><span>{plural(n, "produit")}</span></button></li>;
            })}</ul>
          </>
        )}
      </main>
    </>
  );
}
