import { plural } from "../lib/shared";
import { useCart } from "./cart";
import type { Shop } from "./data";
import { OrderPage } from "./order";
import { BrandPage, BrandsPage, CategoryPage, Header, Home, NotFound, ProductPage, SearchPage } from "./pages";
import { Icon } from "./parts";

export function title(shop: Shop, kind: string, slug: string): string {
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

// Pages communes au navigateur et au Worker, qui envoie la première déjà dessinée.
export function Page({ shop, path }: { shop: Shop; path: string }) {
  const url = new URL(path, "https://x");
  const [, kind = "", raw = ""] = url.pathname.split("/");
  const slug = raw.toLowerCase();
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

export const Waiting = () => <><Header /><main aria-busy="true"><div class="search-link ghosted" /><div class="tiles">{Array.from({ length: 6 }, (_, i) => <div key={i} class="tile ghosted" />)}</div></main></>;
