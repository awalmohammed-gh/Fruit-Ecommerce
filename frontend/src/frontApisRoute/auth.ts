/** Session API contracts, including the permission summary used for platform navigation. */
import { apiRequest, uploadRequest } from "./client";
export interface CustomerPreferences {
  productSort: 'newest' | 'rating' | 'price_asc' | 'price_desc' | 'name';
  /** followedStores: new products from stores the customer follows; off until turned on (older responses leave it out). */
  notifications: { order: boolean; account: boolean; promotion: boolean; system: boolean; followedStores?: boolean };
}
export interface AuthUser {
  _id: string;
  fullName: string;
  email: string;
  phone: string;
  avatar: string;
  preferences: CustomerPreferences;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface RegisterInput {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
}
// Platform operators have their own session. The super admin is configured on the backend.
export interface AdminAccount { _id: string; fullName: string; email: string; phone: string; avatar: string; isActive: boolean; lastLoginAt: string | null; role: "admin"; createdAt: string;
  platformRole: "super-admin" | "platform-admin"; permissions: string[]; mustChangePassword: boolean;
  /** The second sign-in step must be turned on before any work opens (the super admin, and money, seller or customer duties). */
  mustTurnOnSecondStep: boolean;
}

/** Something to do in Settings, Security before the dashboard opens: a temporary password, or the second sign-in step. */
export const adminLocked = (admin: AdminAccount) => admin.mustChangePassword || admin.mustTurnOnSecondStep;

/** Presentation only. The backend checks current permissions separately for every request. */
export function adminCan(admin: AdminAccount | null, ...permissions: string[]) {
  return !!admin && !adminLocked(admin) &&
    (admin.platformRole === "super-admin" || permissions.some(permission => admin.permissions.includes(permission)));
}
export type ProfileInput = Partial<Pick<AuthUser, "fullName" | "phone" | "avatar">>;
// Signing in sets an HTTP-only cookie; the response only carries the account (see session.ts).
type UserResponse = { user: AuthUser; message?: string };
type SignedIn<T> = T & { message: string };
/** A sign-up waiting for the 6-digit code emailed to `email`. resendIn: seconds before another code can be sent. */
export interface SignUpVerification { email: string; expiresAt: string; resendIn: number }
type CodeSent = { message: string; verification: SignUpVerification };
export const authApi = {
  // The signed-in customer after a refresh, or null when nobody is signed in.
  current: () => apiRequest<{ user: AuthUser | null }>("/auth/me"),
  // Emails a code to confirm the address (the account is created by verifySignUp). A server without email in
  // development creates the account at once instead, and answers with the user.
  register: (input: RegisterInput) =>
    apiRequest<SignedIn<UserResponse> | CodeSent>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  // The password goes along so the server can tell this is the person who filled in the form (signUpController).
  verifySignUp: (email: string, code: string, password: string) =>
    apiRequest<SignedIn<UserResponse>>("/auth/register/verify", { method: "POST", body: JSON.stringify({ email, code, password }) }),
  resendSignUpCode: (email: string) =>
    apiRequest<CodeSent>("/auth/register/resend", { method: "POST", body: JSON.stringify({ email }) }),
  // Whether this address is the secret admin sign-in page (ADMIN_LOGIN_PATH, known only to the server).
  // Any failure (not it, rate-limited, offline) counts as no: the address then shows the not-found page.
  isAdminEntry: (path: string) =>
    apiRequest<{ entry: boolean }>("/auth/admin/entry", { method: "POST", body: JSON.stringify({ path }) })
      .then(({ entry }) => entry === true, () => false),
  // Admin sign-in is separate from customers: its own endpoint, cookie and sign-out. The server answers 404
  // unless the request names the secret sign-in address it was made from.
  // An administrator with a second sign-in step first gets needsCode, and sends the same details again with the code.
  adminLogin: (email: string, password: string, entry: string, code?: string) =>
    apiRequest<SignedIn<{ admin: AdminAccount; needsCode?: undefined }> | { needsCode: true }>("/auth/admin/login", {
      method: "POST",
      body: JSON.stringify({ email, password, ...(code && { code }) }),
      headers: { "X-Admin-Entry": entry },
    }),
  adminCurrent: () => apiRequest<{ admin: AdminAccount | null }>("/auth/admin/me"),
  adminLogout: () => apiRequest<{ message: string }>("/auth/admin/logout", { method: "POST" }),
  // Every device the account is signed in on, this one included; phone notifications stop there too.
  adminLogoutEverywhere: () => apiRequest<{ message: string }>("/auth/admin/logout-everywhere", { method: "POST" }),
  logoutEverywhere: (ownerId: string) =>
    apiRequest<{ message: string }>("/auth/logout-everywhere", { method: "POST", headers: { 'X-Profile-Owner': ownerId } }),
  login: (email: string, password: string) =>
    apiRequest<SignedIn<UserResponse>>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  logout: () =>
    apiRequest<{ message: string }>("/auth/logout", { method: "POST" }),
  updateProfile: (input: ProfileInput, ownerId?: string) =>
    apiRequest<UserResponse>("/auth/profile", {
      method: "PATCH",
      body: JSON.stringify(input),
      headers: ownerId ? { 'X-Profile-Owner': ownerId } : {},
    }),
  uploadAvatar: (file: File, ownerId: string, onProgress?: (percent: number) => void) => {
    const body = new FormData(); body.append('image', file);
    return uploadRequest<UserResponse>('/auth/profile/avatar', body, onProgress, { method: 'PATCH', headers: { 'X-Profile-Owner': ownerId } });
  },
  removeAvatar: (ownerId: string) => apiRequest<UserResponse>('/auth/profile/avatar', { method: 'DELETE', headers: { 'X-Profile-Owner': ownerId } }),
  preferences: (input: Partial<CustomerPreferences>, ownerId: string) => apiRequest<UserResponse>('/auth/preferences', { method: 'PATCH', body: JSON.stringify(input), headers: { 'X-Profile-Owner': ownerId } }),
  // Forgotten password. The server answers the same way whether or not the address has an account.
  forgotPassword: (email: string) =>
    apiRequest<{ message: string }>("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
  // Whether a reset link can still be used; fails with a message (and why) when it can't.
  validateResetToken: (token: string) =>
    apiRequest<{ valid: true; expiresAt: string }>("/auth/reset-password/validate", { method: "POST", body: JSON.stringify({ token }) }),
  // Sets the new password and ends every sign-in the account had; the customer then signs in again.
  resetPassword: (token: string, password: string) =>
    apiRequest<{ message: string }>("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) }),
  changePassword: (currentPassword: string, newPassword: string, ownerId?: string) =>
    apiRequest<SignedIn<UserResponse>>("/auth/password", {
      method: "PATCH",
      body: JSON.stringify({ currentPassword, newPassword }),
      headers: ownerId ? { 'X-Profile-Owner': ownerId } : {},
    }),
};
