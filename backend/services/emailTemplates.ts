import type { EmailMessage } from './email.js';

// GreenFarm's colours, as used on the storefront (the navbar green, the orange buttons and the cream page).
const GREEN = '#1d3a24';
const LEAF = '#16a34a';
const ORANGE = '#e96500';
const CREAM = '#fcf8f2';
const TEXT = '#2b3a2e';
const MUTED = '#5d6a5f';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

interface PasswordResetEmail {
  to: string;
  /** The customer's first name, for the greeting. */
  name: string;
  link: string;
  minutes: number;
}

/**
 * The password reset email: plain text and a responsive HTML version. Tables and inline styles, because that is
 * what email programs render reliably. The wordmark is text, not an image, so it shows even when images are blocked.
 */
export function passwordResetEmail({ to, name, link, minutes }: PasswordResetEmail): EmailMessage {
  const greeting = name ? `Hi ${name},` : 'Hello,';
  const subject = 'Reset your GreenFarm password';
  const text = [
    greeting,
    '',
    'We received a request to reset the password for your GreenFarm account.',
    'Open this link to choose a new password:',
    '',
    link,
    '',
    `The link works once and expires in ${minutes} minutes.`,
    '',
    "If you didn't ask to reset your password, you can ignore this email. Your password stays the same and nobody can change it without this link.",
    '',
    'GreenFarm',
    'Fresh groceries delivered in Accra',
  ].join('\n');

  const safeLink = escapeHtml(link);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${CREAM};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Choose a new password for your GreenFarm account. The link expires in ${minutes} minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${CREAM};">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
        <tr>
          <td align="center" style="padding:0 0 24px;font-family:Arial,Helvetica,sans-serif;font-size:26px;font-weight:700;letter-spacing:-0.5px;color:${GREEN};">
            Green<span style="color:${LEAF};">Farm</span>
          </td>
        </tr>
        <tr>
          <td style="background:#ffffff;border:1px solid #ece2d3;border-radius:16px;padding:36px 32px;font-family:Arial,Helvetica,sans-serif;color:${TEXT};">
            <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${GREEN};">Reset your password</h1>
            <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">${escapeHtml(greeting)}</p>
            <p style="margin:0 0 24px;font-size:16px;line-height:1.6;">We received a request to reset the password for your GreenFarm account. Use the button below to choose a new one.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
              <tr>
                <td align="center" bgcolor="${ORANGE}" style="border-radius:999px;">
                  <a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">Reset Password</a>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 24px;padding:12px 16px;background:#fff7ed;border-radius:10px;font-size:14px;line-height:1.5;color:#7c2d12;">This link works once and expires in <strong>${minutes} minutes</strong>.</p>
            <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:${MUTED};">If the button doesn't work, copy this link into your browser:</p>
            <p style="margin:0 0 24px;font-size:13px;line-height:1.5;word-break:break-all;"><a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="color:${LEAF};">${safeLink}</a></p>
            <p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">If you didn't ask to reset your password, you can ignore this email. Your password stays the same and nobody can change it without this link.</p>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:20px 16px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:${MUTED};">
            GreenFarm, fresh groceries delivered in Accra.<br>You received this email because a password reset was requested for ${escapeHtml(to)}.
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
  return { to, subject, text, html };
}
