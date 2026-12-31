import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "../lib/shared";
import type { Category, Option, OrderLine } from "../lib/types";

export const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: "laradent-admin", detectSessionInUrl: false } });

export type Order = {
  id: number; name: string; phone: string; clinic: string; city: string; note: string;
  lines: OrderLine[]; status: "new" | "done"; created_at: string; done_at: string | null;
};
export type Product = {
  id: number; slug: string; name: string; brand: string; description: string;
  options: Option[]; images: string[]; category_ids: number[]; active: boolean; price: number | null;
};
export type AdminCategory = Omit<Category, "parent"> & { parent_id: number | null };

export const ORDER_FIELDS = "id,name,phone,clinic,city,note,lines,status,created_at,done_at";

export async function token(): Promise<string> {
  const { data } = await db.auth.getSession();
  if (!data.session) throw new Error("Reconnectez-vous.");
  return data.session.access_token;
}

// Met à jour la copie du catalogue servie aux clients.
export async function publish(): Promise<boolean> {
  try {
    const res = await fetch("/api/refresh", { method: "POST", headers: { Authorization: `Bearer ${await token()}` } });
    return res.ok;
  } catch { return false; }
}

export function message(error: { code?: string; message?: string } | null): string {
  if (!error) return "";
  if (error.code === "42501" || error.code === "PGRST301" || error.code === "PGRST303") return "Accès refusé. Reconnectez-vous.";
  if (/fetch|network|load failed/i.test(error.message ?? "")) return "Pas de connexion internet. Réessayez.";
  return "Un problème est survenu. Réessayez.";
}
