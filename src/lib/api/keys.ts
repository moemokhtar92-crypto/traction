import "server-only";
import { createHash, randomBytes } from "node:crypto";

export const KEY_PREFIX = "trk_live_";

/** New random key: trk_live_ + 40 url-safe chars. Shown to the user once. */
export function generateKey() {
  const key = KEY_PREFIX + randomBytes(30).toString("base64url");
  return { key, prefix: key.slice(0, KEY_PREFIX.length + 6), hash: hashKey(key) };
}

export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");
