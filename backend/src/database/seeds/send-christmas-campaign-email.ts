import { AppDataSource } from '../data-source';
import { User } from '@modules/identity/entities/user.entity';
import { UserAccountStatus } from '@modules/identity/enums/verification-status.enum';
import { ResendEmailSender } from '@modules/identity/services/resend-email-sender';

/**
 * One-off broadcast — a Merry Christmas message to every real, active
 * customer reminding them the Refer & Win campaign is still live. Not
 * wired into start:prod's automatic chain (unlike seed/promote) — this
 * must only ever run from an explicit `railway run -- npm run
 * christmas-campaign:prod`, never silently on a future deploy.
 *
 * Defaults to a dry run: counts matching recipients and sends nothing.
 * Only sends real emails when CONFIRM_SEND=1 is also set, so a bare
 * invocation can never blast real customers by accident.
 *
 * A fixed delay between sends keeps this comfortably under Resend's
 * rate limit regardless of account tier, rather than firing a few
 * thousand requests at once.
 */
const SEND_DELAY_MS = 500;

const FRONTEND_URL = process.env.FRONTEND_URL ?? 'https://rentlyhub.com.ng';
const CAMPAIGN_URL = `${FRONTEND_URL.replace(/\/+$/, '')}/campaign-refer-win`;
const LOGO_URL = `${FRONTEND_URL.replace(/\/+$/, '')}/assets/images/logo.png`;

const BRAND = {
  bg: '#FAF8F4',
  surface: '#FFFFFF',
  ink: '#1B1815',
  inkSoft: '#5C574F',
  inkFaint: '#9A9388',
  line: 'rgba(27,24,21,.09)',
  blue: '#155EEF',
  green: '#00A896',
  serifFallback: "Georgia, 'Times New Roman', serif",
  sansFallback: 'Arial, Helvetica, sans-serif',
};

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

function renderCampaignEmailHtml(firstName: string): string {
  const greetName = escapeHtml(firstName || 'there');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Merry Christmas from Rently</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.bg};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">A note from the Rently team, plus a reminder that Refer &amp; Win is still open.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg};">
    <tr>
      <td align="center" style="padding:40px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${BRAND.surface};border-radius:12px;border:1px solid ${BRAND.line};">
          <tr>
            <td style="padding:28px 40px 4px;">
              <img src="${LOGO_URL}" alt="Rently" height="26" style="height:26px;width:auto;display:inline-block;border:0;">
            </td>
          </tr>
          <tr>
            <td style="padding:20px 40px 8px;">
              <h1 style="margin:0 0 20px;font-family:${BRAND.serifFallback};font-weight:400;font-size:21px;color:${BRAND.ink};">Merry Christmas, ${greetName},</h1>
              <p style="margin:0 0 16px;font-family:${BRAND.sansFallback};font-size:15px;line-height:1.65;color:${BRAND.inkSoft};">As the year winds down, we just wanted to say thank you for being part of the Rently community this year.</p>
              <p style="margin:0 0 16px;font-family:${BRAND.sansFallback};font-size:15px;line-height:1.65;color:${BRAND.inkSoft};">One reminder before the year closes: our Refer &amp; Win programme is still open. If you know a Rental Partner, your own referral link is already set up on your dashboard — sharing it is the only step left on your side. Each real step they take (registering, getting verified, listing) earns you points toward the Airtel Outdoor Unit, hosted and fulfilled through our partner SwapConnect.</p>
              <p style="margin:0 0 4px;font-family:${BRAND.sansFallback};font-size:15px;line-height:1.65;color:${BRAND.inkSoft};">You can see your link and your current standing here: <a href="${CAMPAIGN_URL}" style="color:${BRAND.blue};">${CAMPAIGN_URL}</a></p>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 40px 32px;">
              <div style="height:1px;background:${BRAND.line};margin:20px 0 16px;"></div>
              <p style="margin:0;font-family:${BRAND.sansFallback};font-size:12px;line-height:1.6;color:${BRAND.inkFaint};">
                Merry Christmas and Happy New Year, from all of us at Rently.<br>
                Rently &middot; Dynamics Technology Ltd.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function renderCampaignEmailText(firstName: string): string {
  return `Merry Christmas, ${firstName || 'there'},

As the year winds down, we just wanted to say thank you for being part of the Rently community this year.

One reminder before the year closes: our Refer & Win programme is still open. If you know a Rental Partner, your own referral link is already set up on your dashboard — sharing it is the only step left on your side. Each real step they take (registering, getting verified, listing) earns you points toward the Airtel Outdoor Unit, hosted and fulfilled through our partner SwapConnect.

You can see your link and your current standing here:

${CAMPAIGN_URL}

Merry Christmas and Happy New Year, from all of us at Rently.`;
}

const SUBJECT = 'Merry Christmas from Rently, and a quick Refer & Win reminder';

async function run() {
  const dryRun = process.env.CONFIRM_SEND !== '1';

  await AppDataSource.initialize();
  const repo = AppDataSource.getRepository(User);

  const recipients = await repo
    .createQueryBuilder('u')
    .where('u.deletedAt IS NULL')
    .andWhere('u.status = :status', { status: UserAccountStatus.ACTIVE })
    .andWhere('u.email IS NOT NULL')
    .getMany();

  // eslint-disable-next-line no-console
  console.log(
    `[christmas-campaign] ${recipients.length} recipient(s) match (active, not soft-deleted, has an email on file).`,
  );

  if (dryRun) {
    // eslint-disable-next-line no-console
    console.log(
      '[christmas-campaign] DRY RUN — no emails were sent. Set CONFIRM_SEND=1 to actually send to all of the above.',
    );
    await AppDataSource.destroy();
    return;
  }

  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    throw new Error('[christmas-campaign] RESEND_API_KEY is not set — refusing to send for real.');
  }
  const from = process.env.EMAIL_FROM ?? 'Rently <onboarding@resend.dev>';
  const sender = new ResendEmailSender({ resendApiKey, from }, FRONTEND_URL);

  let sent = 0;
  let failed = 0;
  for (const user of recipients) {
    const firstName = (user.fullName ?? '').trim().split(/\s+/)[0] ?? '';
    try {
      await sender.sendHtml(
        user.email!,
        SUBJECT,
        renderCampaignEmailHtml(firstName),
        renderCampaignEmailText(firstName),
      );
      sent++;
    } catch (err) {
      failed++;
      // eslint-disable-next-line no-console
      console.error(
        `[christmas-campaign] failed to send to ${user.email}: ${(err as Error).message}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, SEND_DELAY_MS));
  }

  // eslint-disable-next-line no-console
  console.log(`[christmas-campaign] done. sent=${sent} failed=${failed}`);
  await AppDataSource.destroy();
}

run().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[christmas-campaign] failed:', err);
  process.exit(1);
});
