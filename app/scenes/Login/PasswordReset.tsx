import { observer } from "mobx-react";
import { BackIcon } from "outline-icons";
import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import styled from "styled-components";
import { getCookie } from "tiny-cookie";
import { CSRF } from "@shared/constants";
import { Client } from "@shared/types";
import { s } from "@shared/styles";
import ButtonLarge from "~/components/ButtonLarge";
import ChangeLanguage from "~/components/ChangeLanguage";
import Heading from "~/components/Heading";
import InputLarge from "~/components/InputLarge";
import PageTitle from "~/components/PageTitle";
import Text from "~/components/Text";
import useQuery from "~/hooks/useQuery";
import { client } from "~/utils/ApiClient";
import Desktop from "~/utils/Desktop";
import { detectLanguage } from "~/utils/language";
import { Background } from "./components/Background";
import { Centered } from "./components/Centered";

function PasswordReset() {
  const { t } = useTranslation();
  const query = useQuery();
  const token = query.get("token") ?? "";
  const notice = query.get("notice");
  const [isSubmitting, setSubmitting] = React.useState(false);
  const [requestSent, setRequestSent] = React.useState(false);
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [passwordConfirmation, setPasswordConfirmation] = React.useState("");
  const [error, setError] = React.useState("");
  const csrfToken = getCookie(CSRF.cookieName);
  const clientType = Desktop.isElectron() ? Client.Desktop : Client.Web;
  const heading = t("Set password");

  const handleEmailChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setEmail(event.target.value);
    },
    []
  );

  const handlePasswordChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setPassword(event.target.value);
      setError("");
    },
    []
  );

  const handlePasswordConfirmationChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setPasswordConfirmation(event.target.value);
      setError("");
    },
    []
  );

  const handleRequestReset = React.useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      setSubmitting(true);
      setError("");

      try {
        await client.post(
          "/password.requestReset",
          { email },
          {
            baseUrl: "/auth",
          }
        );
        setRequestSent(true);
      } catch (err) {
        setError(err.message ?? t("Unable to request password reset."));
      } finally {
        setSubmitting(false);
      }
    },
    [email, t]
  );

  const handleResetSubmit = React.useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      if (password !== passwordConfirmation) {
        event.preventDefault();
        setError(t("Passwords do not match"));
      }
    },
    [password, passwordConfirmation, t]
  );

  let noticeMessage: string | undefined;
  if (notice === "password-reset-invalid") {
    noticeMessage = t("The reset link is invalid or has expired.");
  } else if (notice === "password-reset-error") {
    noticeMessage = t("Unable to reset password with the provided details.");
  } else if (notice === "auth-error") {
    noticeMessage = t("Authentication failed – please try again.");
  }

  return (
    <Background>
      <ChangeLanguage locale={detectLanguage()} />
      <Centered gap={12} maxWidth={420}>
        <PageTitle title={heading} />
        <StyledHeading centered>{heading}</StyledHeading>
        {token ? (
          <>
            <Note>
              {t("Enter a new password for your account to continue.")}
            </Note>
            {(noticeMessage || error) && (
              <ErrorText>{noticeMessage ?? error}</ErrorText>
            )}
            <Form
              method="POST"
              action="/auth/password.reset"
              onSubmit={handleResetSubmit}
            >
              <input
                type="hidden"
                name={CSRF.fieldName}
                value={csrfToken ?? ""}
              />
              <input type="hidden" name="token" value={token} />
              <input type="hidden" name="client" value={clientType} />
              <InputLarge
                type="password"
                name="password"
                value={password}
                onChange={handlePasswordChange}
                placeholder={t("New password")}
                required
              />
              <InputLarge
                type="password"
                name="passwordConfirmation"
                value={passwordConfirmation}
                onChange={handlePasswordConfirmationChange}
                placeholder={t("Confirm password")}
                required
              />
              <ButtonLarge type="submit" fullwidth>
                {t("Set password")}
              </ButtonLarge>
            </Form>
          </>
        ) : requestSent ? (
          <>
            <Note>
              <Trans>
                If an account exists for <em>{{ email }}</em>, a reset link has
                been sent.
              </Trans>
            </Note>
            <ButtonLarge onClick={() => (window.location.href = "/")} fullwidth>
              {t("Back to login")}
            </ButtonLarge>
          </>
        ) : (
          <>
            <Note>
              {t("Enter your email address and we'll send a reset link.")}
            </Note>
            {error && <ErrorText>{error}</ErrorText>}
            <Form onSubmit={handleRequestReset}>
              <InputLarge
                type="email"
                name="email"
                value={email}
                onChange={handleEmailChange}
                placeholder="me@domain.com"
                required
              />
              <ButtonLarge type="submit" disabled={isSubmitting} fullwidth>
                {t("Send reset link")}
              </ButtonLarge>
            </Form>
          </>
        )}

        <BackLink to="/">
          <BackIcon /> {t("Back to login")}
        </BackLink>
      </Centered>
    </Background>
  );
}

const StyledHeading = styled(Heading)`
  margin: 0;
`;

const Form = styled.form`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;

  ${InputLarge} {
    margin-right: 0;
  }
`;

const Note = styled(Text)`
  color: ${s("textTertiary")};
  text-align: center;
  margin-top: 8px;

  em {
    font-style: normal;
    font-weight: 500;
  }
`;

const ErrorText = styled(Text)`
  color: ${s("danger")};
  text-align: center;
  margin: 0;
`;

const BackLink = styled(Link)`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: ${s("textSecondary")};
  margin-top: 12px;
`;

export default observer(PasswordReset);
