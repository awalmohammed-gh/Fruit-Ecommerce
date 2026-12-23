/**
 * The two kinds of account whose password can be reset by email, for pages/ForgotPassword.tsx and pages/ResetPassword.tsx.
 * Each has its own endpoints, sign-in page and wording; a link for one never works for the other, also with one email.
 */
import { authApi } from "../frontApisRoute/auth";
import { deliveryApi } from "../frontApisRoute/delivery";

export const RESET_ACCOUNTS = {
  customer: { api: authApi, signIn: "/login", forgot: "/forgot-password", who: "Enter the email address you use for GreenFarm", use: "sign in to GreenFarm" },
  partner: {
    api: deliveryApi, signIn: "/delivery-partner/login", forgot: "/delivery-partner/forgot-password",
    who: "Enter the email address of your delivery partner account", use: "sign in to your deliveries",
  },
} as const;
export type ResetAccount = keyof typeof RESET_ACCOUNTS;
