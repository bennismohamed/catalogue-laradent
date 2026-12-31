import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Banner, CatalogueProduct } from "../lib/types";
import { byName, photo, plural, slugify, WHATSAPP, WHATSAPP_LABEL, whatsapp } from "../lib/shared";
import { add, useCart } from "./cart";
import { description, loadDescriptions, type Shop } from "./data";
import { back, go, moved } from "./router";
import { Grid, Icon, OptionPicker, Photo, Sheet, Stepper, WhatsAppIcon } from "./parts";

export function Header({ title, fallback = "/" }: { title?: string; fallback?: string }) {
  return (
    <header class="top">
      <div class="top-in">
        {title === undefined
          ? <a href="/" class="logo"><img src="/img/logo.webp" width="172" height="40" alt="Laradent" /></a>
          : <>
              <button type="button" class="round" aria-label="Retour" onClick={() => back(fallback)}><Icon name="back" /></button>
              <a href="/" class="mark" aria-label="Accueil Laradent"><img src="/img/mark.webp" width="34" height="31" alt="" /></a>
              <span class="top-title">{title}</span>
            </>}
        {title === undefined
          ? <a class="wa-link" href={whatsapp(WHATSAPP, "Bonjour Laradent, ")} target="_blank" rel="noopener"><WhatsAppIcon />Nous écrire</a>
          : <a href="/recherche" class="round" aria-label="Rechercher"><Icon name="search" /></a>}
      </div>
    </header>
  );
}

// Photo de la tuile : un produit de la catégorie pas déjà montré plus haut.
function covers(shop: Shop) {
  const seen = new Set<string>();
  return shop.children(null).map((c) => {
    const list = shop.inCategory(c.id);
    const p = list.find((x) => x.images[0] && !seen.has(x.images[0])) ?? list[0];
    if (p.images[0]) seen.add(p.images[0]);
    return { c, p, count: list.length };
  });
}

// Bannières choisies dans l'admin. Elles avancent seules jusqu'au premier toucher.
function Banners({ shop }: { shop: Shop }) {
  const track = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  const { banners } = shop;
  // Les bannières suivantes attendent que la page soit chargée : la première passe seule.
  const [rest, setRest] = useState(false);
  useEffect(() => {
    const go = () => setRest(true);
    if (document.readyState === "complete") return go();
    addEventListener("load", go);
    return () => removeEventListener("load", go);
  }, []);
  const step = () => { const li = track.current?.children[1] as HTMLElement | undefined; return li ? li.offsetLeft - (track.current!.children[0] as HTMLElement).offsetLeft : 1; };
  const show = (i: number) => track.current?.scrollTo({ left: i * step(), behavior: "smooth" });
  useEffect(() => {
    const t = track.current;
    if (!t || banners.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => {
      if (document.hidden || scrollY > t.offsetTop + t.offsetHeight) return;
      const end = t.scrollLeft + t.clientWidth >= t.scrollWidth - 4;
      if (t.scrollWidth > t.clientWidth + 4) show(end ? 0 : Math.round(t.scrollLeft / step()) + 1);
    }, 6000);
    const stop = () => clearInterval(timer);
    const box = t.parentElement!;
    for (const e of ["pointerdown", "wheel", "focusin"]) box.addEventListener(e, stop, { passive: true, once: true });
    return stop;
  }, [banners]);
  if (!banners.length) return null;
  const target = (b: Banner) => { const [, kind, slug = ""] = b.link.split("/"); return kind === "produit" ? shop.bySlug.get(slug)?.name : kind === "categorie" ? shop.categoryBySlug.get(slug)?.name : undefined; };
  return (
    <section class="banners" aria-label="À la une">
      <ul ref={track} onScroll={(e) => setAt(Math.min(banners.length - 1, Math.round(e.currentTarget.scrollLeft / step())))}>{banners.map((b, i) => {
        const name = target(b);
        const img = (!i || rest) && <img src={photo(b.image, "l")} width="1080" height="540" alt={name ?? "Annonce Laradent"} decoding="async" fetchpriority={i ? "low" : "high"} />;
        // Un produit masqué depuis : la bannière reste, sans lien.
        return <li key={b.id}>{name ? <a href={b.link}>{img}</a> : img}</li>;
      })}</ul>
      {banners.length > 1 && <div class="dots">{banners.map((b, i) => <button type="button" key={b.id} aria-label={`Bannière ${i + 1}`} aria-current={i === at ? "true" : undefined} onClick={() => show(i)} />)}</div>}
    </section>
  );
}

