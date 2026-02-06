import { styleText } from "node:util";
import isEmpty from "lodash/isEmpty";
import { UserRole } from "@shared/types";
import env from "@server/env";
import Logger from "@server/logging/Logger";
import AuthenticationProvider from "@server/models/AuthenticationProvider";
import Team from "@server/models/Team";
import User from "@server/models/User";
import { migrations } from "@server/storage/database";
import { hashPassword } from "@server/utils/password";
import { getArg } from "./args";
import { MutexLock } from "./MutexLock";
import { Minute } from "@shared/utils/time";

export async function checkPendingMigrations() {
  let lock;
  try {
    lock = await MutexLock.acquire("migrations", 10 * Minute.ms, {
      releaseOnShutdown: true,
    });

    const pending = await migrations.pending();
    if (!isEmpty(pending)) {
      if (getArg("no-migrate")) {
        Logger.fatal(
          styleText(
            "red",
            `Database migrations are pending and were not ran because --no-migrate flag was passed.\nRun the migrations with "yarn db:migrate".`
          ),
          new Error("Migrations pending")
        );
      } else {
        Logger.info("database", "Running migrations…");
        await migrations.up();
      }
    }
    await bootstrapLocalAdmin();
    await checkDataMigrations();
  } catch (err) {
    if (err.message.includes("ECONNREFUSED")) {
      Logger.fatal(
        styleText(
          "red",
          `Could not connect to the database. Please check your connection settings.`
        ),
        err
      );
    } else {
      Logger.fatal(styleText("red", err.message), err);
    }
  } finally {
    if (lock) {
      await MutexLock.release(lock);
    }
  }
}

/**
 * Bootstraps or updates the configured local admin account for self-hosted installs.
 *
 * @returns resolves once local admin bootstrap has completed.
 */
export async function bootstrapLocalAdmin() {
  if (env.isCloudHosted || !env.LOCAL_AUTH_ENABLED) {
    return;
  }

  const email = env.SYSTEM_ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.SYSTEM_ADMIN_PASSWORD;

  if (!email || !password) {
    Logger.info(
      "lifecycle",
      "Local auth is enabled but SYSTEM_ADMIN_EMAIL or SYSTEM_ADMIN_PASSWORD is missing, skipping admin bootstrap."
    );
    return;
  }

  let user = await User.scope("withTeam").findOne({
    where: {
      email,
    },
  });

  let team = user?.team;
  if (!team) {
    team = await Team.findOne({
      order: [["createdAt", "DESC"]],
    });
  }

  if (!team) {
    Logger.warn(
      "lifecycle",
      "Local auth admin bootstrap skipped because no workspace exists yet."
    );
    return;
  }

  const shouldResetPassword =
    env.SYSTEM_ADMIN_FORCE_PASSWORD_RESET || !user?.passwordDigest;

  if (!user) {
    const fallbackName = email.split("@")[0];
    user = await User.create({
      teamId: team.id,
      email,
      name: env.SYSTEM_ADMIN_NAME?.trim() || fallbackName,
      role: UserRole.Admin,
    });
    Logger.info(
      "lifecycle",
      `Created local admin user for ${email} in workspace ${team.id}`
    );
  }

  if (!team.passwordSigninEnabled) {
    team.passwordSigninEnabled = true;
    await team.save({
      hooks: false,
    });
  }

  let shouldSaveUser = false;

  if (user.role !== UserRole.Admin) {
    user.role = UserRole.Admin;
    shouldSaveUser = true;
  }

  if (shouldResetPassword) {
    user.passwordDigest = await hashPassword(password);
    user.passwordUpdatedAt = new Date();
    shouldSaveUser = true;
  }

  if (shouldSaveUser) {
    await user.save({
      hooks: false,
    });
  }
}

export async function checkDataMigrations() {
  if (env.isCloudHosted) {
    return;
  }

  const team = await Team.findOne();
  const provider = await AuthenticationProvider.findOne();

  if (
    env.isProduction &&
    team &&
    team.createdAt < new Date("2024-01-01") &&
    !provider
  ) {
    Logger.fatal(
      `
This version of Outline cannot start until a data migration is complete.
Backup your database, run the database migrations and the following script:
(Note: script run needed only when upgrading to any version between 0.54.0 and 0.61.1, including both)

$ node ./build/server/scripts/20210226232041-migrate-authentication.js
`,
      new Error("Data migration required")
    );
  }
}

export async function printEnv() {
  if (env.isProduction) {
    Logger.info(
      "lifecycle",
      styleText(
        "green",
        `
Is your team enjoying Outline? Consider supporting future development by sponsoring the project:\n\nhttps://github.com/sponsors/outline
`
      )
    );
  } else if (env.isDevelopment) {
    Logger.warn(
      `Running Outline in ${styleText(
        "bold",
        "development mode"
      )}. To run Outline in production mode set the ${styleText(
        "bold",
        "NODE_ENV"
      )} env variable to "production"`
    );
  }
}
