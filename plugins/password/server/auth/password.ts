import Router from "koa-router";
import type { Transaction } from "sequelize";
import { Client } from "@shared/types";
import PasswordResetEmail from "@server/emails/templates/PasswordResetEmail";
import env from "@server/env";
import Logger from "@server/logging/Logger";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import validate from "@server/middlewares/validate";
import { User } from "@server/models";
import { UserRecoveryTokenType } from "@server/models/UserRecoveryToken";
import { sequelize } from "@server/storage/database";
import type { APIContext } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import { signIn } from "@server/utils/authentication";
import { hashPassword, verifyPassword } from "@server/utils/password";
import {
  clearPasswordSigninFailures,
  isPasswordSigninLocked,
  registerPasswordSigninFailure,
} from "@server/utils/passwordSigninLimiter";
import { getTeamFromContext } from "@server/utils/passport";
import {
  consumeRecoveryToken,
  createRecoveryToken,
} from "@server/utils/recoveryToken";
import * as T from "./schema";

const router = new Router();

function getPasswordResetPath(token: string) {
  return `/password-reset?token=${encodeURIComponent(token)}`;
}

function getPasswordResetErrorPath(token: string | undefined, notice: string) {
  const search = new URLSearchParams({
    notice,
  });

  if (token) {
    search.set("token", token);
  }

  return `/password-reset?${search.toString()}`;
}

router.post(
  "password",
  rateLimiter(RateLimiterStrategy.TenPerMinute),
  async (ctx: APIContext) => {
    const parsed = T.PasswordSigninBodySchema.safeParse(ctx.request.body);

    if (!parsed.success) {
      ctx.redirect("/?notice=auth-error");
      return;
    }

    const { email, password, client = Client.Web } = parsed.data;
    const normalizedEmail = email.trim().toLowerCase();
    const team = await getTeamFromContext(ctx, { includeStateCookie: false });

    if (!team) {
      ctx.redirect("/?notice=domain-required");
      return;
    }

    if (!env.LOCAL_AUTH_ENABLED || !team.passwordSigninEnabled) {
      ctx.redirect("/?notice=authentication-provider-disabled");
      return;
    }

    const ip = ctx.request.ip;

    if (await isPasswordSigninLocked(team.id, normalizedEmail, ip)) {
      ctx.redirect("/?notice=password-auth-ratelimit");
      return;
    }

    const user = await User.scope("withTeam").findOne({
      where: {
        teamId: team.id,
        email: normalizedEmail,
      },
    });

    const isValidPassword = user
      ? await verifyPassword(password, user.passwordDigest)
      : false;

    if (!user || !isValidPassword) {
      await registerPasswordSigninFailure(team.id, normalizedEmail, ip);
      ctx.redirect("/?notice=auth-error");
      return;
    }

    if (user.isSuspended) {
      ctx.redirect("/?notice=user-suspended");
      return;
    }

    await clearPasswordSigninFailures(team.id, normalizedEmail, ip);

    await signIn(ctx, "password", {
      user,
      team: user.team,
      isNewTeam: false,
      isNewUser: false,
      client,
    });
  }
);

router.post(
  "password.requestReset",
  rateLimiter(RateLimiterStrategy.TenPerHour),
  validate(T.PasswordRequestResetSchema),
  async (ctx: APIContext<T.PasswordRequestResetReq>) => {
    const team = await getTeamFromContext(ctx, { includeStateCookie: false });
    const normalizedEmail = ctx.input.body.email.trim().toLowerCase();

    if (!team || !env.LOCAL_AUTH_ENABLED || !team.passwordSigninEnabled) {
      ctx.body = {
        success: true,
      };
      return;
    }

    const user = await User.findOne({
      where: {
        teamId: team.id,
        email: normalizedEmail,
      },
    });

    if (!user || !user.email || user.isSuspended) {
      ctx.body = {
        success: true,
      };
      return;
    }

    const token = await createRecoveryToken({
      userId: user.id,
      teamId: user.teamId,
      type: user.passwordDigest
        ? UserRecoveryTokenType.PasswordReset
        : UserRecoveryTokenType.PasswordSetup,
      expiresInMinutes: 30,
    });

    if (env.EMAIL_ENABLED) {
      await new PasswordResetEmail({
        to: user.email,
        teamUrl: team.url,
        token,
      }).schedule();
    } else if (env.isDevelopment) {
      Logger.info(
        "email",
        `Password reset link: ${team.url}${getPasswordResetPath(token)}`
      );
    }

    ctx.body = {
      success: true,
    };
  }
);

router.post(
  "password.reset",
  rateLimiter(RateLimiterStrategy.TenPerHour),
  async (ctx: APIContext) => {
    const parsed = T.PasswordResetBodySchema.safeParse(ctx.request.body);

    if (!parsed.success) {
      ctx.redirect(
        getPasswordResetErrorPath(undefined, "password-reset-error")
      );
      return;
    }

    const { token, password, client = Client.Web } = parsed.data;

    if (!env.LOCAL_AUTH_ENABLED) {
      ctx.redirect(getPasswordResetErrorPath(token, "auth-error"));
      return;
    }

    let user: User | undefined;

    try {
      await sequelize.transaction(async (transaction: Transaction) => {
        const recoveryToken = await consumeRecoveryToken(
          token,
          [
            UserRecoveryTokenType.PasswordSetup,
            UserRecoveryTokenType.PasswordReset,
            UserRecoveryTokenType.PasswordAdminReset,
          ],
          transaction
        );

        user = await User.scope("withTeam").findByPk(recoveryToken.userId, {
          rejectOnEmpty: true,
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        if (!user.team.passwordSigninEnabled) {
          user.team.passwordSigninEnabled = true;
          await user.team.save({
            transaction,
            hooks: false,
          });
        }

        user.passwordDigest = await hashPassword(password);
        user.passwordUpdatedAt = new Date();
        await user.save({
          transaction,
          hooks: false,
        });
      });
    } catch (err) {
      const notice =
        err instanceof Error && err.message.toLowerCase().startsWith("password")
          ? "password-reset-error"
          : "password-reset-invalid";
      ctx.redirect(getPasswordResetErrorPath(token, notice));
      return;
    }

    if (!user) {
      ctx.redirect(getPasswordResetErrorPath(token, "password-reset-invalid"));
      return;
    }

    if (user.isSuspended) {
      ctx.redirect("/?notice=user-suspended");
      return;
    }

    await signIn(ctx, "password", {
      user,
      team: user.team,
      isNewTeam: false,
      isNewUser: false,
      client,
    });
  }
);

export default router;
