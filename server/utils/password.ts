import crypto from "node:crypto";
import { promisify } from "node:util";
import { ValidationError } from "@server/errors";
import { safeEqual } from "./crypto";

const scrypt = promisify(crypto.scrypt);

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const SCRYPT_KEYLEN = 64;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_VERSION = "v1";

/**
 * Validate password complexity and length rules for local password auth.
 *
 * @param password The plaintext password to validate.
 * @throws ValidationError if the password does not meet requirements.
 */
export function validatePassword(password: string) {
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw ValidationError(
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters`
    );
  }

  if (password.length > PASSWORD_MAX_LENGTH) {
    throw ValidationError(
      `Password must be less than ${PASSWORD_MAX_LENGTH + 1} characters`
    );
  }

  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw ValidationError(
      "Password must include at least one letter and one number"
    );
  }
}

/**
 * Hash a plaintext password using scrypt.
 *
 * @param password The plaintext password.
 * @returns A versioned digest string containing params, salt, and hash.
 */
export async function hashPassword(password: string): Promise<string> {
  validatePassword(password);

  const salt = crypto.randomBytes(16).toString("base64");
  const derivedKey = (await scrypt(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  })) as Buffer;

  return [
    "scrypt",
    SCRYPT_VERSION,
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt,
    derivedKey.toString("base64"),
  ].join("$");
}

/**
 * Verify a plaintext password against a stored scrypt digest.
 *
 * @param password The plaintext password provided by the user.
 * @param digest The stored versioned password digest.
 * @returns Whether the password matches.
 */
export async function verifyPassword(
  password: string,
  digest?: string | null
): Promise<boolean> {
  if (!digest) {
    return false;
  }

  const [algo, version, rawN, rawR, rawP, salt, expectedHash] =
    digest.split("$");

  if (
    algo !== "scrypt" ||
    version !== SCRYPT_VERSION ||
    !rawN ||
    !rawR ||
    !rawP ||
    !salt ||
    !expectedHash
  ) {
    return false;
  }

  const n = Number.parseInt(rawN, 10);
  const r = Number.parseInt(rawR, 10);
  const p = Number.parseInt(rawP, 10);

  if (
    Number.isNaN(n) ||
    Number.isNaN(r) ||
    Number.isNaN(p) ||
    n <= 0 ||
    r <= 0 ||
    p <= 0
  ) {
    return false;
  }

  const actual = (await scrypt(password, salt, SCRYPT_KEYLEN, {
    N: n,
    r,
    p,
  })) as Buffer;
  const actualHash = actual.toString("base64");

  return safeEqual(actualHash, expectedHash);
}
