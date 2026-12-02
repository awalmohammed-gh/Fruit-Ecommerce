import { waitUntil } from '@vercel/functions';

/**
 * Runs `task` without holding up the response. On Vercel, waitUntil keeps the function alive until the task
 * finishes; on a long-running server (server.ts) it simply runs. Failures are logged with `label` and the error's
 * message only, so nothing a task handles (an email address, a link) ends up in the logs.
 */
export function inBackground(label: string, task: () => Promise<unknown>) {
  const work = Promise.resolve().then(task).catch((error: unknown) => {
    console.error(`${label} failed:`, error instanceof Error ? error.message : 'unknown error');
  });
  waitUntil(work);
  return work;
}