export function Home({ shop }: { shop: Shop }) {
  const tiles = useMemo(() => covers(shop), [shop]);
  const top = useMemo(() => [...shop.brands].sort((a, b) => b.count - a.count).slice(0, 12), [shop]);
  return (
    <>
      <Header />
      <main>
        <h1 class="sr">Catalogue Laradent, produits médico-dentaires</h1>
        <a href="/recherche" class="search-link"><Icon name="search" />Chercher parmi {shop.products.length} produits</a>
        <Banners shop={shop} />
        <ul class="tiles">
          {tiles.map(({ c, p, count }, i) => (
            <li key={c.id}><a href={`/categorie/${c.slug}`} class="tile">
              <span class="shot"><Photo p={p} eager={i < 4 && !shop.banners.length} /></span>
              <span class="tile-name">{c.name}</span>
              <span class="tile-count">{plural(count, "produit")}</span>
            </a></li>
          ))}
        </ul>
        <section class="brands">
          <h2>Marques</h2>
          <div class="chips wrap">{top.map((b) => <a key={b.slug} class="chip" href={`/marque/${b.slug}`}>{b.name}</a>)}</div>
          <a class="more" href="/marques">Voir les {shop.brands.length} marques</a>
        </section>
      </main>
      <Footer />
    </>
  );
}

export const Footer = () => (
  <footer class="foot">
    <p><strong>Laradent</strong><br />Produits médico-dentaires, Rabat</p>
    <a href={whatsapp(WHATSAPP, "Bonjour Laradent, ")} target="_blank" rel="noopener"><WhatsAppIcon />{WHATSAPP_LABEL}</a>
  </footer>
);

function BrandFilter({ items, value, onChange }: { items: CatalogueProduct[]; value: string; onChange: (b: string) => void }) {
  const [open, setOpen] = useState(false);
  const counts = new Map<string, number>();
  for (const p of items) if (p.brand) counts.set(p.brand, (counts.get(p.brand) ?? 0) + 1);
  if (counts.size < 2 && !value) return null;
  const list = [...counts].sort((a, b) => byName(a[0], b[0]));
  const pick = (b: string) => { onChange(b); setOpen(false); };
  return (
    <>
      <button type="button" class="select" aria-pressed={!!value} onClick={() => setOpen(true)}>{value || "Toutes les marques"}<Icon name="down" /></button>
      {open && (
        <Sheet title="Marque" onClose={() => setOpen(false)}>
          <ul class="choices">
            <li><button type="button" aria-pressed={!value} onClick={() => pick("")}>Toutes les marques<span>{items.length}</span></button></li>
            {list.map(([b, n]) => <li key={b}><button type="button" aria-pressed={value === b} onClick={() => pick(b)}>{b}<span>{n}</span></button></li>)}
          </ul>
        </Sheet>
      )}
    </>
  );
}

type Choice = { slug: string; name: string; count: number; depth: number };
// Liste déroulante : un bouton qui dit où l'on est, et toutes les possibilités d'un coup.
function Picker({ label, title, value, items, active }: { label: string; title: string; value: string; items: Choice[]; active: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class="picker" aria-haspopup="dialog" onClick={() => setOpen(true)}><span><small>{label}</small>{value}</span><Icon name="down" /></button>
      {open && (
        <Sheet title={title} onClose={() => setOpen(false)}>
          <ul class="choices">{items.map((c) => (
            <li key={c.slug + c.name}><a href={`/categorie/${c.slug}`} class={c.depth ? "deep" : undefined} aria-current={c.slug === active ? "page" : undefined} onClick={() => setOpen(false)}>{c.name}<span>{c.count}</span></a></li>
          ))}</ul>
        </Sheet>
      )}
    </>
  );
}

