import { addMinutes } from "date-fns";
import { randomBytes } from "node:crypto";
import type { Transaction } from "sequelize";
import { Op } from "sequelize";
import { ValidationError } from "@server/errors";
import { User, UserRecoveryToken } from "@server/models";
import type { UserRecoveryTokenType } from "@server/models/UserRecoveryToken";
import { hash } from "./crypto";

type CreateRecoveryTokenInput = {
  userId: string;
  teamId: string;
  type: UserRecoveryTokenType;
  expiresInMinutes?: number;
  createdById?: string | null;
  transaction?: Transaction;
};

/**
 * Create a one-time recovery token and persist only its hash.
 *
 * @param input The token creation parameters.
 * @returns The raw token that should be delivered to the user/admin once.
 */
export async function createRecoveryToken(
  input: CreateRecoveryTokenInput
): Promise<string> {
  const token = randomBytes(32).toString("hex");
  const tokenHash = hash(token);

  await UserRecoveryToken.create(
    {
      userId: input.userId,
      teamId: input.teamId,
      type: input.type,
      tokenHash,
      expiresAt: addMinutes(new Date(), input.expiresInMinutes ?? 30),
      createdById: input.createdById ?? null,
    },
    {
      transaction: input.transaction,
    }
  );

  return token;
}

/**
 * Consume a one-time recovery token and return the linked user token model.
 *
 * @param token The raw token value from request.
 * @param allowedTypes Allowed token types for this operation.
 * @param transaction Optional transaction.
 * @returns The consumed token row with related user and team.
 * @throws ValidationError when token is invalid, expired, or already used.
 */
export async function consumeRecoveryToken(
  token: string,
  allowedTypes: UserRecoveryTokenType[],
  transaction?: Transaction
): Promise<UserRecoveryToken> {
  const tokenHash = hash(token);

  const recoveryToken = await UserRecoveryToken.findOne({
    where: {
      tokenHash,
      type: {
        [Op.in]: allowedTypes,
      },
      usedAt: null,
      expiresAt: {
        [Op.gt]: new Date(),
      },
    },
    include: [
      {
        model: User,
        as: "user",
        required: true,
      },
    ],
    transaction,
    lock: transaction?.LOCK.UPDATE,
  });

  if (!recoveryToken) {
    throw ValidationError("Recovery token is invalid or expired");
  }

  recoveryToken.usedAt = new Date();
  await recoveryToken.save({
    transaction,
    hooks: false,
  });

  return recoveryToken;
}
