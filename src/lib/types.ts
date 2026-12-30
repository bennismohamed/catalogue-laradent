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
};
export type Catalogue = { categories: Category[]; products: CatalogueProduct[] };

// Ligne de commande telle qu'enregistrée.
export type OrderLine = { id: number; name: string; brand: string; option: string; note?: string; qty: number; image: string | null };
