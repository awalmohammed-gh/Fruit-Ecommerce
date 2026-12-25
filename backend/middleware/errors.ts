import type { ErrorRequestHandler } from "express";
import { errorLog, securityLog } from "../services/securityLog.js";
// The message is shown to people as it is, so it must be plain language: no code names, field keys or status numbers.
export class HttpError extends Error {
  // `details` are extra fields for the JSON response, e.g. which account type a 401 is about.
  // `logReason` is the technical reason kept in the security log when it differs from what people are told.
  constructor(
    public status: number,
    message: string,
    public details: Record<string, unknown> = {},
    public logReason?: string,
  ) {
    super(message);
  }
}

/** One answer for every unknown address, so a hidden page (such as the admin sign-in) looks like any other missing page. */
export const NOT_FOUND_MESSAGE = "We couldn't find what you were looking for.";

/**
 * The database can't be reached or has no free connection right now (Phase 18): no server answered in time,
 * the network dropped, the pool was reset, or every pooled connection stayed busy past waitQueueTimeoutMS
 * (config/database.ts). Nothing is wrong with the request, so it is a 503 the visitor can retry, not a 500.
 */
const DATABASE_UNAVAILABLE = new Set([
  "MongoServerSelectionError",
  "MongooseServerSelectionError",
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoPoolClearedError",
  "MongoWaitQueueTimeoutError",
  "MongoTopologyClosedError",
  "MongoNotConnectedError",
]);
export const databaseUnavailable = (error: {
  name?: unknown;
  message?: unknown;
}) =>
  DATABASE_UNAVAILABLE.has(String(error?.name)) ||
  // Mongoose queues queries while it is disconnected and gives up after 10 seconds.
  (error?.name === "MongooseError" &&
    /buffering timed out/.test(String(error.message)));
export const UNAVAILABLE_MESSAGE =
  "GreenFarm is very busy right now. Please wait a few seconds and try again.";

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (databaseUnavailable(error)) {
    errorLog(req, error, { status: 503 });
    return void res
      .status(503)
      .set("Retry-After", "5")
      .json({ message: UNAVAILABLE_MESSAGE });
  }
  if (error.code === 11000)
    return void res
      .status(409)
      .json({
        message: error.keyPattern?.email
          ? "This email is already registered. Try signing in instead."
          : "This already exists. Please check the details and try again.",
      });
  if (error.name === "ValidationError" || error.name === "CastError")
    return void res
      .status(400)
      .json({
        message:
          "Some of the details aren't valid. Please check them and try again.",
      });
  if (error.name === "VersionError")
    return void res
      .status(409)
      .json({
        message:
          "Your details changed in another request. Please refresh and try again.",
      });
  if (error.type === "entity.parse.failed")
    return void res
      .status(400)
      .json({
        message:
          "We couldn't read that request. Please refresh the page and try again.",
      });
  // Upload routes map their own parser errors (middleware/uploads.ts); this is the fallback.
  if (error.name === "MulterError")
    return void res
      .status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400)
      .json({
        message:
          error.code === "LIMIT_FILE_SIZE"
            ? "This file exceeds the maximum allowed upload size."
            : "Upload one file at a time.",
      });
  if (error.type === "entity.too.large")
    return void res
      .status(413)
      .json({
        message:
          "That is too much to send at once. Please make it smaller and try again.",
      });
  // Refusals go to the security log (services/securityLog.ts); unexpected errors to the error log, without their message.
  if (error.status === 401 && error.details?.account)
    securityLog(req, "unauthenticated", {
      account: String(error.details.account),
      status: 401,
    });
  else if (error.status === 403)
    securityLog(req, "forbidden", {
      status: 403,
      reason: error.logReason || error.message,
    });
  else if (error.status === 429)
    securityLog(req, "rate-limited", { status: 429 });
  if (!error.status) errorLog(req, error);
  res
    .status(error.status || 500)
    .json(
      error.status
        ? { message: error.message, ...error.details }
        : { message: "Something went wrong. Please try again." },
    );
};
