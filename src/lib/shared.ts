import type { OrderLine } from "./types";

export const SUPABASE_URL: string = import.meta.env?.VITE_SUPABASE_URL ?? "https://wdiaezsckvdjqactpryc.supabase.co";
// Clé publique : elle ne donne accès qu'à ce que les règles de la base autorisent.
export const SUPABASE_KEY: string = import.meta.env?.VITE_SUPABASE_KEY ?? "sb_publishable_dQ1D2tTu6vVxyzK81pnayQ_qrJHqT95";
export const WHATSAPP = "212661918640";
export const WHATSAPP_LABEL = "06 61 91 86 40";

// Même adresse que le site : pas de deuxième connexion à ouvrir. Les photos ajoutées dans l'admin passent par le Worker.
export const photo = (file: string, size: "s" | "l") => `/photos/${size}/${file}`;

export const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/gi, "oe").toLowerCase();
// Ordre alphabétique sans accents ni majuscules. localeCompare en français coûte 5 ms au premier appel.
export const byName = (a: string, b: string) => { const x = plain(a), y = plain(b); return x < y ? -1 : x > y ? 1 : 0; };
export const slugify = (s: string) => plain(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");

// 1250 -> « 1 250 DH », 12.5 -> « 12,50 DH ». Même texte dans le Worker et le navigateur.
export const dirhams = (n: number) => { const [a, b] = n.toFixed(2).split("."); return `${a.replace(/\B(?=(\d{3})+$)/g, "\u00a0")}${b === "00" ? "" : `,${b}`}\u00a0DH`; };
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export async function api<T>(body: Record<string, unknown>, token?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/api`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout?.(20_000),
    });
  } catch {
    throw new Error("Pas de connexion internet. Réessayez.");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error ?? "Un problème est survenu. Réessayez."), { status: res.status });
  return data as T;
}

export const whatsapp = (phone: string, message: string) => `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;

// Numéro marocain écrit de toutes les façons -> format international de WhatsApp.
export function international(phone: string): string {
  let d = phone.replace(/\D/g, "");
  if (phone.trim().startsWith("+")) return d.replace(/^2120/, "212");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("2120")) return "212" + d.slice(4);
  if (d.length === 10 && d.startsWith("0")) return "212" + d.slice(1);
  if (d.length === 9 && /^[5-8]/.test(d)) return "212" + d;
  return d;
}

// Numéro marocain complet, ou numéro étranger avec son indicatif. Même règle dans la fonction « api ».
export function validPhone(phone: string): boolean {
  const d = international(phone);
  return d.startsWith("212") ? /^212[5-8]\d{8}$/.test(d) : /^[1-9]\d{9,14}$/.test(d);
}

export function greeting(): string {
  const hour = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hourCycle: "h23", timeZone: "Africa/Casablanca" }).format(new Date()).replace(/\D/g, ""));
  return hour >= 18 || hour < 5 ? "Bonsoir" : "Bonjour";
}

export const lineText = (l: Pick<OrderLine, "name" | "brand" | "option" | "note" | "qty">) =>
  `- ${l.qty} x ${l.name}${l.brand && !plain(l.name).includes(plain(l.brand)) ? ` (${l.brand})` : ""}${l.option ? `, ${l.option}` : ""}${l.note ? `, ${l.note}` : ""}`;
