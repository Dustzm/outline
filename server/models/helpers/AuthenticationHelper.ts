/* oxlint-disable @typescript-eslint/no-var-requires */
import find from "lodash/find";
import env from "@server/env";
import type Team from "@server/models/Team";
import { Hook, PluginManager } from "@server/utils/PluginManager";

export default class AuthenticationHelper {
  /**
   * Returns the enabled authentication provider configurations for the current
   * installation.
   *
   * @returns A list of authentication providers
   */
  public static get providers() {
    return PluginManager.getHooks(Hook.AuthProvider);
  }

  /**
   * Returns the enabled authentication provider configurations for a team,
   * if given otherwise all enabled providers are returned.
   *
   * @param team The team to get enabled providers for
   * @returns A list of authentication providers
   */
  public static providersForTeam(team?: Team) {
    const isCloudHosted = env.isCloudHosted;
    const localAuthProviders = new Set(["email", "passkeys", "password"]);

    return AuthenticationHelper.providers
      .sort((a, b) =>
        Number(localAuthProviders.has(a.value.id)) -
        Number(localAuthProviders.has(b.value.id))
      )
      .filter((hook) => {
        // Email sign-in is an exception as it does not have an authentication
        // provider using passport, instead it exists as a boolean option.
        if (hook.value.id === "email") {
          return team?.emailSigninEnabled;
        }

        // Passkeys is an exception as it does not have an authentication
        // provider using passport, instead it exists as a boolean option.
        if (hook.value.id === "passkeys") {
          return team?.passkeysEnabled;
        }

        // Local password sign-in is a first-party option toggled by team.
        if (hook.value.id === "password") {
          return team?.passwordSigninEnabled;
        }

        // If no team return all possible authentication providers except first-party local methods.
        if (!team) {
          return true;
        }

        const authProvider = find(team.authenticationProviders, {
          name: hook.value.id,
        });

        // If cloud hosted then the auth provider must be enabled for the team,
        // If self-hosted then it must not be actively disabled, otherwise all
        // providers are considered.
        return (
          (!isCloudHosted && authProvider?.enabled !== false) ||
          (isCloudHosted && authProvider?.enabled)
        );
      });
  }
}
