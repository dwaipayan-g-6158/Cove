import crypto from "node:crypto";

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

function deriveKey(purpose: string): Buffer {
  return crypto.createHash("sha256").update(`${secret()}::${purpose}`).digest();
}

/** AES-256-GCM encrypt; output is base64(iv | tag | ciphertext). */
export function encryptSecret(plain: string): string {
  const key = deriveKey("cove-ai-key");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decryptSecret(payload: string): string {
  const key = deriveKey("cove-ai-key");
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

export function randomString(length: number, alphabet = ALPHABET): string {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += alphabet[bytes[i]! % alphabet.length];
  return out;
}

/** Human-friendly invite code like "COVE-7K3M-QP9X". */
export function inviteCode(): string {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return `COVE-${randomString(4, a)}-${randomString(4, a)}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, "base64"), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

/** Stateless signed token used to unlock a password-protected group for a short time. */
export function signUnlockToken(userId: string, groupId: number, expiresAt: Date): string {
  const body = `${groupId}.${expiresAt.getTime()}`;
  const mac = crypto.createHmac("sha256", deriveKey("group-unlock")).update(`${userId}.${body}`).digest("base64url");
  return `${body}.${mac}`;
}

export function verifyUnlockToken(userId: string, token: string | undefined | null): number | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [gid, exp, mac] = parts as [string, string, string];
  const expected = crypto
    .createHmac("sha256", deriveKey("group-unlock"))
    .update(`${userId}.${gid}.${exp}`)
    .digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Number(exp) < Date.now()) return null;
  const groupId = Number(gid);
  return Number.isInteger(groupId) ? groupId : null;
}
