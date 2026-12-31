import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Session } from "@supabase/supabase-js";
import "@fontsource-variable/figtree";
import "./admin.css";
import { api } from "../lib/shared";
import { Banners } from "./banners";
import { Brands } from "./brands";
import { Categories } from "./categories";
import { db, message } from "./db";
import { OrderDetail, Orders } from "./orders";
import { forgetProducts, ProductForm, Products } from "./products";
import { Shelf } from "./shelf";
import { Tree } from "./tree";
import { badge, disablePush, enablePush, installed, isIos, pushState, register, testPush, type PushState } from "./push";
import { Bar, Failed, Icon, Loading, open, useRoute, useWide } from "./ui";

type InstallPrompt = Event & { prompt: () => Promise<unknown> };
let installPrompt: InstallPrompt | null = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e as InstallPrompt; dispatchEvent(new Event("install-ready")); });

const Shell = ({ title, children }: { title: string; children: preact.ComponentChildren }) => (
  <main class="login"><img src="/img/logo.png" width="190" height="44" alt="Laradent" /><h1>{title}</h1>{children}</main>
);

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    const { error } = await db.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setError(error.code === "invalid_credentials" ? "E-mail ou mot de passe incorrect." : error.status === 429 ? "Trop d'essais. Attendez quelques minutes." : message(error));
  };
  return (
    <Shell title="Espace Laradent"><form class="form" onSubmit={submit}>
      <label class="field"><span>E-mail</span><input type="email" autocomplete="username" autocapitalize="none" required value={email} onInput={(e) => setEmail(e.currentTarget.value)} /></label>
      <label class="field"><span>Mot de passe</span><input type="password" autocomplete="current-password" required value={password} onInput={(e) => setPassword(e.currentTarget.value)} /></label>
      {error && <p class="error" role="alert">{error}</p>}
      <button class="button full" disabled={busy}>{busy ? "Connexion…" : "Se connecter"}</button>
    </form></Shell>
  );
}

// Lien à usage unique : la personne choisit son e-mail et son mot de passe.
function Access({ token }: { token: string }) {
  const [state, setState] = useState<"check" | "ready" | "bad">("check");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api({ action: "access", token, check: true }).then(() => setState("ready"), (e) => { setError(e.message); setState("bad"); }); }, []);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    if (password.length < 10) return setError("Le mot de passe doit avoir au moins 10 caractères.");
    setBusy(true); setError("");
    try {
      await api({ action: "access", token, email, password });
      const { error } = await db.auth.signInWithPassword({ email: email.trim(), password });
      open("commandes", true);
      if (error) location.reload();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  if (state === "check") return <Loading />;
  if (state === "bad") return <Shell title="Lien non valable"><p class="error">{error}</p><button type="button" class="button full" onClick={() => open("commandes", true)}>Se connecter</button></Shell>;
  return (
    <Shell title="Créer votre accès"><form class="form" onSubmit={submit}>
      <p>Choisissez l'e-mail et le mot de passe qui ouvriront l'admin.</p>
      <label class="field"><span>E-mail</span><input type="email" autocomplete="username" autocapitalize="none" required value={email} onInput={(e) => setEmail(e.currentTarget.value)} /></label>
      <label class="field"><span>Mot de passe <small>(10 caractères minimum)</small></span><input type="password" autocomplete="new-password" minLength={10} maxLength={72} required value={password} onInput={(e) => setPassword(e.currentTarget.value)} /></label>
      {error && <p class="error" role="alert">{error}</p>}
      <button class="button full" disabled={busy}>{busy ? "Création…" : "Créer mon accès"}</button>
    </form></Shell>
  );
}

const MENU = [
  ["categories", "Catégories", "Ajouter, renommer, ranger les produits", "folders"],
  ["marques", "Marques", "Ajouter, renommer", "tag"],
  ["bannieres", "Bannières", "Images en haut de l'accueil", "gallery"],
] as const;

