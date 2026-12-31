import { useEffect, useState } from "preact/hooks";
import { api, dirhams, lineText, plural, validPhone, WHATSAPP, WHATSAPP_LABEL, whatsapp } from "../lib/shared";
import { clear, lineKey, setNote, setOptions, setQty, useCart } from "./cart";
import type { Shop } from "./data";
import { Header } from "./pages";
import { Icon, OptionPicker, Photo, Stepper, WhatsAppIcon } from "./parts";

const KEY = "laradent-client";
const REF = "laradent-envoi";
const NOTE = "laradent-remarque";
const empty = { name: "", phone: "", clinic: "", city: "" };
function saved() { try { return { ...empty, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return empty; } }
// Même contenu renvoyé après une coupure : même référence, donc une seule commande.
// Contenu modifié entre-temps : nouvelle référence, pour ne rien perdre.
function reference(content: string): string {
  try {
    const known = JSON.parse(localStorage.getItem(REF) ?? "null");
    if (known?.content === content) return known.ref;
    const ref = crypto.randomUUID();
    localStorage.setItem(REF, JSON.stringify({ ref, content }));
    return ref;
  } catch { return crypto.randomUUID(); }
}
const savedNote = () => { try { return sessionStorage.getItem(NOTE) ?? ""; } catch { return ""; } };
const forget = () => { try { localStorage.removeItem(REF); } catch { /* navigation privée */ } };

export function OrderPage({ shop }: { shop: Shop }) {
  const cart = useCart();
  const [who, setWho] = useState(saved);
  const [note, setOrderNote] = useState(savedNote);
  const [state, setState] = useState<"" | "sending" | "failed">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ number: number; text: string } | null>(null);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(who)); } catch { /* navigation privée */ } }, [who]);

  useEffect(() => { try { sessionStorage.setItem(NOTE, note); } catch { /* navigation privée */ } }, [note]);

  const rows = cart.flatMap((l) => { const p = shop.byId.get(l.id); return p ? [{ l, p, key: lineKey(l) }] : []; });
  // Le produit a changé depuis l'ajout : ses choix sont à refaire.
  const stale = (r: (typeof rows)[number]) => r.p.options.some((o) => !o.values.includes(r.l.options[o.name]));
  const toFix = rows.filter(stale);
  const gone = cart.length - rows.length;
  const total = rows.reduce((n, r) => n + r.l.qty, 0);
  const list = rows.map(({ l, p }) => lineText({ name: p.name, brand: p.brand, qty: l.qty, note: l.note.trim(), option: p.options.filter((o) => l.options[o.name]).map((o) => `${o.name} : ${l.options[o.name]}`).join(" · ") })).join("\n");

  const refuse = (text: string, target: string) => {
    setError(text);
    const el = document.querySelector<HTMLElement>(target);
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  };
  const complete = () => !toFix.length || (refuse(`Choisissez à nouveau : ${toFix.map((r) => r.p.name).join(", ")}.`, ".to-fix button"), false);

  const send = async (e: Event) => {
    e.preventDefault();
    if (state === "sending") return;
    setError("");
    if (!complete()) return;
    if (who.name.trim().length < 2) return refuse("Indiquez votre nom.", "[name=name]");
    if (!validPhone(who.phone)) return refuse("Vérifiez votre numéro de téléphone.", "[name=phone]");
    setState("sending");
    try {
      const content = { ...who, note, lines: rows.map(({ l }) => ({ id: l.id, qty: l.qty, options: l.options, note: l.note })) };
      const r = await api<{ number: number }>({ action: "order", ref: reference(JSON.stringify(content)), ...content });
      setDone({ number: r.number, text: list });
      forget();
      clear();
      setOrderNote("");
      scrollTo(0, 0);
      setState("");
    } catch (err) {
      const { status, message } = err as Error & { status?: number };
      setError(status === 429 ? `Trop de commandes envoyées. Réessayez dans une heure, ou appelez le ${WHATSAPP_LABEL}.` : message);
      setState("failed");
    }
  };

  if (done) {
    return (
      <><Header title="Commande envoyée" />
        <main class="sent"><span class="tick"><Icon name="check" /></span>
          <h1>Merci, votre commande est envoyée</h1>
          <p class="number">Commande n° {done.number}</p>
          <p>Laradent vous répond sur WhatsApp pour le prix, le paiement et la livraison.</p>
          <pre>{done.text}</pre>
          <a class="button" href="/">Retour au catalogue</a>
          <a class="button ghost" href={whatsapp(WHATSAPP, `Bonjour Laradent, au sujet de ma commande n° ${done.number} : `)} target="_blank" rel="noopener"><WhatsAppIcon />Écrire à Laradent</a>
        </main></>
    );
  }
  if (!rows.length) {
    return <><Header title="Ma commande" /><main class="empty">{gone > 0 && <p class="notice">{gone > 1 ? "Les produits de votre liste ne sont" : "Le produit de votre liste n'est"} plus au catalogue.</p>}<p>Votre commande est vide.</p><p class="hint">Touchez + sur un produit pour l'ajouter ici.</p><a class="button" href="/">Voir le catalogue</a></main></>;
  }
  const field = (k: keyof typeof empty) => ({ value: who[k], onInput: (e: { currentTarget: HTMLInputElement }) => setWho({ ...who, [k]: e.currentTarget.value }) });
  return (
    <>
      <Header title="Ma commande" />
      <main class="order">
        <h1 class="sr">Ma commande</h1>
        {gone > 0 && <p class="notice">{plural(gone, "produit")} de votre liste {gone > 1 ? "ne sont" : "n'est"} plus au catalogue.</p>}
        <ul class="lines">
          {rows.map(({ l, p, key }) => (
            <li key={key} class={stale({ l, p, key }) ? "to-fix" : undefined}>
              <a class="shot" href={`/produit/${p.slug}`} aria-label={p.name}><Photo p={p} eager /></a>
              <div class="line-text">
                <a href={`/produit/${p.slug}`}>{p.name}</a>
                <small>{[p.brand, ...Object.entries(l.options).map((o) => o.join(" : "))].filter(Boolean).join(" · ")}</small>
                {p.price && <span class="price">{dirhams(p.price)}</span>}
              </div>
              <button type="button" class="round small" aria-label={`Retirer ${p.name}`} onClick={() => setQty(key, 0)}><Icon name="close" /></button>
              {stale({ l, p, key }) && <div class="again"><OptionPicker p={p} missing value={l.options} onChange={(v) => setOptions(key, v)} /></div>}
              <input class="line-note" aria-label={`Précision pour ${p.name}`} placeholder="Référence, taille, teinte…" maxLength={120} value={l.note} onInput={(e) => setNote(key, e.currentTarget.value)} />
              <Stepper qty={l.qty} min={1} label={p.name} onChange={(n) => setQty(key, n)} />
            </li>
          ))}
        </ul>
        <form onSubmit={send} noValidate>
          <h2>Vos coordonnées</h2>
          <label class="field"><span>Nom</span><input name="name" autocomplete="name" maxLength={80} {...field("name")} /></label>
          <label class="field"><span>Téléphone (WhatsApp)</span><input name="phone" type="tel" autocomplete="tel" maxLength={30} placeholder="06 12 34 56 78" {...field("phone")} /></label>
          <label class="field"><span>Cabinet <small>(facultatif)</small></span><input name="organization" autocomplete="organization" maxLength={120} {...field("clinic")} /></label>
          <label class="field"><span>Ville <small>(facultatif)</small></span><input name="city" autocomplete="address-level2" maxLength={80} {...field("city")} /></label>
          {Object.values(who).some((v) => v) && <p class="hint">Gardées sur cet appareil pour votre prochaine commande. <button type="button" class="link" onClick={() => { try { localStorage.removeItem(KEY); } catch { /* navigation privée */ } forget(); setWho(empty); }}>Effacer</button></p>}
          <label class="field"><span>Remarque <small>(facultatif)</small></span><textarea rows={3} maxLength={1000} value={note} onInput={(e) => setOrderNote(e.currentTarget.value)} /></label>
          {error && (state === "failed" ? <div class="notice failed" role="alert"><strong>Votre commande n'est pas confirmée.</strong><p>{error}</p><p>Votre liste est gardée. Touchez « Réessayer » : la même commande n'est jamais enregistrée deux fois.</p></div> : <p class="error" role="alert">{error}</p>)}
          <button class="button" disabled={state === "sending"}>{state === "sending" ? "Envoi…" : state === "failed" ? "Réessayer" : `Envoyer la commande (${plural(total, "article")})`}</button>
          <p class="hint center">Prix, paiement et livraison sont confirmés sur WhatsApp.</p>
        </form>
      </main>
    </>
  );
}
