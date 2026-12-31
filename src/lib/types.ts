export type Option = { name: string; values: string[] };
export type Category = { id: number; parent: number | null; name: string; slug: string };
export type CatalogueProduct = {
  id: number;
  slug: string;
  name: string;
  brand: string;
  options: Option[];
  images: string[];
  cats: number[];
  // En dirhams, absent tant que l'admin n'en a pas mis.
  price?: number;
};
export type Banner = { id: number; image: string; link: string };
// « banners » manque dans une copie faite avant leur arrivée.
export type Catalogue = { banners?: Banner[]; categories: Category[]; products: CatalogueProduct[] };

// Ligne de commande telle qu'enregistrée.
export type OrderLine = { id: number; name: string; brand: string; option: string; note?: string; qty: number; image: string | null };
