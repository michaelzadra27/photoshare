import exifr from "exifr";
import { MAX_ORIGINAL_BYTES } from "../shared/types";
import { cleanJpeg } from "./jpeg";

export type PreparedPhoto = { original: Blob; large: Blob; thumb: Blob; width: number; height: number; takenAt: number | null };

const LARGE_EDGE = 2560;
const THUMB_EDGE = 800;
/** iPhones can silently produce a blank picture above about 16.7 million pixels. */
const MAX_REDRAWN_PIXELS = 16_000_000;

async function decode(file: File): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    return image;
  } catch {
    URL.revokeObjectURL(image.src);
    throw new Error(
      /\.hei[cf]$/i.test(file.name)
        ? `This browser can't open ${file.name}. Share it from your iPhone or Safari, or save it as a JPEG first.`
        : `${file.name} couldn't be opened as a photo.`,
    );
  }
}

async function resize(image: HTMLImageElement, maxEdge: number, quality: number) {
  const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; // JPEG has no transparency
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
  const size = { width: canvas.width, height: canvas.height };
  canvas.width = canvas.height = 0; // frees memory promptly on iPhones
  if (!blob) throw new Error("This device ran out of memory. Try fewer photos at a time.");
  return { blob, ...size };
}

/** JPEGs keep their exact picture. Anything else, such as HEIC, becomes a high-quality JPEG so everyone can open it. */
async function fullQuality(file: File, image: HTMLImageElement, orientation: number, taken: Date | null): Promise<Blob> {
  const clean = await cleanJpeg(file, orientation, taken);
  if (clean && clean.size <= MAX_ORIGINAL_BYTES) return clean;
  const { naturalWidth: width, naturalHeight: height } = image;
  const edge = Math.max(width, height) * Math.min(1, Math.sqrt(MAX_REDRAWN_PIXELS / (width * height)));
  return (await resize(image, edge, 0.95)).blob;
}

/** No copy keeps the photo's location: redrawing drops it, and `cleanJpeg` removes it from originals. */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const exif = await exifr.parse(file, { pick: ["DateTimeOriginal", "Orientation"], translateValues: false }).catch(() => null);
  const date: unknown = exif?.DateTimeOriginal;
  const taken = date instanceof Date && Number.isFinite(date.getTime()) ? date : null;
  const orientation = exif?.Orientation >= 1 && exif?.Orientation <= 8 ? exif.Orientation : 1;
  const image = await decode(file);
  try {
    const large = await resize(image, LARGE_EDGE, 0.86);
    const thumb = await resize(image, THUMB_EDGE, 0.8);
    return {
      original: await fullQuality(file, image, orientation, taken),
      large: large.blob,
      thumb: thumb.blob,
      width: large.width,
      height: large.height,
      takenAt: taken?.getTime() ?? null,
    };
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

export async function resizePicture(file: File, maxEdge: number): Promise<Blob> {
  const image = await decode(file);
  try {
    return (await resize(image, maxEdge, 0.85)).blob;
  } finally {
    URL.revokeObjectURL(image.src);
  }
}
