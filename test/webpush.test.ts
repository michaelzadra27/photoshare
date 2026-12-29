import { expect, test } from "vitest";
import { createVapidKeys, encrypt, fromBase64Url, importVapidKey, toBase64Url, vapidHeader } from "../worker/webpush";

test("encryption matches the example in RFC 8291", async () => {
  const publicKey = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
  const point = fromBase64Url(publicKey);
  const jwk = { kty: "EC", crv: "P-256", x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33)) };
  const ec = { name: "ECDH", namedCurve: "P-256" };
  const keys = {
    publicKey: await crypto.subtle.importKey("jwk", jwk, ec, true, []),
    privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, ec, true, ["deriveBits"]),
  } as CryptoKeyPair;
  const sealed = await encrypt(
    "When I grow up, I want to be a watermelon",
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    "BTBZMqHH6r4Tts7J_aSIgg",
    { keys, salt: fromBase64Url("DGv6ra1nlYgDCS1FRnbzlw") },
  );
  expect(toBase64Url(sealed)).toBe(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
});

test("the sender's signature checks out", async () => {
  const made = await createVapidKeys();
  const header = await vapidHeader({ publicKey: made.publicKey, privateKey: await importVapidKey(made.privateJwk) }, "https://push.test", "https://family.test");
  const [, head, claims, signature, key] = header.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/)!;
  expect(key).toBe(made.publicKey);
  const { exp, ...rest } = JSON.parse(atob(claims));
  expect(rest).toEqual({ aud: "https://push.test", sub: "https://family.test" });
  expect(exp * 1000 - Date.now()).toBeLessThan(86_400_000);
  const publicKey = await crypto.subtle.importKey("raw", fromBase64Url(key), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const signed = new TextEncoder().encode(`${head}.${claims}`);
  expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, fromBase64Url(signature), signed)).toBe(true);
});
