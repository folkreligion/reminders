"use client";
import type { Worker } from "tesseract.js";
import type { PhotoDTO } from "@/lib/types";

export const photoUrl = (id: string, thumb = false) => `/api/photos/${id}${thumb ? "?thumb=1" : ""}`;

async function decode(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // The decoded image stays usable after the URL is revoked.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/**
 * Shrink a photo before upload (phones take 4–12 MP; the server keeps 1600 px).
 * Also turns iPhone HEIC into JPEG, which Safari can decode. Falls back to the
 * original file if this browser can't decode it.
 */
export async function shrinkImage(file: Blob, max = 2000): Promise<Blob> {
  try {
    const img = await decode(file);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    return file;
  }
}

/** Dark-mode screenshots read much better as dark text on a light background. */
async function prepareForOcr(file: Blob): Promise<HTMLCanvasElement | Blob> {
  try {
    const img = await decode(file);
    const scale = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = px.data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 16) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (sum / (d.length / 16) < 110) {
      for (let i = 0; i < d.length; i += 4) {
        d[i] = 255 - d[i];
        d[i + 1] = 255 - d[i + 1];
        d[i + 2] = 255 - d[i + 2];
      }
      ctx.putImageData(px, 0, 0);
    }
    return canvas;
  } catch {
    return file;
  }
}

let worker: Promise<Worker> | null = null;
let onProgress: ((p: number) => void) | null = null;

/**
 * Read the text in a photo, on this device (nothing is sent anywhere). The
 * first time downloads the ~10 MB engine from this app; after that it's cached.
 */
export async function readText(file: Blob, progress?: (p: number) => void): Promise<string> {
  onProgress = progress ?? null;
  if (!worker) {
    worker = import("tesseract.js").then(({ createWorker }) =>
      createWorker("eng", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr",
        langPath: "/ocr",
        logger: (m: { status: string; progress: number }) => {
          if (m.status === "recognizing text") onProgress?.(m.progress);
        },
      }),
    );
    worker.catch(() => (worker = null));
  }
  const w = await worker;
  const { data } = await w.recognize(await prepareForOcr(file));
  return data.text.trim();
}

async function json<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export async function uploadPhoto(reminderId: string, file: Blob, text: string): Promise<PhotoDTO> {
  const form = new FormData();
  form.append("photo", file, "photo.jpg");
  form.append("text", text);
  return json(await fetch(`/api/reminders/${reminderId}/photos`, { method: "POST", body: form }));
}

export async function savePhotoText(id: string, text: string): Promise<PhotoDTO> {
  return json(await fetch(`/api/photos/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) }));
}

export async function deletePhoto(id: string) {
  await json(await fetch(`/api/photos/${id}`, { method: "DELETE" }));
}

/** Read a stored photo's text (for photos sent without it). */
export async function readStoredPhoto(id: string, progress?: (p: number) => void) {
  const blob = await (await fetch(photoUrl(id))).blob();
  return readText(blob, progress);
}

/** Matches found when a photo was added, so its details can offer the alternatives. */
export const recentMatches = new Map<string, import("@/lib/lookup").Suggestion[]>();
