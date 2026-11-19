import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

const ENCRYPTED_PREFIX = "nova-encrypted:v1:";
const ENCRYPTED_STORAGE_KEYS = new Set([
  "nova:global-settings",
  "nova:global-settings-history",
  "nova:paid-codes",
]);
let cachedSecret: string | undefined;
let cachedEncryptionKey: Buffer | undefined;

export class StorageDecryptionError extends Error {
  constructor() {
    super("Unable to decrypt stored application data. Check NOVA_ENCRYPTION_KEY or ADMIN_KEY.");
    this.name = "StorageDecryptionError";
  }
}

export function isEncryptedStorageKey(storageKey: string): boolean {
  return ENCRYPTED_STORAGE_KEYS.has(storageKey);
}

function getEncryptionKey(): Buffer {
  const secret = process.env.NOVA_ENCRYPTION_KEY?.trim() || process.env.ADMIN_KEY?.trim();
  if (!secret) {
    throw new Error("Set NOVA_ENCRYPTION_KEY before storing protected application data.");
  }

  // A dedicated random NOVA_ENCRYPTION_KEY is recommended. ADMIN_KEY is kept
  // as a compatibility fallback so existing deployments can encrypt data
  // immediately, but that fallback ties encrypted data to the admin key.
  if (secret !== cachedSecret || !cachedEncryptionKey) {
    cachedEncryptionKey = scryptSync(secret, "nova-storage-encryption-v1", 32);
    cachedSecret = secret;
  }
  return cachedEncryptionKey;
}

export function encryptStorageValue(storageKey: string, plaintext: string): string {
  if (!isEncryptedStorageKey(storageKey)) return plaintext;

  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), nonce);
  cipher.setAAD(Buffer.from(`nova-storage:${storageKey}:v1`));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${nonce.toString("base64url")}:${tag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

export function decryptStorageValue(storageKey: string, storedValue: string): string {
  if (!isEncryptedStorageKey(storageKey) || !storedValue.startsWith(ENCRYPTED_PREFIX)) {
    // Plaintext values from older NOVA versions remain readable and are
    // encrypted the next time the record is written.
    return storedValue;
  }

  try {
    const [noncePart, tagPart, ciphertextPart, extraPart] = storedValue
      .slice(ENCRYPTED_PREFIX.length)
      .split(":");
    if (!noncePart || !tagPart || ciphertextPart === undefined || extraPart !== undefined) {
      throw new Error("Malformed encrypted value");
    }

    const decipher = createDecipheriv("aes-256-gcm", getEncryptionKey(), Buffer.from(noncePart, "base64url"));
    decipher.setAAD(Buffer.from(`nova-storage:${storageKey}:v1`));
    decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextPart, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new StorageDecryptionError();
  }
}
