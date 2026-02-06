import env from "@server/env";
import logger from "@server/logging/Logger";
import type { EmailProps } from "./BaseEmail";
import BaseEmail, { EmailMessageCategory } from "./BaseEmail";
import Body from "./components/Body";
import Button from "./components/Button";
import EmailTemplate from "./components/EmailLayout";
import EmptySpace from "./components/EmptySpace";
import Footer from "./components/Footer";
import Header from "./components/Header";
import Heading from "./components/Heading";

type Props = EmailProps & {
  teamUrl: string;
  token: string;
  requestedByName?: string;
};

/**
 * Email sent to a user when a password reset has been requested.
 */
export default class PasswordResetEmail extends BaseEmail<Props, void> {
  protected get category() {
    return EmailMessageCategory.Authentication;
  }

  protected subject({ requestedByName }: Props) {
    return requestedByName
      ? `${requestedByName} requested a password reset`
      : "Reset your password";
  }

  protected preview() {
    return `Reset your ${env.APP_NAME} password.`;
  }

  protected renderAsText({ teamUrl, token, requestedByName }: Props): string {
    return `
${requestedByName ? `${requestedByName} requested a password reset for your account.` : "A password reset was requested for your account."}

Use the link below to set a new password:

${this.resetLink(teamUrl, token)}

If you did not request this, you can ignore this email.
`;
  }

  protected render({ teamUrl, token, requestedByName }: Props) {
    const link = this.resetLink(teamUrl, token);

    if (env.isDevelopment) {
      logger.debug("email", `Password reset link: ${link}`);
    }

    return (
      <EmailTemplate previewText={this.preview()}>
        <Header />
        <Body>
          <Heading>Reset password</Heading>
          <p>
            {requestedByName
              ? `${requestedByName} requested a password reset for your account.`
              : "A password reset was requested for your account."}
          </p>
          <EmptySpace height={10} />
          <p>
            <Button href={link}>Set password</Button>
          </p>
          <EmptySpace height={20} />
          <p>If you did not request this, you can safely ignore this email.</p>
        </Body>
        <Footer />
      </EmailTemplate>
    );
  }

  private resetLink(teamUrl: string, token: string) {
    return `${teamUrl}/password-reset?token=${token}`;
  }
}
