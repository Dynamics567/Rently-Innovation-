import { renderBrandedEmailHtml } from './branded-email.template';

describe('renderBrandedEmailHtml', () => {
  it('includes the escaped subject as the page title and heading', () => {
    const html = renderBrandedEmailHtml(
      'Reset your <Rently> password',
      'Hello.',
      'https://rentlyhub.com.ng',
    );

    expect(html).toContain('<title>Reset your &lt;Rently&gt; password</title>');
    expect(html).toContain('>Reset your &lt;Rently&gt; password</h1>');
    expect(html).not.toContain('<Rently>'); // never emitted unescaped
  });

  it('points the logo at the given frontend origin, stripping a trailing slash', () => {
    const html = renderBrandedEmailHtml('Subject', 'Body', 'https://rentlyhub.com.ng/');

    expect(html).toContain('src="https://rentlyhub.com.ng/assets/images/logo.png"');
  });

  it('renders a paragraph that is only a link as a real button plus a plain-text fallback', () => {
    const html = renderBrandedEmailHtml(
      'Reset your Rently password',
      "This link expires in 15 minutes:\n\nhttps://rentlyhub.com.ng/auth?resetToken=abc123\n\nIf you didn't request this, ignore this email.",
      'https://rentlyhub.com.ng',
    );

    expect(html).toContain('href="https://rentlyhub.com.ng/auth?resetToken=abc123"');
    expect(html).toContain('>Continue to Rently</a>');
    expect(html).toContain('Or paste this link into your browser');
    expect(html).toContain('This link expires in 15 minutes:');
    expect(html).toContain('If you didn&#39;t request this, ignore this email.');
  });

  it('wraps a URL embedded mid-sentence as a link without turning the whole paragraph into a button', () => {
    const html = renderBrandedEmailHtml(
      'Subject',
      'Visit https://rentlyhub.com.ng/browse to see listings.',
      'https://rentlyhub.com.ng',
    );

    expect(html).toContain('Visit <a href="https://rentlyhub.com.ng/browse"');
    expect(html).toContain('to see listings.');
    expect(html).not.toContain('Continue to Rently'); // not a lone-link paragraph, no button
  });

  it('escapes HTML special characters in ordinary body text, never passing them through raw', () => {
    const html = renderBrandedEmailHtml(
      'Subject',
      'Your code is <script>alert(1)</script> & ready.',
      'https://rentlyhub.com.ng',
    );

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&amp; ready.');
  });

  it('treats each blank-line-separated block as its own paragraph', () => {
    const html = renderBrandedEmailHtml(
      'Subject',
      'First paragraph.\n\nSecond paragraph.',
      'https://rentlyhub.com.ng',
    );

    // Search only the real body content, past the hidden preheader div
    // (which legitimately concatenates both paragraphs into one line).
    const bodyHtml = html.slice(html.indexOf('</div>'));
    const firstIndex = bodyHtml.indexOf('First paragraph.');
    const secondIndex = bodyHtml.indexOf('Second paragraph.');
    expect(firstIndex).toBeGreaterThan(-1);
    expect(secondIndex).toBeGreaterThan(firstIndex);
    // Two distinct <p> blocks, not one paragraph with the text run together.
    expect(bodyHtml.slice(firstIndex, secondIndex)).toContain('</p>');
  });

  it('builds a preheader from the body with URLs stripped out', () => {
    const html = renderBrandedEmailHtml(
      'Subject',
      'Short preview text.\n\nhttps://rentlyhub.com.ng/auth?resetToken=abc123',
      'https://rentlyhub.com.ng',
    );

    const preheaderMatch = html.match(/opacity:0;">([^<]*)<\/div>/);
    expect(preheaderMatch?.[1]).toBe('Short preview text.');
  });
});
