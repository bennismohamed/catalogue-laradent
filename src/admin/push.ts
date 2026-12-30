import { api } from "../lib/shared";
import { db, token } from "./db";

export type PushState = "loading" | "install" | "unsupported" | "denied" | "off" | "on";
const SCOPE = "/admin/";

export const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export const register = () => "serviceWorker" in navigator ? navigator.serviceWorker.register("/admin/sw.js", { scope: SCOPE, updateViaCache: "none" }) : Promise.reject(new Error("sw"));

function device(): string {
  const ua = navigator.userAgent;
  return /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Navigateur";
}
function bytes(base64: string) {
  const raw = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
async function save(s: PushSubscription) {
  const { endpoint, keys } = s.toJSON();
  const { error } = await db.from("push_subscriptions").upsert({ endpoint, p256dh: keys!.p256dh, auth: keys!.auth, device: device() });
  if (error) throw error;
}

export async function pushState(): Promise<PushState> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return isIos() && !installed() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const sub = await (await navigator.serviceWorker.getRegistration(SCOPE))?.pushManager.getSubscription();
  if (!sub || Notification.permission !== "granted") return "off";
  // L'abonnement existe sur le téléphone : on s'assure qu'il est aussi en base.
  await save(sub).catch(() => {});
  return "on";
}

export async function enablePush(): Promise<PushState> {
  // Demandé au toucher du bouton : l'iPhone refuse sinon.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const registration = await register();
  await navigator.serviceWorker.ready;
  const { key } = await api<{ key: string }>({ action: "push-key" }, await token());
  const sub = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
  await save(sub);
  return "on";
}

export async function disablePush() {
  const sub = await (await navigator.serviceWorker?.getRegistration(SCOPE))?.pushManager.getSubscription();
  if (!sub) return;
  await db.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe().catch(() => {});
}

export const testPush = async () => (await api<{ sent: number }>({ action: "push-test" }, await token())).sent;

export function badge(count: number) {
  const n = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  (count ? n.setAppBadge?.(count) : n.clearAppBadge?.())?.catch(() => {});
}
