import { useSyncExternalStore } from "preact/compat";

// Navigation sans rechargement. La position de défilement est gardée pour que
// « retour » ramène au même produit dans la liste.
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const current = () => location.pathname + location.search;
let pendingY: number | null = null;
let depth = 0;

const remember = () => history.replaceState({ ...history.state, y: scrollY }, "");

export function go(to: string, replace = false) {
  if (to === current()) { scrollTo(0, 0); return; }
  remember();
  if (replace) history.replaceState({ y: 0 }, "", to);
  else { history.pushState({ y: 0 }, "", to); depth++; }
  pendingY = 0;
  emit();
}
export function back(fallback: string) {
  if (depth > 0) history.back();
  else go(fallback, true);
}
// Une page a déjà été ouverte dans ce site : la petite photo est donc en mémoire.
export const moved = () => depth > 0;

export function start() {
  history.scrollRestoration = "manual";
  addEventListener("popstate", () => { depth = Math.max(0, depth - 1); pendingY = history.state?.y ?? 0; emit(); });
  addEventListener("pagehide", remember);

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.("a");
    if (!a || a.target || a.origin !== location.origin || a.pathname.startsWith("/admin")) return;
    e.preventDefault();
    go(a.pathname + a.search);
  });
}

export function takeScroll(): number | null { const y = pendingY; pendingY = null; return y; }
export const initialScroll = (): number => history.state?.y ?? 0;

export const usePath = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, current);
