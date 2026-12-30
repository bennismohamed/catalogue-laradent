import { render } from "preact";
import { useEffect, useLayoutEffect } from "preact/hooks";
import "@fontsource-variable/figtree";
import "./site.css";
import { Page, title, Waiting } from "./app";
import { loadDescriptions, loadShop, setFirst, type Shop } from "./data";
import { Header } from "./pages";
import { initialScroll, start, takeScroll, usePath } from "./router";

const root = document.getElementById("app")!;

function App({ shop }: { shop: Shop }) {
  const path = usePath();
  const [, kind = "", raw = ""] = new URL(path, location.origin).pathname.split("/");
  useEffect(() => { const t = setTimeout(() => loadDescriptions().catch(() => {}), 1500); return () => clearTimeout(t); }, []);
  useLayoutEffect(() => { if (initialScroll()) scrollTo(0, initialScroll()); }, []);
  useLayoutEffect(() => {
    const y = takeScroll();
    if (y !== null) scrollTo(0, y);
    document.title = title(shop, kind, raw.toLowerCase());
    // Clavier et lecteur d'écran repartent du contenu de la nouvelle page.
    if (y !== null) { const m = document.querySelector("main"); if (m) { m.tabIndex = -1; m.focus({ preventScroll: true }); } }
  }, [path]);
  return <Page shop={shop} path={path} />;
}

// La page arrive déjà dessinée : le catalogue ne sert qu'à la rendre active.
async function open() {
  try {
    render(<App shop={await loadShop()} />, root);
    // Bouton touché avant que la page soit active : l'appui n'est pas perdu.
    const w = window as unknown as { early?: EventListener; tapped?: HTMLElement };
    if (w.early) removeEventListener("click", w.early, true);
    if (w.tapped?.isConnected) w.tapped.click();
    w.early = w.tapped = undefined;
  } catch {
    if (root.querySelector("main:not([aria-busy])")) { setTimeout(open, 3000); return; }
    render(<><Header /><main class="empty"><p>Le catalogue n'a pas pu se charger.</p><button type="button" class="button" onClick={open}>Réessayer</button></main></>, root);
  }
}

start();
const first = document.getElementById("description");
if (first) setFirst(JSON.parse(first.textContent!));
if (!root.firstChild) render(<Waiting />, root);
open();