function Settings() {
  const wide = useWide();
  const [state, setState] = useState<PushState>("loading");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [canInstall, setCanInstall] = useState(!!installPrompt);
  useEffect(() => {
    pushState().then(setState, () => setState("unsupported"));
    const ready = () => setCanInstall(true);
    addEventListener("install-ready", ready);
    return () => removeEventListener("install-ready", ready);
  }, []);
  const enable = async () => {
    setBusy(true); setInfo("");
    try {
      const s = await enablePush();
      setState(s);
      if (s !== "on") setInfo("Autorisez les notifications pour les recevoir.");
      else setInfo((await testPush().catch(() => 0)) ? "Notifications activées. Un essai vient d'être envoyé." : "Notifications activées.");
    } catch { setInfo("Un problème est survenu. Réessayez."); }
    setBusy(false);
  };
  const leave = async () => {
    if (!confirm(state === "on" ? "Se déconnecter ? Cet appareil ne recevra plus de notifications." : "Se déconnecter ?")) return;
    await disablePush().catch(() => {});
    badge(0);
    await db.auth.signOut({ scope: "local" });
  };
  return (
    <>
      <Bar title="Réglages" />
      <main class="settings">
        {/* Une fois actives sur ce téléphone, les notifications n'ont plus rien à montrer. */}
        {state !== "on" && state !== "loading" && <section class="notice"><h2>Notifications</h2>
          <p>Recevez une notification à chaque commande.</p>
          {state === "install" ? (
            <div><strong>Sur iPhone, ajoutez d'abord l'app à l'écran d'accueil :</strong>
              <ol><li>ouvrez cette page dans Safari ;</li><li>touchez Partager, puis « Sur l'écran d'accueil » ;</li><li>ouvrez l'app Laradent, connectez-vous et revenez ici.</li></ol></div>
          ) : state === "unsupported" ? <p>Ce navigateur ne reçoit pas de notifications. Sur Android, utilisez Chrome.</p>
            : state === "denied" ? <p>Elles sont bloquées. Autorisez-les pour Laradent dans les réglages de l'appareil, puis rouvrez l'app.</p>
            : <button type="button" class="button full" disabled={busy} onClick={enable}>{busy ? "Activation…" : "Activer les notifications"}</button>}
        </section>}
        {info && <p class={state === "on" ? "ok" : ""} role="status">{info}</p>}
        {!wide && <ul class="menu">{MENU.map(([to, name, text, icon]) => (
          <li key={to}><button type="button" onClick={() => open(to)}><i><Icon name={icon} /></i><span><strong>{name}</strong><small>{text}</small></span><Icon name="next" /></button></li>
        ))}</ul>}
        {wide && state === "on" && <p class="ok"><Icon name="check" />Les notifications sont actives sur cet appareil.</p>}
        <ul class="menu">
          <li><a href="/" target="_blank" rel="noopener"><i><Icon name="globe" /></i><span><strong>Voir le site</strong></span><Icon name="next" /></a></li>
          {!installed() && !isIos() && canInstall && <li><button type="button" onClick={async () => { await installPrompt?.prompt(); installPrompt = null; setCanInstall(false); }}><i><Icon name="install" /></i><span><strong>Installer l'app sur cet appareil</strong></span></button></li>}
          <li><button type="button" onClick={leave}><i><Icon name="leave" /></i><span><strong>Se déconnecter</strong></span></button></li>
        </ul>
      </main>
    </>
  );
}

function App() {
  const route = useRoute();
  const wide = useWide();
  const [session, setSession] = useState<Session | null | undefined>();
  const [allowed, setAllowed] = useState<boolean | string | undefined>();
  const [count, setCount] = useState(0);
  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = db.auth.onAuthStateChange((_, s) => setSession(s));
    register().catch(() => {});
    const opened = (e: MessageEvent) => { if (typeof e.data?.open === "string" && e.data.open.startsWith("#/")) open(e.data.open.slice(2)); };
    navigator.serviceWorker?.addEventListener("message", opened);
    return () => { data.subscription.unsubscribe(); navigator.serviceWorker?.removeEventListener("message", opened); };
  }, []);
  const user = session?.user.id;
  const check = () => { setAllowed(undefined); db.rpc("est_admin").then(({ data, error }) => setAllowed(error ? message(error) : data === true)); };
  useEffect(() => { forgetProducts(); if (user) check(); }, [user]);

  const [section, arg = "", sub] = route.split("/");
  if (section === "acces") return <Access key={arg} token={arg} />;
  if (session === undefined) return <Loading />;
  if (!session) return <Login />;
  if (allowed === undefined) return <Loading />;
  if (typeof allowed === "string") return <Failed text={allowed} retry={check} />;
  if (!allowed) return <Shell title="Accès refusé"><p>Ce compte ne gère pas Laradent.</p><button type="button" class="button full" onClick={() => db.auth.signOut({ scope: "local" })}>Se déconnecter</button></Shell>;

  const id = Number(arg);
  const page = section === "produits" ? (arg === "nouveau" ? <ProductForm key="new" id={null} /> : id ? <ProductForm key={id} id={id} /> : <Products />)
    : section === "bannieres" ? <Banners />
    : section === "categories" && sub ? <Shelf key={route} id={id || 0} adding={sub === "ajouter" && id > 0} />
    : section === "categories" ? <Categories key={id || "all"} id={id || null} />
    : section === "marques" ? <Brands name={decodeURIComponent(arg)} />
    : section === "reglages" ? <Settings />
    : id && !wide ? <OrderDetail id={id} onCount={setCount} /> : <Orders id={id || 0} onCount={setCount} />;
  const tab = section === "produits" ? "produits" : ["reglages", "categories", "marques", "bannieres"].includes(section) ? "reglages" : "commandes";
  const TABS = [["commandes", "Commandes", "orders"], ["produits", "Produits", "products"], ["reglages", "Réglages", "settings"]] as const;
  const badgeOf = (k: string) => k === "commandes" && count > 0 && <b>{count > 99 ? "99+" : count}</b>;
  const SIDE = [TABS[0], TABS[1], ...MENU.map(([k, name, , icon]) => [k, name, icon] as const), TABS[2]];
  const here = SIDE.some(([k]) => k === section) ? section : "commandes";
  // Même structure dans les deux cas : changer la taille de la fenêtre ne perd pas une saisie.
  return <>
    {wide && <nav class="side" aria-label="Menu">
      <img src="/img/logo.png" width="150" height="35" alt="Laradent" />
      {SIDE.map(([k, name, icon]) => <button type="button" key={k} aria-current={here === k ? "page" : undefined} onClick={() => open(k)}><Icon name={icon} />{name}{badgeOf(k)}</button>)}
      <a href="/" target="_blank" rel="noopener"><Icon name="globe" />Voir le site</a>
    </nav>}
    <div class="stage">{wide && section === "categories" && <Tree id={id || 0} home={!sub && !id} />}<div class="page">{page}</div></div>
    {!wide && <nav class="bottom">{TABS.map(([k, name, icon]) => (
      <button type="button" key={k} aria-current={tab === k ? "page" : undefined} onClick={() => open(k)}><span><Icon name={icon} />{badgeOf(k)}</span>{name}</button>
    ))}</nav>}
  </>;
}

render(<App />, document.getElementById("app")!);