export function CategoryPage({ shop, slug, brand }: { shop: Shop; slug: string; brand: string }) {
  const cat = shop.categoryBySlug.get(slug);
  if (!cat || !shop.inCategory(cat.id).length) return <NotFound />;
  let root = cat;
  while (root.parent) root = shop.categories.find((c) => c.id === root.parent)!;
  const choice = (c: typeof cat, depth = 0): Choice => ({ slug: c.slug, name: c.name, count: shop.inCategory(c.id).length, depth });
  const below = (id: number, depth: number): Choice[] => shop.children(id).flatMap((c) => [choice(c, depth), ...below(c.id, depth + 1)]);
  const types = below(root.id, 0);
  const all = shop.inCategory(cat.id);
  const items = brand ? all.filter((p) => p.brand === brand) : all;
  return (
    <>
      <Header title={cat.name} />
      <div class="switcher"><div class="pickers">
        <Picker label="Catégorie" title="Catégories" value={root.name} active={root.slug} items={shop.children(null).map((c) => choice(c))} />
        {types.length > 0 && <Picker label="Type" title={root.name} value={cat === root ? "Tout voir" : cat.name} active={cat.slug} items={[{ ...choice(root), name: "Tout voir" }, ...types]} />}
      </div></div>
      <main>
        <h1 class="sr">{cat.name}</h1>
        <div class="bar"><span>{plural(items.length, "produit")}</span>
          <BrandFilter items={all} value={brand} onChange={(b) => go(`/categorie/${slug}` + (b ? `?marque=${encodeURIComponent(b)}` : ""), true)} /></div>
        {items.length ? <Grid items={items} /> : <p class="empty">Aucun produit de cette marque ici.</p>}
      </main>
    </>
  );
}

export function BrandPage({ shop, slug }: { shop: Shop; slug: string }) {
  const brand = shop.brands.find((b) => b.slug === slug);
  if (!brand) return <NotFound />;
  const items = shop.products.filter((p) => slugify(p.brand) === slug);
  return <><Header title={brand.name} fallback="/marques" /><main><h1 class="sr">{brand.name}</h1><div class="bar"><span>{plural(items.length, "produit")}</span></div><Grid items={items} /></main></>;
}

export function BrandsPage({ shop }: { shop: Shop }) {
  return (
    <><Header title="Marques" /><main><h1 class="sr">Toutes les marques</h1>
      <ul class="choices links">{shop.brands.map((b) => <li key={b.slug}><a href={`/marque/${b.slug}`}>{b.name}<span>{b.count}</span></a></li>)}</ul>
    </main></>
  );
}

export function SearchPage({ shop, query }: { shop: Shop; query: string }) {
  const [text, setText] = useState(query);
  const [, ready] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!query) input.current?.focus(); loadDescriptions().then(() => ready(1), () => {}); }, []);
  // L'adresse suit la recherche : « retour » depuis un produit la retrouve.
  useEffect(() => { history.replaceState(history.state, "", text.trim() ? `/recherche?q=${encodeURIComponent(text.trim())}` : "/recherche"); }, [text]);
  const items = shop.search(text);
  return (
    <>
      <header class="top"><form class="top-in" role="search" action="/recherche" onSubmit={(e) => { e.preventDefault(); input.current?.blur(); }}>
        <button type="button" class="round" aria-label="Retour" onClick={() => back("/")}><Icon name="back" /></button>
        <input ref={input} type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck={false} class="search" placeholder="Produit, marque, référence" aria-label="Rechercher un produit" value={text} onInput={(e) => { setText(e.currentTarget.value); scrollTo(0, 0); }} />
      </form></header>
      <main>
        <h1 class="sr">Recherche</h1>
        {!text.trim() ? (
          <><p class="hint">Ou choisissez une catégorie</p><ul class="choices links">{shop.children(null).map((c) => <li key={c.id}><a href={`/categorie/${c.slug}`}>{c.name}<span>{shop.inCategory(c.id).length}</span></a></li>)}</ul></>
        ) : items.length ? (
          <><div class="bar" aria-live="polite"><span>{plural(items.length, "résultat")}</span></div><Grid items={items} /></>
        ) : (
          <div class="empty"><p>Aucun produit trouvé pour « {text.trim()} ».</p>
            <a class="button green" href={whatsapp(WHATSAPP, `Bonjour Laradent, je cherche : ${text.trim()}`)} target="_blank" rel="noopener"><WhatsAppIcon />Demander sur WhatsApp</a></div>
        )}
      </main>
    </>
  );
}

// Texte simple : « - » pour une puce, une ligne qui finit par « : » pour un titre.
function Description({ text }: { text: string }) {
  const lines = text.split("\n").map((l) => l.trim());
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    if (l.startsWith("- ")) {
      const items = [];
      for (; i < lines.length && lines[i].startsWith("- "); i++) items.push(<li>{lines[i].slice(2)}</li>);
      i--;
      out.push(<ul>{items}</ul>);
    } else if (l.length < 100 && (/:$/.test(l) || lines[i + 1]?.startsWith("- "))) out.push(<h3>{l.replace(/\s*:$/, "")}</h3>);
    else out.push(<p>{l}</p>);
  }
  return <div class="prose">{out}</div>;
}

