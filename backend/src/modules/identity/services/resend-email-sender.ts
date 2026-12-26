import { Logger } from '@nestjs/common';
import { Resend } from 'resend';
import { EmailConfig } from '@config/configuration';
import { EmailSender } from './email-sender.port';
import { renderBrandedEmailHtml } from './branded-email.template';

/**
 * Real transactional-email adapter — only ever constructed when
 * EmailConfig.resendApiKey is present (see identity.module.ts's factory);
 * otherwise ConsoleEmailSender stays active. Implements the same
 * EmailSender port AuthService already depends on, so nothing upstream
 * changes when this swaps in.
 */
export class ResendEmailSender implements EmailSender {
  private readonly logger = new Logger(ResendEmailSender.name);
  private readonly resend: Resend;

  constructor(
    private readonly config: EmailConfig,
    private readonly frontendUrl: string,
  ) {
    this.resend = new Resend(config.resendApiKey);
  }

  async send(to: string, subject: string, body: string): Promise<void> {
    // Both html and text — same content, text is the fallback for
    // clients/screen readers that don't render HTML. Branding (logo,
    // colors, a real button instead of a bare link) lives only in the
    // template, not duplicated into every call site's subject/body.
    await this.dispatch(to, subject, renderBrandedEmailHtml(subject, body, this.frontendUrl), body);
  }

  /**
   * Escape hatch for a one-off bespoke email (a seasonal campaign with its
   * own hero image, for example) that doesn't fit the generic
   * subject/body transactional template — same delivery/error handling as
   * send(), just with fully pre-built HTML instead of auto-wrapping a
   * plain-text body. Not part of the EmailSender port: only call sites
   * that specifically need custom HTML (one-off scripts) reach for this,
   * not every ordinary transactional email.
   */
  async sendHtml(to: string, subject: string, html: string, text: string): Promise<void> {
    await this.dispatch(to, subject, html, text);
  }

  private async dispatch(to: string, subject: string, html: string, text: string): Promise<void> {
    const { error } = await this.resend.emails.send({
      from: this.config.from,
      to,
      subject,
      html,
      text,
    });
    if (error) {
      this.logger.error(`Failed to send email to ${to}: ${error.message}`);
      throw new Error(`Email delivery failed: ${error.message}`);
    }
  }
}
