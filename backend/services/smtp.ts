import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';

/**
 * A small SMTP client on Node's own net and tls modules, so sending email needs no extra package. It speaks
 * the part of SMTP that mail providers use for sending (RFC 5321): EHLO, STARTTLS, AUTH PLAIN or LOGIN, one
 * message, QUIT. Each message opens its own connection.
 *
 * Security: with SMTP_SECURE=true the connection is TLS from the start (port 465); otherwise the client upgrades
 * with STARTTLS (port 587) and refuses to continue if the server doesn't offer it, so the password and the
 * message never travel unencrypted. The only exception is a mail server on this machine (localhost), such as a
 * local test inbox. Certificates are always verified.
 */
export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  /** Require TLS before AUTH and MAIL. Defaults to true for every host except this machine. */
  requireTls?: boolean;
  timeoutMs?: number;
  /** Extra TLS options, e.g. a private CA. */
  tls?: tls.ConnectionOptions;
}

export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
export const isLocalHost = (host: string) => LOCAL_HOSTS.has(host.toLowerCase());

/** The bare address in "GreenFarm <no-reply@greenfarm.com>" or "no-reply@greenfarm.com"; null when invalid. */
export function emailAddress(value: string) {
  const match = /^(?:[^<>]*<)?\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>?$/.exec(value.trim());
  return match ? match[1]! : null;
}

// A header value with a CR or LF could add headers of its own.
function headerValue(name: string, value: string) {
  if (/[\r\n]/.test(value)) throw new Error(`The ${name} header must be a single line`);
  return value;
}
// Non-ASCII header text (a subject with accents, say) as an RFC 2047 encoded word.
const encodeHeader = (value: string) => (/^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`);
const base64Lines = (value: string) => Buffer.from(value, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');

/** The full message (headers and a plain text + HTML body) with CRLF line endings, ready for DATA. */
export function composeMessage(email: OutgoingEmail, date = new Date()) {
  const fromAddress = emailAddress(email.from);
  if (!fromAddress) throw new Error('The sender address is not valid');
  const domain = fromAddress.split('@')[1];
  const boundary = `greenfarm-${randomBytes(12).toString('hex')}`;
  return [
    `From: ${headerValue('From', email.from)}`,
    `To: ${headerValue('To', email.to)}`,
    `Subject: ${encodeHeader(headerValue('Subject', email.subject))}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomBytes(16).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(email.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(email.html),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

interface Reply { code: number; lines: string[] }

/** One SMTP conversation: reads replies line by line, and can switch the socket to TLS mid-way (STARTTLS). */
class Conversation {
  private buffer = '';
  private partial: string[] = [];
  private replies: Reply[] = [];
  private waiting: { resolve: (reply: Reply) => void; reject: (error: Error) => void } | null = null;
  private failure: Error | null = null;
  private socket!: net.Socket;

  constructor(private timeoutMs: number) {}

  attach(socket: net.Socket) {
    this.socket = socket;
    socket.setTimeout(this.timeoutMs, () => socket.destroy(new Error('The mail server did not respond in time')));
    socket.on('data', (chunk: Buffer) => { this.buffer += chunk.toString('utf8'); this.parse(); });
    socket.on('error', (error) => this.fail(error));
    socket.on('close', () => this.fail(new Error('The mail server closed the connection')));
  }
  /** Stops listening to the plain socket before it is wrapped in TLS. */
  detach() { this.socket.removeAllListeners('data'); this.socket.removeAllListeners('error'); this.socket.removeAllListeners('close'); this.socket.setTimeout(0); return this.socket; }

  private parse() {
    let end: number;
    while ((end = this.buffer.indexOf('\r\n')) >= 0) {
      const line = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 2);
      this.partial.push(line);
      // "250-..." continues a reply; "250 ..." (or a bare "250") ends it.
      if (/^\d{3}(?: |$)/.test(line)) {
        this.replies.push({ code: Number(line.slice(0, 3)), lines: this.partial.map((part) => part.slice(4)) });
        this.partial = [];
      }
    }
    this.deliver();
  }
  private deliver() {
    if (!this.waiting) return;
    const reply = this.replies.shift();
    if (reply) { const { resolve } = this.waiting; this.waiting = null; resolve(reply); }
    else if (this.failure) { const { reject } = this.waiting; this.waiting = null; reject(this.failure); }
  }
  private fail(error: Error) { this.failure ??= error; this.deliver(); }

  read() {
    return new Promise<Reply>((resolve, reject) => { this.waiting = { resolve, reject }; this.deliver(); });
  }
  /** Sends a command and checks the reply code. `label` replaces the command in errors (never the credentials). */
  async command(line: string, expected: number[], label = line) {
    if (this.failure) throw this.failure;
    this.socket.write(`${line}\r\n`);
    const reply = await this.read();
    // The reply text is left out after the recipient and the message: servers quote the address they refuse.
    const quoted = label === 'the recipient' || label === 'the message' ? '' : ` ${reply.lines.join(' ').slice(0, 200)}`;
    if (!expected.includes(reply.code)) throw new Error(`The mail server refused ${label}: ${reply.code}${quoted}`);
    return reply;
  }
  end() { this.socket.end(); }
}

function open(settings: SmtpSettings): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = settings.secure
      ? tls.connect({ host: settings.host, port: settings.port, servername: net.isIP(settings.host) ? undefined : settings.host, ...settings.tls }, () => resolve(socket))
      : net.connect({ host: settings.host, port: settings.port }, () => resolve(socket));
    socket.once('error', reject);
  });
}
function upgrade(socket: net.Socket, settings: SmtpSettings): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const secure = tls.connect({ socket, servername: net.isIP(settings.host) ? undefined : settings.host, ...settings.tls }, () => resolve(secure));
    secure.once('error', reject);
  });
}
const extensions = (reply: Reply) => reply.lines.slice(1).map((line) => line.toUpperCase());

