import exifr from "exifr";
import { expect, test } from "vitest";
import { cleanJpeg } from "../src/jpeg";

const ascii = (s: string) => [...s].map((ch) => ch.charCodeAt(0));
const segment = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];

const JFIF = segment(0xe0, ascii("JFIF\0"));
const COLOR = segment(0xe2, ascii("ICC_PROFILE\0colors"));
const TABLE = segment(0xdb, [1, 0xff, 0xd9, 2]); // looks like an end marker, but isn't
const SCAN = [...segment(0xda, [1, 2]), 5, 0xff, 0x00, 6, 0xff, 0xd0, 7];
const END = [0xff, 0xd9];
const messy = [
  0xff, 0xd8, ...JFIF, ...segment(0xe1, ascii("Exif\0\0SECRET")), ...segment(0xe1, ascii("http://ns.adobe.com/xap SECRET")),
  ...segment(0xe2, ascii("MPF\0SECRET")), ...COLOR, ...segment(0xed, ascii("SECRET")), ...segment(0xfe, ascii("SECRET")),
  ...TABLE, ...SCAN, ...TABLE, ...SCAN, ...END, ...ascii("second image SECRET"),
];
const blob = (bytes: number[]) => new Blob([new Uint8Array(bytes)]);

test("originals lose their metadata but keep the picture, its colors, rotation and date", async () => {
  const taken = new Date(2024, 6, 4, 9, 5, 3);
  const clean = (await cleanJpeg(blob(messy), 6, taken))!;
  const bytes = [...new Uint8Array(await clean.arrayBuffer())];
  expect(String.fromCharCode(...bytes)).not.toContain("SECRET");
  const kept = [...JFIF, ...COLOR, ...TABLE, ...SCAN, ...TABLE, ...SCAN, ...END];
  expect(bytes.slice(-kept.length)).toEqual(kept);
  const exif = await exifr.parse(new Uint8Array(bytes), { translateValues: false });
  expect(exif).toEqual({ Orientation: 6, DateTimeOriginal: taken });

  const undated = (await cleanJpeg(blob(messy), 3, null))!;
  expect(await exifr.parse(new Uint8Array(await undated.arrayBuffer()), { translateValues: false })).toEqual({ Orientation: 3 });
});

test("files that aren't whole JPEGs are left for redrawing", async () => {
  expect(await cleanJpeg(blob(ascii("not a photo")), 1, null)).toBeNull();
  for (const cut of [2, 30, messy.length - 22]) expect(await cleanJpeg(blob(messy.slice(0, cut)), 1, null)).toBeNull();
});
