import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { CatalogueProduct } from "../lib/types";
import { dirhams, photo } from "../lib/shared";
import { add, lineKey, MAX, quantity, setQty, useCart } from "./cart";

const PATHS = {
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  back: "M15 5l-7 7 7 7",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  down: "M6 9l6 6 6-6",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  zoom: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
export { WhatsAppIcon } from "../lib/whatsapp-icon";

export function Photo({ p, size = "s", eager }: { p: Pick<CatalogueProduct, "images" | "name">; size?: "s" | "l"; eager?: boolean }) {
  return p.images[0]
    ? <img src={photo(p.images[0], size)} alt="" loading={eager ? "eager" : "lazy"} decoding="async" />
    : <span class="no-photo">Photo à venir</span>;
}

export function Stepper({ qty, onChange, label, min = 0 }: { qty: number; onChange: (n: number) => void; label: string; min?: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = parseInt(draft, 10);
    setDraft(null);
    if (Number.isFinite(n)) onChange(Math.max(min, Math.min(MAX, n)));
  };
  return (
    <div class="stepper" role="group" aria-label={`Quantité, ${label}`}>
      <button type="button" aria-label="Enlever un" disabled={qty <= min} onClick={() => onChange(qty - 1)}><Icon name="minus" /></button>
      <input inputMode="numeric" aria-label="Quantité" value={draft ?? String(qty)}
        onFocus={(e) => e.currentTarget.select()}
        onInput={(e) => setDraft(e.currentTarget.value.replace(/\D/g, "").slice(0, 4))}
        onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      <button type="button" aria-label="Ajouter un" onClick={() => onChange(qty + 1)}><Icon name="plus" /></button>
    </div>
  );
}

// Panneau qui monte du bas de l'écran.
export function Sheet({ title, tall, onClose, children }: { title: string; tall?: boolean; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    document.documentElement.classList.add("locked");
    return () => { document.documentElement.classList.remove("locked"); d.close(); };
  }, []);
  return (
    <dialog ref={ref} class={`sheet${tall ? " tall" : ""}`} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="sheet-in">
        <header><h2>{title}</h2><button type="button" class="round" aria-label="Fermer" onClick={onClose}><Icon name="close" /></button></header>
        {children}
      </div>
    </dialog>
  );
}

export function OptionPicker({ p, value, onChange, missing }: { p: CatalogueProduct; value: Record<string, string>; onChange: (v: Record<string, string>) => void; missing: boolean }) {
  return (
    <>
      {p.options.map((o) => (
        <fieldset class="options" key={o.name}>
          <legend>{o.name}{missing && !o.values.includes(value[o.name]) && <em> Choisissez une option</em>}</legend>
          <div class="chips wrap">
            {o.values.map((v) => (
              <button type="button" key={v} class="chip" aria-pressed={value[o.name] === v} onClick={() => onChange({ ...value, [o.name]: v })}>{v}</button>
            ))}
          </div>
        </fieldset>
      ))}
    </>
  );
}

function OptionSheet({ p, onClose }: { p: CatalogueProduct; onClose: () => void }) {
  const [value, setValue] = useState<Record<string, string>>({});
  const [qty, setCount] = useState(1);
  const [missing, setMissing] = useState(false);
  return (
    <Sheet title={p.name} onClose={onClose}>
      <OptionPicker p={p} value={value} onChange={setValue} missing={missing} />
      <div class="add-row">
        <Stepper qty={qty} min={1} onChange={setCount} label={p.name} />
        <button type="button" class="button" onClick={() => {
          if (p.options.some((o) => !value[o.name])) return setMissing(true);
          add(p, value, qty);
          onClose();
        }}>Ajouter</button>
      </div>
    </Sheet>
  );
}

export function Card({ p, eager }: { p: CatalogueProduct; eager?: boolean }) {
  const cart = useCart();
  const [open, setOpen] = useState(false);
  const qty = quantity(cart, p.id);
  const only = cart.filter((l) => l.id === p.id);
  return (
    <li class="card">
      <a href={`/produit/${p.slug}`}>
        <span class="shot"><Photo p={p} eager={eager} /></span>
        <span class="card-brand">{p.brand}</span>
        <span class="card-name">{p.name}</span>
        {p.price && <span class="price">{dirhams(p.price)}</span>}
      </a>
      <div class="card-add">
        {p.options.length > 0 ? (
          <button type="button" class={`plus wide${qty ? " has" : ""}`} aria-label={`Choisir les options de ${p.name}`} onClick={() => setOpen(true)}>
            {qty ? <><Icon name="check" />{qty} ajouté{qty > 1 ? "s" : ""}</> : <>Choisir</>}
          </button>
        ) : qty && only[0] ? (
          <Stepper qty={qty} label={p.name} onChange={(n) => setQty(lineKey(only[0]), n)} />
        ) : (
          <button type="button" class="plus" aria-label={`Ajouter ${p.name} à ma commande`} onClick={() => add(p)}><Icon name="plus" /></button>
        )}
      </div>
      {open && <OptionSheet p={p} onClose={() => setOpen(false)} />}
    </li>
  );
}

// Dans la page envoyée par le Worker : les premières cartes seulement, le reste s'ajoute dans le navigateur.
const FIRST = typeof document === "undefined" ? 12 : Infinity;
export const Grid = ({ items }: { items: CatalogueProduct[] }) => (
  <ul class="grid">{items.slice(0, FIRST).map((p, i) => <Card key={p.id} p={p} eager={i < 4} />)}</ul>
);
