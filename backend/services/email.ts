import { mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { composeMessage, emailAddress, sendSmtp, type OutgoingEmail, type SmtpSettings } from './smtp.js';

/**
 * Outgoing email. Everything that sends mail goes through an EmailTransport, chosen once at startup from the
 * environment (emailFromEnv below), so connecting a provider later is configuration, not code:
 *
 *   SMTP       SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS and EMAIL_FROM.
 *   Outbox     EMAIL_TRANSPORT=outbox writes each email to a .eml file in EMAIL_OUTBOX_DIR (default .mail-outbox)
 *              instead of sending it, for trying the flows on a development machine. Refused in production.
 *   None       Neither configured: config.email is null and features that need email say it's unavailable.
 *
 * Automated tests pass their own in-memory transport to createApp({ email }).
 */
export type EmailMessage = Omit<OutgoingEmail, 'from'>;
export interface EmailTransport {
  /** For logs: "smtp", "outbox" or a test name. Never contains credentials. */
  readonly name: string;
  send(message: OutgoingEmail): Promise<void>;
}
export interface EmailSettings { from: string; transport: EmailTransport }

export function smtpTransport(settings: SmtpSettings): EmailTransport {
  return { name: 'smtp', send: (message) => sendSmtp(settings, message) };
}

/** Development only: each email becomes a file that opens in any mail program. */
export function outboxTransport(directory: string): EmailTransport {
  return {
    name: 'outbox',
    async send(message) {
      await mkdir(directory, { recursive: true });
      const file = path.join(directory, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(4).toString('hex')}.eml`);
      await writeFile(file, composeMessage(message), { mode: 0o600 });
      // The file name only: the message itself (and any link in it) stays in the file.
      console.log(`Email to the development outbox: ${file}`);
    },
  };
}

/** Sends `message` from the configured sender. */
export const sendEmail = (email: EmailSettings, message: EmailMessage) => email.transport.send({ ...message, from: email.from });

/**
 * A storefront page for a link in an email: `path` on the configured public address (PUBLIC_SITE_URL, or the first
 * CLIENT_ORIGIN), never the request's Host header, so a forged Host can't point links at another site. HTTPS is
 * required in production. Null when the address isn't usable.
 */
export function storefrontLink(siteUrl: string, production: boolean, path: string) {
  let url: URL;
  try { url = new URL(siteUrl); } catch { return null; }
  if (url.protocol !== 'https:' && (production || url.protocol !== 'http:')) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}${path}`;
}

const DEFAULT_OUTBOX_FROM = 'GreenFarm <no-reply@greenfarm.localhost>';

/**
 * The email setup from the environment, or null when email isn't configured (or is configured wrongly: the
 * reason is logged, never the password, and the server keeps running without email).
 */
export function emailFromEnv(env: NodeJS.ProcessEnv = process.env): EmailSettings | null {
  const production = env.NODE_ENV === 'production';
  const warn = (reason: string) => { console.warn(`Email is turned off: ${reason}`); return null; };
  const mode = env.EMAIL_TRANSPORT?.trim().toLowerCase() || (env.SMTP_HOST?.trim() ? 'smtp' : '');
  if (!mode) return null;

  if (mode === 'outbox') {
    if (production) return warn('EMAIL_TRANSPORT=outbox is for development only and is ignored in production');
    const from = env.EMAIL_FROM?.trim() || DEFAULT_OUTBOX_FROM;
    if (!emailAddress(from)) return warn('EMAIL_FROM is not a valid address');
    return { from, transport: outboxTransport(path.resolve(env.EMAIL_OUTBOX_DIR?.trim() || '.mail-outbox')) };
  }
  if (mode !== 'smtp') return warn(`EMAIL_TRANSPORT must be "smtp" or "outbox", not "${mode.slice(0, 20)}"`);

  const host = env.SMTP_HOST?.trim() ?? '';
  const from = env.EMAIL_FROM?.trim() ?? '';
  const secureSetting = env.SMTP_SECURE?.trim().toLowerCase() ?? '';
  const user = env.SMTP_USER?.trim() ?? '';
  const pass = env.SMTP_PASS ?? '';
  if (!host) return warn('SMTP_HOST is not set');
  if (!emailAddress(from)) return warn('EMAIL_FROM must be an address such as "GreenFarm <no-reply@yourdomain.com>"');
  if (secureSetting && !['true', 'false'].includes(secureSetting)) return warn('SMTP_SECURE must be true or false');
  const secure = secureSetting === 'true';
  const port = env.SMTP_PORT?.trim() ? Number(env.SMTP_PORT) : secure ? 465 : 587;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return warn('SMTP_PORT must be a port number');
  if (Boolean(user) !== Boolean(pass)) return warn('set both SMTP_USER and SMTP_PASS, or neither');
  return { from, transport: smtpTransport({ host, port, secure, ...(user && { user, pass }) }) };
}
