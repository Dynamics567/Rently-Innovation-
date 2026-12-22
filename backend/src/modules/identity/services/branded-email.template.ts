/**
 * Wraps a plain-text email (subject + body, exactly what every call site
 * already builds) in a branded HTML shell, so ResendEmailSender can send
 * both `html` and `text` without any upstream caller changing — same
 * spirit as the EmailSender port itself: the branding lives in one place,
 * not duplicated into every subject/body pair across auth, admin invites
 * and notifications.
 *
 * Email-client-safe by construction: table layout, inline styles only,
 * web-safe font stacks (no @font-face/custom fonts — unreliable in
 * Outlook/other desktop clients), no external CSS.
 */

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

const URL_RE = /https?:\/\/[^\s<>"']+/g;

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

/** A href-safe cut of a URL — strips characters that would break out of a double-quoted attribute. */
function escapeHref(url: string): string {
  return url.replace(/"/g, '%22').replace(/'/g, '%27');
}

/** A paragraph that is *only* a link (every email built from this codebase ends its call-to-action this way) becomes a real button, not a wall of text. */
function renderParagraph(paragraph: string): string {
  const trimmed = paragraph.trim();
  if (/^https?:\/\/\S+$/.test(trimmed)) {
    const href = escapeHref(trimmed);
    return `
      <div style="text-align:center;margin:28px 0 8px;">
        <a href="${href}" style="display:inline-block;padding:13px 34px;background:${BRAND.blue};color:#FFFFFF;text-decoration:none;font-family:${BRAND.sansFallback};font-size:14px;font-weight:700;border-radius:999px;">Continue to Rently</a>
      </div>
      <p style="margin:0 0 18px;font-family:${BRAND.sansFallback};font-size:12px;line-height:1.6;color:${BRAND.inkFaint};text-align:center;word-break:break-all;">Or paste this link into your browser: <a href="${href}" style="color:${BRAND.blue};">${escapeHtml(trimmed)}</a></p>`;
  }

  // Not a lone link — escape the text first, then turn any URL embedded
  // inside it back into a real anchor (splitting on the raw/unescaped text
  // avoids ever matching inside an already-escaped entity like &amp;).
  const segments = paragraph.split(URL_RE);
  const urls = paragraph.match(URL_RE) ?? [];
  let html = '';
  for (let i = 0; i < segments.length; i++) {
    html += escapeHtml(segments[i]).replace(/\n/g, '<br>');
    if (urls[i]) {
      const href = escapeHref(urls[i]);
      html += `<a href="${href}" style="color:${BRAND.blue};">${escapeHtml(urls[i])}</a>`;
    }
  }
  return `<p style="margin:0 0 18px;font-family:${BRAND.sansFallback};font-size:15px;line-height:1.65;color:${BRAND.inkSoft};">${html}</p>`;
}

export function renderBrandedEmailHtml(subject: string, body: string, frontendUrl: string): string {
  const base = frontendUrl.replace(/\/+$/, '');
  const logoUrl = `${base}/assets/images/logo.png`;
  const paragraphsHtml = body
    .split(/\n{2,}/)
    .map(renderParagraph)
    .join('\n');
  const preheader = body.replace(URL_RE, '').replace(/\s+/g, ' ').trim().slice(0, 140);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.bg};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg};">
    <tr>
      <td align="center" style="padding:40px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${BRAND.surface};border-radius:20px;border:1px solid ${BRAND.line};overflow:hidden;">
          <tr><td style="height:4px;line-height:4px;font-size:0;background:linear-gradient(90deg,${BRAND.blue},${BRAND.green});">&nbsp;</td></tr>
          <tr>
            <td style="padding:28px 40px;text-align:center;border-bottom:1px solid ${BRAND.line};">
              <img src="${logoUrl}" alt="Rently" height="30" style="height:30px;width:auto;display:inline-block;border:0;">
            </td>
          </tr>
          <tr>
            <td style="padding:36px 40px 8px;">
              <h1 style="margin:0 0 20px;font-family:${BRAND.serifFallback};font-weight:400;font-size:22px;color:${BRAND.ink};">${escapeHtml(subject)}</h1>
              ${paragraphsHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 40px 32px;">
              <div style="height:1px;background:${BRAND.line};margin:12px 0 20px;"></div>
              <p style="margin:0;font-family:${BRAND.sansFallback};font-size:12px;line-height:1.6;color:${BRAND.inkFaint};">
                Rently &middot; Dynamics Technology Ltd.<br>
                You're receiving this email because of activity on your Rently account.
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
