/**
 * Types for the parts of the web-push package (4.0.0, which ships none) that GreenFarm uses: setting the VAPID
 * details once (services/pushConfig.ts), sending one message to one browser, and its error. Declared here instead
 * of installing @types/web-push. Only what the code calls; add to it when the code calls more.
 */
declare module 'web-push' {
  /** A browser's subscription, as PushSubscription.toJSON() gives it in the browser. */
  export interface PushSubscription { endpoint: string; keys: { p256dh: string; auth: string } }
  export interface RequestOptions {
    /** Seconds the push service keeps the message for a browser that is offline. */
    TTL?: number;
    urgency?: 'very-low' | 'low' | 'normal' | 'high';
    /** A newer message with the same topic replaces one still waiting. */
    topic?: string;
    timeout?: number;
  }
  export interface SendResult { statusCode: number; body: string; headers: Record<string, string> }
  /** Thrown by sendNotification when the push service refuses: statusCode 404 or 410 means the subscription is gone. */
  export class WebPushError extends Error {
    statusCode: number;
    headers: Record<string, string>;
    body: string;
    endpoint: string;
  }
  /** Checks all three (throws on a bad one) and keeps them for every later send. */
  export function setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  export function sendNotification(subscription: PushSubscription, payload?: string | Buffer | null, options?: RequestOptions): Promise<SendResult>;
  /** A new key pair, URL-safe Base64. Used by tests only: the real keys are made once and kept in the environment. */
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
}
