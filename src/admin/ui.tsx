import { useSyncExternalStore } from "preact/compat";

const PATHS = {
  back: "M15 5l-7 7 7 7", plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6L6 18", check: "M5 12.5l4.5 4.5L19 7.5",
  orders: "M6 3h12l2 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8zM4 8h16M9 12h6",
  products: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z",
  next: "M9 5l7 7-7 7", folders: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", tag: "M4 4h8l8 8-8 8-8-8zM8.5 8.5h.01",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", install: "M12 4v11M7 11l5 5 5-5M5 20h14", leave: "M10 4H5v16h5M9 12h11M16 8l4 4-4 4",
  up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6",
  gallery: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01",
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
export { WhatsAppIcon } from "../lib/whatsapp-icon";

// Pages après le « # » : l'app installée sur le téléphone s'ouvre toujours à la même adresse.
const route = () => location.hash.replace(/^#\/?/, "") || "commandes";
const listeners = new Set<() => void>();
let guard: (() => boolean) | null = null;
let shown = route();
addEventListener("hashchange", () => {
  if (route() === shown) return;
  // Bouton retour du téléphone avec des changements non enregistrés.
  if (guard && !guard()) return history.pushState(null, "", `#/${shown}`);
  guard = null;
  shown = route();
  listeners.forEach((l) => l());
});
export const useRoute = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => shown);

// Ordinateur : menu à gauche, listes et fiches côte à côte. En dessous, l'écran du téléphone.
const screen = matchMedia("(min-width: 1000px)");
export const isWide = () => screen.matches;
export const useWide = () => useSyncExternalStore((l) => { screen.addEventListener("change", l); return () => screen.removeEventListener("change", l); }, isWide);

export const setGuard = (g: (() => boolean) | null) => { guard = g; };
export function open(to: string, replace = false) {
  if (to === shown) return scrollTo(0, 0);
  if (guard && !guard()) return;
  guard = null;
  if (replace) location.replace(`#/${to}`); else location.hash = `/${to}`;
  scrollTo(0, 0);
}

export function Bar({ title, back, children }: { title: string; back?: string; children?: preact.ComponentChildren }) {
  // Sur ordinateur, le menu et l'arbre des catégories remplacent ce retour.
  const wide = useWide();
  const known = wide && back && (back === "reglages" || back === "commandes" || (back.startsWith("categories") && !shown.endsWith("/ajouter")));
  return <header class="top">{back && !known && <button type="button" class="round" aria-label="Retour" onClick={() => open(back)}><Icon name="back" /></button>}<h1>{title}</h1>{children}</header>;
}
export const Loading = () => <p class="empty hint" role="status">Chargement…</p>;
export const Failed = ({ text, retry }: { text: string; retry: () => void }) => <div class="empty"><p class="error" role="alert">{text}</p><button type="button" class="button" onClick={retry}>Réessayer</button></div>;
