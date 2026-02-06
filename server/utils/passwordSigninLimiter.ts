import { Minute } from "@shared/utils/time";
import Redis from "@server/storage/redis";

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 10 * Minute.ms;
const LOCK_MS = 10 * Minute.ms;

function sanitizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function attemptsKey(teamId: string, email: string, ip: string) {
  return `password:attempts:${teamId}:${sanitizeEmail(email)}:${ip}`;
}

function lockKey(teamId: string, email: string, ip: string) {
  return `password:lock:${teamId}:${sanitizeEmail(email)}:${ip}`;
}

/**
 * Checks whether password sign-in is currently locked for the given principal.
 *
 * @param teamId Team identifier.
 * @param email User email.
 * @param ip Client IP address.
 * @returns True if login attempts are currently locked.
 */
export async function isPasswordSigninLocked(
  teamId: string,
  email: string,
  ip: string
): Promise<boolean> {
  const value = await Redis.defaultClient.get(lockKey(teamId, email, ip));
  return value === "1";
}

/**
 * Registers a failed sign-in attempt and enforces lockout after threshold.
 *
 * @param teamId Team identifier.
 * @param email User email.
 * @param ip Client IP address.
 */
export async function registerPasswordSigninFailure(
  teamId: string,
  email: string,
  ip: string
): Promise<void> {
  const key = attemptsKey(teamId, email, ip);
  const totalAttempts = await Redis.defaultClient.incr(key);

  if (totalAttempts === 1) {
    await Redis.defaultClient.pexpire(key, WINDOW_MS);
  }

  if (totalAttempts >= MAX_ATTEMPTS) {
    await Redis.defaultClient.set(lockKey(teamId, email, ip), "1", "PX", LOCK_MS);
  }
}

/**
 * Clears failed attempts and lock state after successful authentication.
 *
 * @param teamId Team identifier.
 * @param email User email.
 * @param ip Client IP address.
 */
export async function clearPasswordSigninFailures(
  teamId: string,
  email: string,
  ip: string
): Promise<void> {
  await Redis.defaultClient.del(
    attemptsKey(teamId, email, ip),
    lockKey(teamId, email, ip)
  );
}
