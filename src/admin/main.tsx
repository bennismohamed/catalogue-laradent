import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Session } from "@supabase/supabase-js";
import "@fontsource-variable/figtree";
import "./admin.css";
import { api } from "../lib/shared";
import { Banners } from "./banners";
import { Brands } from "./brands";
import { db, message } from "./db";
import { OrderDetail, Orders } from "./orders";
import { forgetProducts, ProductForm, Products } from "./products";
import { badge, disablePush, enablePush, installed, isIos, pushState, register, testPush, type PushState } from "./push";
import { Bar, Failed, Icon, Loading, open, useRoute } from "./ui";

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

function Settings({ email }: { email: string }) {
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
  const run = (job: () => Promise<string>) => async () => {
    setBusy(true); setInfo("");
    try { setInfo(await job()); } catch { setInfo("Un problème est survenu. Réessayez."); }
    setBusy(false);
  };
  const test = async () => ((await testPush()) ? "Notification d'essai envoyée." : "Aucune notification n'est partie. Désactivez puis réactivez.");
  return (
    <>
      <Bar title="Réglages" />
      <main class="settings">
        <section><h2>Notifications</h2>
          <p class="hint">Une notification à chaque commande envoyée depuis le site. À activer sur chaque téléphone.</p>
          {state === "install" ? (
            <div class="notice"><strong>Sur iPhone, ajoutez d'abord l'app à l'écran d'accueil :</strong>
              <ol><li>ouvrez cette page dans Safari ;</li><li>touchez Partager, puis « Sur l'écran d'accueil » ;</li><li>ouvrez l'app Laradent, connectez-vous et revenez ici.</li></ol></div>
          ) : state === "unsupported" ? <p class="notice">Ce navigateur ne reçoit pas de notifications. Sur Android, utilisez Chrome.</p>
            : state === "denied" ? <p class="notice">Les notifications sont bloquées. Autorisez-les pour Laradent dans les réglages du téléphone, puis rouvrez l'app.</p>
            : state === "on" ? <><p class="ok"><Icon name="check" />Activées sur cet appareil</p>
                <button type="button" class="button ghost full" disabled={busy} onClick={run(test)}>Envoyer un essai</button>
                <button type="button" class="link" disabled={busy} onClick={run(async () => { await disablePush(); setState("off"); return "Désactivées sur cet appareil."; })}>Désactiver ici</button></>
            : state === "off" ? <button type="button" class="button full" disabled={busy} onClick={run(async () => { const s = await enablePush(); setState(s); return s === "on" ? test() : "Autorisez les notifications pour les recevoir."; })}>{busy ? "Activation…" : "Activer les notifications"}</button>
            : <Loading />}
          {info && <p role="status">{info}</p>}
        </section>
        {!installed() && !isIos() && canInstall && <section><h2>App</h2><button type="button" class="button ghost full" onClick={async () => { await installPrompt?.prompt(); installPrompt = null; setCanInstall(false); }}>Installer l'app sur cet appareil</button></section>}
        <section><h2>Catalogue</h2><button type="button" class="button ghost full" onClick={() => open("bannieres")}>Gérer les bannières</button><button type="button" class="button ghost full" onClick={() => open("marques")}>Gérer les marques</button></section>
        <section><h2>Compte</h2><p>{email}</p>
          <a class="link" href="/" target="_blank" rel="noopener">Voir le site</a>
          <button type="button" class="button ghost full" onClick={async () => { await disablePush().catch(() => {}); badge(0); await db.auth.signOut({ scope: "local" }); }}>Se déconnecter</button>
          <p class="hint">La déconnexion arrête les notifications sur cet appareil.</p>
        </section>
      </main>
    </>
  );
}

function App() {
  const route = useRoute();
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

  const [section, arg = ""] = route.split("/");
  if (section === "acces") return <Access key={arg} token={arg} />;
  if (session === undefined) return <Loading />;
  if (!session) return <Login />;
  if (allowed === undefined) return <Loading />;
  if (typeof allowed === "string") return <Failed text={allowed} retry={check} />;
  if (!allowed) return <Shell title="Accès refusé"><p>Ce compte ne gère pas Laradent.</p><button type="button" class="button full" onClick={() => db.auth.signOut({ scope: "local" })}>Se déconnecter</button></Shell>;

  const id = Number(arg);
  const page = section === "produits" ? (arg === "nouveau" ? <ProductForm key="new" id={null} /> : id ? <ProductForm key={id} id={id} /> : <Products />)
    : section === "bannieres" ? <Banners />
    : section === "marques" ? <Brands />
    : section === "reglages" ? <Settings email={session.user.email ?? ""} />
    : id ? <OrderDetail id={id} onCount={setCount} /> : <Orders onCount={setCount} />;
  const tab = section === "marques" || section === "bannieres" ? "produits" : section === "produits" || section === "reglages" ? section : "commandes";
  const TABS = [["commandes", "Commandes", "orders"], ["produits", "Produits", "products"], ["reglages", "Réglages", "settings"]] as const;
  return <>{page}<nav class="bottom">{TABS.map(([k, name, icon]) => (
    <button type="button" key={k} aria-current={tab === k ? "page" : undefined} onClick={() => open(k)}><span><Icon name={icon} />{k === "commandes" && count > 0 && <b>{count > 99 ? "99+" : count}</b>}</span>{name}</button>
  ))}</nav></>;
}

render(<App />, document.getElementById("app")!);
