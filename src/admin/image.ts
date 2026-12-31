import { db } from "./db";

async function decode<T>(file: File, use: (img: HTMLImageElement) => Promise<T>): Promise<T> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return await use(img);
  } finally { URL.revokeObjectURL(url); }
}
function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = "high";
  return [c, g];
}
const encode = (c: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("photo"))), type, quality));

const store = (path: string, blob: Blob) => db.storage.from("photos").upload(path, blob, { cacheControl: "31536000", contentType: blob.type });
const fileName = (blob: Blob) => `${crypto.randomUUID().replace(/-/g, "")}.${blob.type === "image/webp" ? "webp" : "jpg"}`;

// Photo du téléphone -> deux versions légères sur fond blanc.
export async function uploadPhoto(file: File): Promise<string> {
  const [s, l] = await decode(file, async (img) => {
    const draw = (max: number, type: string, quality: number) => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const [c, g] = canvas(img.naturalWidth * k, img.naturalHeight * k);
      g.drawImage(img, 0, 0, c.width, c.height);
      return encode(c, type, quality);
    };
    const s = await draw(400, "image/webp", 0.76);
    // Safari ancien ne sait pas écrire du WebP et rend du PNG : JPEG à la place.
    if (s.type !== "image/webp") return [await draw(400, "image/jpeg", 0.8), await draw(1100, "image/jpeg", 0.84)];
    return [s, await draw(1100, "image/webp", 0.82)];
  });
  const name = fileName(s);
  for (const r of await Promise.all([store(`s/${name}`, s), store(`l/${name}`, l)])) if (r.error) throw r.error;
  return name;
}

export const BANNER = [1280, 512] as const;
// Image choisie -> bannière 5:2. « whole » montre l'image entière, avec des bords de la couleur de son coin.
export const makeBanner = (file: File, choice: boolean | null) => decode(file, async (img) => {
  const [W, H] = BANNER, w = img.naturalWidth, h = img.naturalHeight;
  const [c, g] = canvas(W, H);
  // Sans choix : une affiche en largeur reste entière, une photo remplit le cadre.
  const whole = choice ?? w / h >= 1.6;
  const k = whole ? Math.min(W / w, H / h) : Math.max(W / w, H / h);
  if (whole) { g.drawImage(img, 0, 0, Math.min(8, w), Math.min(8, h), 0, 0, W, H); const [r, v, b] = g.getImageData(4, 4, 1, 1).data; g.fillStyle = `rgb(${r} ${v} ${b})`; g.fillRect(0, 0, W, H); }
  g.drawImage(img, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
  let blob = await encode(c, "image/webp", 0.84);
  const type = blob.type === "image/webp" ? "image/webp" : "image/jpeg";
  // Première image de l'accueil : elle doit rester légère.
  for (const q of type === "image/webp" ? [0.76, 0.66, 0.55, 0.45] : [0.82, 0.72, 0.6, 0.5]) if (blob.type !== type || blob.size > 60_000) blob = await encode(c, type, q);
  return { blob, whole, fits: Math.abs(w / h / (W / H) - 1) < 0.03, small: w < 800 };
});
export async function uploadBanner(blob: Blob): Promise<string> {
  const name = fileName(blob);
  const { error } = await store(`l/${name}`, blob);
  if (error) throw error;
  return name;
}
