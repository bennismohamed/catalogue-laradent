import { render } from "preact";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import "@fontsource-variable/figtree";
import "./site.css";
import { plural } from "../lib/shared";
import { useCart } from "./cart";
import { loadDescriptions, loadShop, type Shop } from "./data";
import { OrderPage } from "./order";
import { BrandPage, BrandsPage, CategoryPage, Header, Home, NotFound, ProductPage, SearchPage } from "./pages";
import { Icon } from "./parts";
import { initialScroll, takeScroll, usePath } from "./router";

function title(shop: Shop, kind: string, slug: string): string {
  const name = kind === "produit" ? shop.bySlug.get(slug)?.name : kind === "categorie" ? shop.categoryBySlug.get(slug)?.name
    : kind === "marque" ? shop.brands.find((b) => b.slug === slug)?.name
    : { commande: "Ma commande", recherche: "Recherche", marques: "Toutes les marques" }[kind];
  return name ? `${name} | Laradent` : "Laradent, produits médico-dentaires au Maroc";
}

function OrderBar({ shop }: { shop: Shop }) {
  const cart = useCart().filter((l) => shop.byId.has(l.id));
  const total = cart.reduce((n, l) => n + l.qty, 0);
  return (
    <div class="order-bar"><a href="/commande" class={total ? "full" : ""}><Icon name="list" />Ma commande<span aria-live="polite">{total ? plural(total, "article") : "vide"}</span></a></div>
  );
}

function App() {
  const path = usePath();
  const [shop, setShop] = useState<Shop | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); loadShop().then(setShop, () => setFailed(true)); };
  useEffect(load, []);
  useEffect(() => { if (shop) { const t = setTimeout(() => loadDescriptions().catch(() => {}), 1500); return () => clearTimeout(t); } }, [shop]);

  const url = new URL(path, location.origin);
  const [, kind = "", raw = ""] = url.pathname.split("/");
  const slug = raw.toLowerCase();
  useLayoutEffect(() => { if (shop) scrollTo(0, initialScroll()); }, [shop]);
  useLayoutEffect(() => { const y = takeScroll(); if (y !== null) scrollTo(0, y); if (shop) document.title = title(shop, kind, slug);
    // Clavier et lecteur d'écran repartent du contenu de la nouvelle page.
    if (y !== null) { const m = document.querySelector("main"); if (m) { m.tabIndex = -1; m.focus({ preventScroll: true }); } } }, [path, shop]);

  if (!shop) {
    return failed
      ? <><Header /><main class="empty"><p>Le catalogue n'a pas pu se charger.</p><button type="button" class="button" onClick={load}>Réessayer</button></main></>
      : <><Header /><main aria-busy="true"><div class="search-link ghosted" /><div class="tiles">{Array.from({ length: 6 }, (_, i) => <div key={i} class="tile ghosted" />)}</div></main></>;
  }
  const page = url.pathname === "/" ? <Home shop={shop} />
    : kind === "categorie" ? <CategoryPage shop={shop} slug={slug} brand={url.searchParams.get("marque") ?? ""} />
    : kind === "produit" ? <ProductPage shop={shop} slug={slug} />
    : kind === "marque" ? <BrandPage shop={shop} slug={slug} />
    : kind === "marques" ? <BrandsPage shop={shop} />
    : kind === "recherche" ? <SearchPage shop={shop} query={url.searchParams.get("q") ?? ""} />
    : kind === "commande" ? <OrderPage shop={shop} />
    : <NotFound />;
  return <>{page}{kind !== "commande" && <OrderBar shop={shop} />}</>;
}

render(<App />, document.getElementById("app")!);
