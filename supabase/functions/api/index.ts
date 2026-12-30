// Fonction publique du catalogue Laradent :
//   order     enregistre une commande et prévient les téléphones de l'équipe
//   access    lien à usage unique : crée l'accès admin ou change le mot de passe
//   push-key  clé publique des notifications (admin connecté)
//   push-test notification d'essai sur les appareils de la personne connectée
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const URL_ = Deno.env.get("SUPABASE_URL")!;
function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
}
const db = createClient(URL_, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (status: number, error: string) => reply(status, { error });

const text = (value: unknown, max: number) =>
  (typeof value === "string" ? value : "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max);

async function sha256(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Notifications -----------------------------------------------------------

type Keys = { publicKey: string; privateKey: string };
async function vapid(): Promise<Keys> {
  const read = async () => (await db.from("app_secrets").select("value").eq("key", "vapid").maybeSingle()).data?.value;
  const existing = await read();
  if (existing) return existing;
  await db.from("app_secrets").upsert({ key: "vapid", value: webpush.generateVAPIDKeys() }, { onConflict: "key", ignoreDuplicates: true });
  return await read();
}

type Device = { endpoint: string; p256dh: string; auth: string };
async function push(devices: Device[], message: { title: string; body: string; url: string; tag?: string }) {
  if (!devices.length) return 0;
  const keys = await vapid();
  const { count } = await db.from("orders").select("id", { count: "exact", head: true }).eq("status", "new");
  const payload = JSON.stringify({ ...message, badge: count ?? 0 });
  let sent = 0;
  await Promise.all(devices.map(async (d) => {
    try {
      await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, {
        TTL: 86400,
        urgency: "high",
        timeout: 10000,
        vapidDetails: { subject: "https://laradent-store.ma", ...keys },
      });
      sent++;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      // Appareil qui a retiré l'app ou l'autorisation.
      if (status === 404 || status === 410) await db.from("push_subscriptions").delete().eq("endpoint", d.endpoint);
      else console.error("push", status ?? String(error));
    }
  }));
  return sent;
}

// Commande ----------------------------------------------------------------

type Option = { name: string; values: string[] };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function order(req: Request, body: Record<string, unknown>) {
  if (body.website) return reply(200, { number: 0 }); // champ caché rempli : robot
  const ref = String(body.ref ?? "");
  if (!UUID.test(ref)) return fail(400, "Commande invalide.");

  const already = await db.from("orders").select("id").eq("client_ref", ref).maybeSingle();
  if (already.data) return reply(200, { number: already.data.id });

  const name = text(body.name, 80);
  const phone = text(body.phone, 30);
  const digits = phone.replace(/\D/g, "");
  if (name.length < 2) return fail(400, "Indiquez votre nom.");
  if (digits.length < 9 || digits.length > 15) return fail(400, "Vérifiez votre numéro de téléphone.");

  const asked = Array.isArray(body.lines) ? body.lines.slice(0, 200) : [];
  const ids = [...new Set(asked.map((l) => Number(l?.id)).filter(Number.isInteger))];
  if (!ids.length) return fail(400, "Votre commande est vide.");
  const { data: products, error } = await db.from("products").select("id,name,brand,options,images").in("id", ids).eq("active", true);
  if (error) throw error;
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines = [];
  for (const l of asked) {
    const p = byId.get(Number(l?.id));
    const qty = Math.floor(Number(l?.qty));
    if (!p || !(qty >= 1 && qty <= 9999)) continue;
    // Seuls les choix qui existent sur le produit sont gardés.
    const option = (p.options as Option[])
      .map((o) => {
        const picked = l?.options?.[o.name];
        return o.values.includes(picked) ? `${o.name} : ${picked}` : "";
      })
      .filter(Boolean).join(" · ");
    lines.push({ id: p.id, name: p.name, brand: p.brand, option, note: text(l?.note, 120), qty, image: p.images[0] ?? null });
  }
  if (!lines.length) return fail(400, "Ces produits ne sont plus au catalogue. Rechargez la page.");

  // Limite d'envoi : par connexion, et pour tout le site.
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
  const ip_hash = ip ? await sha256(`${ip}|${URL_}`) : null;
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const recent = db.from("orders").select("id", { count: "exact", head: true }).gte("created_at", hourAgo);
  const [mine, all] = await Promise.all([
    ip_hash ? db.from("orders").select("id", { count: "exact", head: true }).gte("created_at", hourAgo).eq("ip_hash", ip_hash) : { count: 0 },
    recent,
  ]);
  if ((mine.count ?? 0) >= 10 || (all.count ?? 0) >= 100) {
    return fail(429, "Trop de commandes envoyées. Utilisez WhatsApp ou réessayez dans une heure.");
  }

  const saved = await db.from("orders").insert({
    client_ref: ref, name, phone, clinic: text(body.clinic, 120), city: text(body.city, 80),
    note: text(body.note, 1000), lines, ip_hash,
  }).select("id").single();
  if (saved.error) {
    if (saved.error.code === "23505") {
      const twin = await db.from("orders").select("id").eq("client_ref", ref).single();
      return reply(200, { number: twin.data?.id });
    }
    throw saved.error;
  }
  const number = saved.data.id;

  const total = lines.reduce((n, l) => n + l.qty, 0);
  const notify = db.from("push_subscriptions").select("endpoint,p256dh,auth").then(({ data }) =>
    push(data ?? [], {
      title: `Nouvelle commande n° ${number}`,
      body: `${name}${text(body.city, 80) ? `, ${text(body.city, 80)}` : ""} · ${total} article${total > 1 ? "s" : ""}`,
      url: `/admin/#/commandes/${number}`,
      tag: `commande-${number}`,
    })
  ).then(() => {}, (e) => console.error("push", String(e)));
  // Le client n'attend pas l'envoi des notifications.
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil(notify) ?? await notify;
  return reply(200, { number });
}

// Accès admin -------------------------------------------------------------

async function access(body: Record<string, unknown>) {
  const token = String(body.token ?? "");
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return fail(400, "Ce lien n'est pas valide.");
  const token_hash = await sha256(token);
  const now = new Date().toISOString();
  const link = await db.from("access_links").select("token_hash").eq("token_hash", token_hash).is("used_at", null).gt("expires_at", now).maybeSingle();
  if (!link.data) return fail(400, "Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.");
  if (body.check) return reply(200, { ok: true });

  const email = text(body.email, 200).toLowerCase();
  const password = String(body.password ?? "");
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail(400, "Vérifiez votre adresse e-mail.");
  if (password.length < 10 || password.length > 72) return fail(400, "Le mot de passe doit avoir au moins 10 caractères.");

  // Le lien est consommé d'abord : deux envois en même temps ne passent pas.
  const used = await db.from("access_links").update({ used_at: now }).eq("token_hash", token_hash).is("used_at", null).select("token_hash");
  if (!used.data?.length) return fail(400, "Ce lien a déjà servi.");

  try {
    let userId: string | undefined;
    const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.data.user) userId = created.data.user.id;
    else if (created.error?.code === "email_exists") {
      for (let page = 1; !userId && page < 20; page++) {
        const { data } = await db.auth.admin.listUsers({ page, perPage: 200 });
        userId = data.users.find((u) => u.email?.toLowerCase() === email)?.id;
        if (data.users.length < 200) break;
      }
      if (userId) {
        const updated = await db.auth.admin.updateUserById(userId, { password, email_confirm: true });
        if (updated.error) throw updated.error;
      }
    } else throw created.error;
    if (!userId) throw new Error("user not found");
    const added = await db.from("admins").upsert({ user_id: userId });
    if (added.error) throw added.error;
    return reply(200, { ok: true });
  } catch (error) {
    await db.from("access_links").update({ used_at: null }).eq("token_hash", token_hash);
    const code = (error as { code?: string })?.code;
    console.error("access", code ?? String(error));
    return fail(400, code === "weak_password" ? "Ce mot de passe est trop simple. Choisissez-en un autre." : "L'accès n'a pas pu être créé. Réessayez.");
  }
}

async function adminId(req: Request): Promise<string | null> {
  const token = req.headers.get("authorization")?.replace(/^Bearer /i, "");
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  if (!data.user) return null;
  const admin = await db.from("admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
  return admin.data ? data.user.id : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return fail(405, "Méthode non autorisée.");
  try {
    const raw = await req.text();
    if (raw.length > 60_000) return fail(413, "Commande trop longue.");
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return fail(400, "Demande invalide."); }
    if (!body || typeof body !== "object") return fail(400, "Demande invalide.");
    if (body.action === "order") return await order(req, body);
    if (body.action === "access") return await access(body);
    const user = await adminId(req);
    if (!user) return fail(401, "Reconnectez-vous.");
    if (body.action === "push-key") return reply(200, { key: (await vapid()).publicKey });
    if (body.action === "push-test") {
      const { data } = await db.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", user);
      return reply(200, { sent: await push(data ?? [], { title: "Laradent", body: "Les notifications fonctionnent sur cet appareil.", url: "/admin/" }) });
    }
    return fail(400, "Demande inconnue.");
  } catch (error) {
    console.error(error);
    return fail(500, "Un problème est survenu. Réessayez dans un instant.");
  }
});
