import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { greeting, international, lineText, photo, plural, whatsapp } from "../lib/shared";
import { db, message, ORDER_FIELDS, type Order } from "./db";
import { badge } from "./push";
import { Bar, Failed, Icon, Loading, open, useWide, WhatsAppIcon } from "./ui";

const PAGE = 50;
const zone = { timeZone: "Africa/Casablanca" };
const day = (d: Date) => d.toLocaleDateString("fr-CA", zone);
function when(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", ...zone });
  if (day(d) === day(new Date())) return `Aujourd'hui, ${time}`;
  if (day(d) === day(new Date(Date.now() - 86400_000))) return `Hier, ${time}`;
  return `${d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}), ...zone })}, ${time}`;
}

export function Orders({ id, onCount }: { id: number; onCount: (n: number) => void }) {
  const wide = useWide();
  const [tab, setTab] = useState<Order["status"]>("new");
  const [list, setList] = useState<Order[] | null>(null);
  const [more, setMore] = useState(false);
  const [fresh, setFresh] = useState(0);
  const [error, setError] = useState("");

  const size = useRef(PAGE);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const turn = ++latest.current;
    const [rows, count] = await Promise.all([
      db.from("orders").select(ORDER_FIELDS).eq("status", tab).order("id", { ascending: false }).range(0, size.current),
      db.from("orders").select("id", { count: "exact", head: true }).eq("status", "new"),
    ]);
    // Réponse d'un onglet déjà quitté.
    if (turn !== latest.current) return;
    if (rows.error) return setError(message(rows.error));
    setError("");
    setList((rows.data as Order[]).slice(0, size.current));
    setMore(rows.data.length > size.current);
    if (count.count !== null) { setFresh(count.count); onCount(count.count); badge(count.count); }
  }, [tab]);

  useEffect(() => {
    setList(null);
    size.current = PAGE;
    load();
    const refresh = () => { if (document.visibilityState === "visible") load(); };
    const pushed = (e: MessageEvent) => { if (e.data === "commande") load(); };
    const timer = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    navigator.serviceWorker?.addEventListener("message", pushed);
    return () => { latest.current++; clearInterval(timer); document.removeEventListener("visibilitychange", refresh); navigator.serviceWorker?.removeEventListener("message", pushed); };
  }, [load]);

  // Sur ordinateur, la première commande de la liste s'ouvre à côté.
  useEffect(() => { if (wide && !id && list?.length) open(`commandes/${list[0].id}`, true); }, [wide, id, list]);
  // Une commande enregistrée après un changement d'onglet recharge l'onglet affiché.
  const current = useRef(load);
  current.current = load;
  const choose = (t: Order["status"]) => { if (t === tab) return; setTab(t); setList(null); if (wide) open("commandes", true); };
  const page = (
    <>
      <Bar title="Commandes" />
      <main>
        <div class="tabs" role="group" aria-label="Commandes à afficher">
          <button type="button" aria-pressed={tab === "new"} onClick={() => choose("new")}>Nouvelles{fresh > 0 && ` (${fresh})`}</button>
          <button type="button" aria-pressed={tab === "done"} onClick={() => choose("done")}>Traitées</button>
        </div>
        {error ? <Failed text={error} retry={() => load()} /> : !list ? <Loading /> : !list.length ? (
          <div class="empty"><p>{tab === "new" ? "Aucune nouvelle commande." : "Aucune commande traitée."}</p>
            {tab === "new" && <p class="hint">Les commandes envoyées depuis le site arrivent ici.</p>}</div>
        ) : (
          <ul class="orders">{list.map((o) => (
            <li key={o.id}><button type="button" aria-current={wide && o.id === id ? "true" : undefined} onClick={() => open(`commandes/${o.id}`)}>
              <span class="order-top"><strong>{o.name}</strong><span>n° {o.id}</span></span>
              <span>{[o.clinic, o.city].filter(Boolean).join(", ")}</span>
              <span class="hint">{when(o.created_at)} · {plural(o.lines.reduce((n, l) => n + l.qty, 0), "article")}</span>
            </button></li>
          ))}</ul>
        )}
        {more && list && <button type="button" class="button ghost full" onClick={() => { size.current += PAGE; load(); }}>Voir plus</button>}
      </main>
    </>
  );
  return !wide ? page : <div class="split"><aside class="pane">{page}</aside><div class="pane-main">{id ? <OrderDetail key={id} id={id} onCount={onCount} onChange={() => current.current()} /> : list && <p class="empty hint">{list.length ? "Choisissez une commande dans la liste." : "Les commandes s'ouvrent ici."}</p>}</div></div>;
}

