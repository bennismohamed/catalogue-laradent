import { renderToString } from "preact-render-to-string";
import { Page } from "../src/site/app";
import { setFirst, type Shop } from "../src/site/data";
import { Header } from "../src/site/pages";

// La liste de commande n'existe que dans le téléphone du client : il la dessine lui-même.
export function draw(shop: Shop, path: string, description?: { id: number; text: string }): string {
  if (path.startsWith("/commande")) return renderToString(<><Header title="Ma commande" /><main aria-busy="true" /></>);
  setFirst(description ?? null);
  return renderToString(<Page shop={shop} path={path} />);
}