/** Sends one email. Resolves once the server has accepted it for delivery; rejects with a reason otherwise. */
export async function sendSmtp(settings: SmtpSettings, email: OutgoingEmail) {
  const from = emailAddress(email.from);
  const to = emailAddress(email.to);
  if (!from || !to) throw new Error('The sender or recipient address is not valid');
  const message = composeMessage(email);
  const requireTls = settings.requireTls ?? !isLocalHost(settings.host);
  const helloName = from.split('@')[1]!;
  const conversation = new Conversation(settings.timeoutMs ?? 20_000);
  conversation.attach(await open(settings));
  try {
    const greeting = await conversation.read();
    if (greeting.code !== 220) throw new Error(`The mail server is not ready: ${greeting.code}`);
    let hello = await conversation.command(`EHLO ${helloName}`, [250]);
    let encrypted = settings.secure;
    if (!encrypted && extensions(hello).some((line) => line.startsWith('STARTTLS'))) {
      await conversation.command('STARTTLS', [220]);
      conversation.attach(await upgrade(conversation.detach(), settings));
      encrypted = true;
      hello = await conversation.command(`EHLO ${helloName}`, [250]);
    }
    if (requireTls && !encrypted) throw new Error('The mail server does not offer STARTTLS; set SMTP_SECURE=true for a TLS port, or use a server that supports it');
    if (settings.user) {
      const auth = extensions(hello).find((line) => line.startsWith('AUTH')) ?? '';
      if (auth.includes('PLAIN') || !auth.includes('LOGIN')) {
        await conversation.command(`AUTH PLAIN ${Buffer.from(`\0${settings.user}\0${settings.pass ?? ''}`).toString('base64')}`, [235], 'the sign-in (AUTH PLAIN)');
      } else {
        await conversation.command('AUTH LOGIN', [334], 'the sign-in (AUTH LOGIN)');
        await conversation.command(Buffer.from(settings.user).toString('base64'), [334], 'the sign-in user name');
        await conversation.command(Buffer.from(settings.pass ?? '').toString('base64'), [235], 'the sign-in password');
      }
    }
    await conversation.command(`MAIL FROM:<${from}>`, [250]);
    await conversation.command(`RCPT TO:<${to}>`, [250, 251], 'the recipient');
    await conversation.command('DATA', [354]);
    // A line starting with "." would end the message early; doubling it is how SMTP escapes it.
    await conversation.command(`${message.replace(/^\./gm, '..')}\r\n.`, [250], 'the message');
    await conversation.command('QUIT', [221]).catch(() => {});
  } finally {
    conversation.end();
  }
}