export function OrderDetail({ id, onCount, onChange }: { id: number; onCount: (n: number) => void; onChange?: () => void }) {
  const wide = useWide();
  const [o, setOrder] = useState<Order | null | undefined>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setError("");
    const { data, error } = await db.from("orders").select(ORDER_FIELDS).eq("id", id).maybeSingle();
    if (error) setError(message(error)); else setOrder(data as Order | null);
  };
  useEffect(() => { setOrder(undefined); load(); }, [id]);

  const mark = async (status: Order["status"]) => {
    setBusy(true);
    const change = { status, done_at: status === "done" ? new Date().toISOString() : null };
    const { data, error } = await db.from("orders").update(change).eq("id", id).select("id");
    setBusy(false);
    if (error || !data?.length) return setError(message(error) || "Un problème est survenu. Réessayez.");
    setError("");
    if (o) setOrder({ ...o, ...change });
    onChange?.();
    db.from("orders").select("id", { count: "exact", head: true }).eq("status", "new").then(({ count }) => { if (count !== null) { badge(count); onCount(count); } });
  };

  if (!o) return <><Bar title={`Commande n° ${id}`} back="commandes" /><main>{error ? <Failed text={error} retry={load} /> : o === null ? <p class="empty">Cette commande n'existe pas.</p> : <Loading />}</main></>;
  const text = `${greeting()} ${o.name}, merci pour votre commande n° ${o.id} chez Laradent :\n\n${o.lines.map(lineText).join("\n")}\n\n`;
  const answer = <a class="button green" href={whatsapp(international(o.phone), text)} target="_blank" rel="noopener"><WhatsAppIcon />{wide ? "WhatsApp" : "Répondre sur WhatsApp"}</a>;
  const call = <a class="button ghost" href={`tel:+${international(o.phone)}`}><Icon name="phone" />{o.phone}</a>;
  const finish = o.status === "new"
          ? <button type="button" class="button" disabled={busy} onClick={() => mark("done")}><Icon name="check" />Marquer comme traitée</button>
          : <button type="button" class="button ghost" disabled={busy} onClick={() => mark("new")}>Remettre dans les nouvelles</button>;
  return (
    <>
      <Bar title={`Commande n° ${o.id}`} back="commandes" />
      <main class="detail">
        <div><h2>{o.name}</h2>
          <p>{[o.clinic, o.city].filter(Boolean).join(", ")}</p>
          <p class="hint">{when(o.created_at)}{o.status === "done" && " · Traitée"}</p></div>
        {wide ? <div class="actions">{answer}{call}{finish}</div> : <>{answer}{call}</>}
        {wide && error && <p class="error" role="alert">{error}</p>}
        {o.note && <p class="notice"><strong>Remarque</strong><br />{o.note}</p>}
        <ul class="order-lines">{o.lines.map((l, i) => (
          <li key={i}><span class="thumb">{l.image && <img src={photo(l.image, "s")} alt="" />}</span>
            <span><strong>{l.name}</strong>{(l.brand || l.option) && <small>{[l.brand, l.option].filter(Boolean).join(" · ")}</small>}{l.note && <small class="precision">{l.note}</small>}</span>
            <b>× {l.qty}</b></li>
        ))}</ul>
        {!wide && error && <p class="error" role="alert">{error}</p>}
        {!wide && finish}
      </main>
    </>
  );
}
