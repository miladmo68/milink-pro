import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** Cryptographically random, URL-safe signing token (256 bits). Contains no personal data. */
export const newToken = () => randomBytes(32).toString("base64url");

export const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");

const pepper = () => process.env.SIGN_TOKEN_PEPPER || process.env.SUPABASE_SERVICE_ROLE_KEY || "dev-only-pepper";

/** Tokens and codes are stored only as keyed hashes; a database leak cannot be replayed as links. */
export const hashSecret = (value) => createHmac("sha256", pepper()).update(String(value)).digest("hex");

export function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), "hex");
  const y = Buffer.from(String(b), "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** Six digit one-time code. */
export const newOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/** Opaque session identifier handed to the browser after the email code is verified. */
export const newSessionId = () => randomBytes(32).toString("base64url");

/** Stable JSON (sorted keys) so the same content always hashes to the same value. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export const hashContent = (content) => sha256Hex(canonicalJson(content));

/** Masks an email for display before the recipient has proven who they are: j***@example.com */
export function maskEmail(email) {
  const [name = "", domain = ""] = String(email).split("@");
  if (!domain) return "";
  return `${name.slice(0, 1)}${"*".repeat(Math.max(2, name.length - 1))}@${domain}`;
}

export const isValidEmail = (value) => /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(String(value || "").trim()) && String(value).length <= 254;
