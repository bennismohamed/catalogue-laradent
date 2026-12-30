import { useSyncExternalStore } from "preact/compat";
import type { CatalogueProduct } from "../lib/types";

export type CartLine = { id: number; options: Record<string, string>; note: string; qty: number };
const KEY = "laradent-commande";
export const MAX = 9999;

const keyOf = (id: number, options: Record<string, string>) => `${id}|${Object.entries(options).sort().map((o) => o.join("=")).join("|")}`;
export const lineKey = (l: CartLine) => keyOf(l.id, l.options);

function load(): CartLine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((l) => Number.isInteger(l?.id) && l.qty > 0 && l.options).map((l) => ({ ...l, note: l.note ?? "" })) : [];
  } catch { return []; }
}
let lines = load();
const listeners = new Set<() => void>();
function set(next: CartLine[]) {
  lines = next;
  try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch { /* navigation privée */ }
  listeners.forEach((l) => l());
}
// Même liste dans deux onglets ouverts.
if (typeof document !== "undefined") addEventListener("storage", (e) => { if (e.key === KEY) { lines = load(); listeners.forEach((l) => l()); } });

export const useCart = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => lines);
export const quantity = (cart: CartLine[], id: number) => cart.reduce((n, l) => n + (l.id === id ? l.qty : 0), 0);

export function add(p: CatalogueProduct, options: Record<string, string> = {}, qty = 1, note = "") {
  const key = keyOf(p.id, options);
  const found = lines.find((l) => lineKey(l) === key);
  if (!found) return set([...lines, { id: p.id, options, note, qty }]);
  const joined = note && found.note && !found.note.includes(note) ? `${found.note}, ${note}`.slice(0, 120) : note || found.note;
  set(lines.map((l) => (l === found ? { ...l, qty: Math.min(MAX, l.qty + qty), note: joined } : l)));
}
export const setQty = (key: string, qty: number) =>
  set(qty < 1 ? lines.filter((l) => lineKey(l) !== key) : lines.map((l) => (lineKey(l) === key ? { ...l, qty: Math.min(MAX, qty) } : l)));
export const setNote = (key: string, note: string) => set(lines.map((l) => (lineKey(l) === key ? { ...l, note } : l)));
export function setOptions(key: string, options: Record<string, string>) {
  const line = lines.find((l) => lineKey(l) === key);
  if (!line) return;
  const target = keyOf(line.id, options);
  const twin = lines.find((l) => l !== line && lineKey(l) === target);
  set(twin
    ? lines.filter((l) => l !== line).map((l) => (l === twin ? { ...l, qty: Math.min(MAX, l.qty + line.qty) } : l))
    : lines.map((l) => (l === line ? { ...l, options } : l)));
}
export const clear = () => set([]);