function Zoom({ files, start, onClose }: { files: string[]; start: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [big, setBig] = useState(false);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    document.documentElement.classList.add("locked");
    return () => { document.documentElement.classList.remove("locked"); d.close(); };
  }, []);
  return (
    <dialog ref={ref} class="zoom" aria-label="Photo agrandie" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <button type="button" class="round" aria-label="Fermer" onClick={onClose}><Icon name="close" /></button>
      <div class={`zoom-pan${big ? " big" : ""}`} onClick={() => setBig(!big)}><img src={photo(files[start], "l")} alt="" /></div>
      <p>{big ? "Glissez pour voir toute la photo" : "Touchez la photo pour agrandir"}</p>
    </dialog>
  );
}

export function ProductPage({ shop, slug }: { shop: Shop; slug: string }) {
  const p = shop.bySlug.get(slug);
  return p ? <Product key={p.id} shop={shop} p={p} /> : <NotFound />;
}

function Product({ shop, p }: { shop: Shop; p: CatalogueProduct }) {
  const [options, setOptions] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [qty, setCount] = useState(1);
  const [missing, setMissing] = useState(false);
  const [added, setAdded] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const [text, setText] = useState(description(p.id));
  const picker = useRef<HTMLDivElement>(null);
  const cart = useCart();
  const inCart = cart.filter((l) => l.id === p.id).reduce((n, l) => n + l.qty, 0);
  useEffect(() => { loadDescriptions().then((d) => setText(d[p.id] ?? ""), () => setText("")); }, []);
  useEffect(() => { if (!added) return; const t = setTimeout(() => setAdded(false), 1800); return () => clearTimeout(t); }, [added]);

  const cats = shop.categories.filter((c) => p.cats.includes(c.id));
  // La plus précise : celle qui a le moins de produits.
  const cat = [...cats].sort((a, b) => shop.inCategory(a.id).length - shop.inCategory(b.id).length)[0];
  const related = cat ? shop.inCategory(cat.parent && shop.inCategory(cat.id).length < 3 ? cat.parent : cat.id).filter((x) => x.id !== p.id).slice(0, 6) : [];

  const submit = () => {
    if (p.options.some((o) => !options[o.name])) { setMissing(true); picker.current?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    add(p, options, qty, note.trim());
    setAdded(true); setCount(1); setNote("");
  };
  return (
    <>
      <Header title={cat?.name ?? "Produit"} fallback={cat ? `/categorie/${cat.slug}` : "/"} />
      <main class="product">
        <div class="gallery">
          {p.images.length ? p.images.map((f, i) => (
            <button type="button" key={f} class="shot" aria-label="Agrandir la photo" onClick={() => setZoom(i)}><img src={photo(f, "l")} alt={i ? "" : p.name} loading={i ? "lazy" : "eager"} style={!i && moved() ? { background: `url(${photo(f, "s")}) center / contain no-repeat` } : undefined} /><Icon name="zoom" /></button>
          )) : <span class="shot"><Photo p={p} /></span>}
        </div>
        {p.images.length > 1 && <p class="hint center">{p.images.length} photos, glissez pour les voir</p>}
        <div class="info">
          {p.brand && <a class="brand-link" href={`/marque/${slugify(p.brand)}`}>{p.brand}</a>}
          <h1>{p.name}</h1>
          <div ref={picker}><OptionPicker p={p} value={options} onChange={setOptions} missing={missing} /></div>
          <label class="field"><span>Précision <small>(référence, taille, teinte…)</small></span>
            <input value={note} maxLength={120} onInput={(e) => setNote(e.currentTarget.value)} placeholder="Facultatif" /></label>
          <div class="add-row">
            <Stepper qty={qty} min={1} onChange={setCount} label={p.name} />
            <button type="button" class={`button${added ? " done" : ""}`} onClick={submit}>{added ? <><Icon name="check" />Ajouté</> : "Ajouter à ma commande"}</button>
          </div>
          <p class="in-cart" aria-live="polite">{inCart > 0 ? `${inCart} dans votre commande` : ""}</p>
          {text === undefined ? <p class="hint">Chargement de la description…</p> : text && <><h2>Description</h2><Description text={text} /></>}
        </div>
        {related.length > 0 && <section class="related"><h2>Dans la même catégorie</h2><Grid items={related} /></section>}
      </main>
      {zoom !== null && <Zoom files={p.images} start={zoom} onClose={() => setZoom(null)} />}
    </>
  );
}

export function NotFound() {
  return <><Header title="Page introuvable" /><main class="empty"><p>Cette page ou ce produit n'est plus au catalogue.</p><a class="button" href="/">Voir le catalogue</a></main></>;
}
