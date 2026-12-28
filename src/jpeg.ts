/** A small Exif block holding only which way up the photo goes and when it was taken. */
function exifBlock(orientation: number, taken: Date | null): Uint8Array<ArrayBuffer> {
  const TIFF = 10; // offsets inside Exif count from here
  const bytes = new Uint8Array(taken ? 86 : 36);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0xffe1);
  view.setUint16(2, bytes.length - 2);
  bytes.set(new TextEncoder().encode("Exif\0\0MM"), 4);
  view.setUint16(TIFF + 2, 42);
  view.setUint32(TIFF + 4, 8);
  view.setUint16(TIFF + 8, taken ? 2 : 1);
  const entry = (at: number, tag: number, type: number, count: number) => {
    view.setUint16(TIFF + at, tag);
    view.setUint16(TIFF + at + 2, type);
    view.setUint32(TIFF + at + 4, count);
  };
  entry(10, 0x0112, 3, 1); // Orientation
  view.setUint16(TIFF + 18, orientation);
  if (taken) {
    entry(22, 0x8769, 4, 1); // where the second list starts
    view.setUint32(TIFF + 30, 38);
    view.setUint16(TIFF + 38, 1);
    entry(40, 0x9003, 2, 20); // DateTimeOriginal
    view.setUint32(TIFF + 48, 56);
    const two = (n: number) => String(n).padStart(2, "0");
    const date = [String(taken.getFullYear()).padStart(4, "0"), two(taken.getMonth() + 1), two(taken.getDate())].join(":");
    const time = [taken.getHours(), taken.getMinutes(), taken.getSeconds()].map(two).join(":");
    bytes.set(new TextEncoder().encode(`${date} ${time}`), TIFF + 56);
  }
  return bytes;
}

/**
 * Copies a JPEG without its metadata (location, camera, captions) and without touching the picture itself.
 * Returns null if the file isn't a JPEG or is damaged.
 */
export async function cleanJpeg(file: Blob, orientation: number, taken: Date | null): Promise<Blob | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  // Slices of the file rather than copies, so many photos can wait to upload without filling a phone's memory.
  const parts: BlobPart[] = [bytes.slice(0, 2), exifBlock(orientation, taken)];
  let at = 2;
  while (at + 4 <= bytes.length || (bytes[at] === 0xff && bytes[at + 1] === 0xd9)) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at++; // padding
      continue;
    }
    if (marker === 0xd9) {
      // Phones can append more images here, with their own metadata. Leave them out.
      parts.push(file.slice(at, at + 2));
      return new Blob(parts, { type: "image/jpeg" });
    }
    let end = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
    if (end < at + 4 || end > bytes.length) return null;
    if (marker === 0xda) {
      // Picture data runs until the next real marker: not an escaped FF, a restart or padding.
      for (;;) {
        end = bytes.indexOf(0xff, end);
        if (end < 0 || end + 1 >= bytes.length) return null;
        const next = bytes[end + 1];
        if (next === 0xff) end++;
        else if (next === 0 || (next >= 0xd0 && next <= 0xd7)) end += 2;
        else break;
      }
    }
    const isMetadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    const isColor =
      marker === 0xe0 || // JFIF
      marker === 0xee || // Adobe
      (marker === 0xe2 && new TextDecoder().decode(bytes.subarray(at + 4, at + 15)) === "ICC_PROFILE");
    if (!isMetadata || isColor) parts.push(file.slice(at, end));
    at = end;
  }
  return null;
}
