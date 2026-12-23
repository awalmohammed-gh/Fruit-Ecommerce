# Sign-in security

How GreenFarm knows who somebody is. No passwords, keys or private addresses are written here, and none may be added.

## How a sign-in works

- Customers and sellers, administrators, and riders each have their own sign-in, cookie and signing key. One never works for another.
- The server sets the cookie. It is **HTTP-only** (JavaScript can't read it), **Secure** (HTTPS only) and **SameSite=Lax**, and it goes to `/api` only.
- The cookie holds a signed token. Every request is also checked against a `Session` record, which keeps only a hash of the
  token's ID. Deleting that record signs the person out at once.
- Customers and riders stay signed in for 7 days, administrators for 24 hours.
- There are **no refresh tokens**: every request already asks the server, so a second token would only be one more thing to steal.
- Nothing about a sign-in is kept in `localStorage`, `sessionStorage` or the app's offline cache.

## The second step for administrators

After the password, a 6-digit code from an app on the phone. **Optional:** each administrator turns it on under
Settings → Account → Second sign-in step.

| If you | Then |
|---|---|
| Lose your phone | Sign in with a **backup code**. Each works once. Then turn the step off and on again with the new phone. |
| Lose the phone and the backup codes (super admin) | Change `ADMIN_PSD` in Vercel and redeploy. The step is off, and you sign in with the new password. |
| Lose both (another administrator) | The super admin gives them a temporary password, which also turns the step off. |
| Change `JWT_SECRET_KEY` | Administrators are signed out and their second step is off: turn it on again. Customers and riders are signed out too, unless they have their own key (`JWT_CUSTOMER_SECRET`, `JWT_PARTNER_SECRET`). |

- The phone's secret is stored encrypted and the backup codes as hashes, so a copy of the database can't sign anybody in.
- A code works once. Five wrong passwords or codes from one place pause the sign-in for up to 15 minutes.
- Turning it on signs out that administrator's other sessions. Turning it on or off, or using a backup code, puts a notice in the bell.
- **Whoever can open the Vercel project can turn it off.** Turn on two-step sign-in for Vercel, GitHub and your email too.

## The password again before money changes

An administrator stays signed in all day. So that somebody at an unlocked computer can't move money, these need the
password typed **within the last 10 minutes** (signing in counts), in that same browser:

- everything saved under Finance: percentages, tax and money settings, paying sellers, corrections, refunds, brand payments;
- GreenFarm's mobile money number and the riders' cash limit;
- creating or changing administrators, and changing who belongs to a seller's team, as both lead to money.

The server refuses the request before doing anything and the website shows a password box, then sends the same request
again. Not locked: counting riders' cash and checking mobile money at the door (done all day), and prices of boosts, adverts and
delivery. **To lock another action, add `requireRecentPassword` to its route**; no screen has to change.

## Protection against other websites

Every change must carry a header that other sites can't send, and requests from other addresses are refused
(`backend/app.ts`). Being signed in is never enough: the server checks permission and ownership on each request.

## Where the code is

| What | File |
|---|---|
| Cookies, sessions, who is signed in | `backend/middleware/auth.ts`, `models/Session.ts` |
| Signing in and out | `backend/controllers/authController.ts`, `signUpController.ts`, `deliveryController.ts` |
| The second step | `backend/services/twoStep.ts`, `controllers/twoStepController.ts`; `frontend/src/pages/admin/settings/TwoStepSettings.tsx`, `pages/admin/AdminLogin.tsx` |
| The password before money changes | `backend/middleware/recentPassword.ts`, locked routes in `routes/adminRoutes.ts`; `frontend/src/components/admin/PasswordPrompt.tsx` |
| Limits on guessing | `backend/middleware/rateLimit.ts` |
| What administrators may do | `backend/middleware/platformAuth.ts` |

Tests: `backend/tests/two-step.test.ts`, `money-password.test.ts`, `sessions.test.ts`, `security-hardening.test.ts`, `admin-login-path.test.ts`, `password-reset.test.ts`.
