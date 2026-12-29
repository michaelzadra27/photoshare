// The Web Push standards: RFC 8291 (encryption) and RFC 8292 (identifying the sender).

const utf8 = (value: string) => new TextEncoder().encode(value);

export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const binary = String.fromCharCode(...new Uint8Array(bytes));
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function fromBase64Url(value: string): Uint8Array {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (ch) => ch.charCodeAt(0));
}

function join(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    result.set(part, at);
    at += part.length;
  }
  return result;
}

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

const EC = { name: "ECDH", namedCurve: "P-256" };

/** Encrypts a message so only the subscribed browser can read it. `fixed` is for checking against the RFC's example. */
export async function encrypt(message: string, p256dh: string, auth: string, fixed?: { keys: CryptoKeyPair; salt: Uint8Array }) {
  const theirPublic = fromBase64Url(p256dh);
  const keys = fixed?.keys ?? ((await crypto.subtle.generateKey(EC, true, ["deriveBits"])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ourPublic = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey("raw", theirPublic, EC, false, []);
  // Cloudflare's types call this field `$public`, but the real name is `public`.
  const agreement = { name: "ECDH", public: theirKey } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agreement, keys.privateKey, 256));
  const secret = await hkdf(fromBase64Url(auth), shared, join(utf8("WebPush: info\0"), theirPublic, ourPublic), 32);
  const contentKey = await hkdf(salt, secret, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, secret, utf8("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, join(utf8(message), new Uint8Array([2])));
  const header = new Uint8Array([0, 0, 16, 0, ourPublic.length]); // record size 4096, then the key's length
  return join(salt, header, ourPublic, new Uint8Array(sealed));
}

export type VapidKeys = { publicKey: string; privateKey: CryptoKey };

export async function createVapidKeys() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    publicKey: toBase64Url((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
    privateJwk: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)),
  };
}

export const importVapidKey = (jwk: string) =>
  crypto.subtle.importKey("jwk", JSON.parse(jwk) as JsonWebKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);

/** The Authorization header for one push service. `contact` is where the service can find who runs this app. */
export async function vapidHeader(keys: VapidKeys, audience: string, contact: string) {
  const part = (value: object) => toBase64Url(utf8(JSON.stringify(value)));
  const expires = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: audience, exp: expires, sub: contact })}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, utf8(unsigned));
  return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${keys.publicKey}`;
}
