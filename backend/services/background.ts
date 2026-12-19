import { waitUntil } from '@vercel/functions';
import { safeMessage } from './securityLog.js';

/**
 * Runs `task` without holding up the response. On Vercel, waitUntil keeps the function alive until the task
 * finishes; on a long-running server (server.ts) it simply runs. Failures are logged with `label` and the error's
 * message after safeMessage() has taken out addresses and secrets (a mail server's refusal quotes the recipient), so
 * nothing a task handles (an email address, a link) ends up in the logs.
 */
export function inBackground(label: string, task: () => Promise<unknown>) {
  const work = Promise.resolve().then(task).catch((error: unknown) => {
    console.error(`${label} failed:`, safeMessage(error));
  });
  waitUntil(work);
  return work;
}
