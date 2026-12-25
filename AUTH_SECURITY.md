# Sign-in security

How GreenFarm knows who somebody is. No passwords, keys or private addresses are written here, and none may be added.

## How a sign-in works

- Customers and sellers, administrators, and riders each have their own sign-in, cookie and signing key. One never works for another.
- The server sets the cookie. It is **HTTP-only** (JavaScript can't read it), **Secure** (HTTPS only) and **SameSite=Lax**, and it goes to `/api` only.
- The cookie holds a signed token. Every request is also checked against a `Session` record, which keeps only a hash of the
  token's ID. Deleting that record signs the person out at once.
- Signing in again in the same browser ends the sign-in it held before, 10 seconds later. Other devices, and the other
  kinds of account in that browser, stay signed in.
- Customers and riders stay signed in for 7 days, administrators for 24 hours at most.
- An administrator is also signed out after **an hour without using the dashboard**: no click, key, scroll, touch or
  mouse movement, and no return to the tab. The dashboard's own refreshes every few seconds don't count: only requests
  sent within a minute of real use carry `X-GreenFarm-Active` (`frontend/src/frontApisRoute/activity.ts`).
- There are **no refresh tokens**: every request already asks the server, so a second token would only be one more thing to steal.
- Nothing about a sign-in is kept in `localStorage`, `sessionStorage` or the app's offline cache.

## The second step for administrators

After the password, a 6-digit code from an app on the phone, turned on under Settings → Security → Second sign-in step.

**Required on the live site** for the super admin and for every administrator with a money, seller or customer duty
(`finance:write`, `vendors:manage` or `customers:write`). Until it is on, they are kept on Settings → Security and the
server refuses every other management page ("Turn on the second sign-in step first"). Staff with other duties only may
turn it on if they want. A development computer and the tests don't require it unless they ask (`requireAdminTwoStep`
in `backend/app.ts`); there is no setting that switches it off on the live site.

**For now, the Super Admin may wait (2026-12-25, the owner's choice).** With `SUPER_ADMIN_TWO_STEP=later` on Vercel, only
the Super Admin opens the dashboard without the step; staff with the duties above still need it. The Vercel logs say so
at every start. Turn the step on under Settings → Security, then delete the setting (LAUNCH_CHECKLIST.md).

| If you | Then |
|---|---|
| Lose your phone | Sign in with a **backup code**. Each works once. Then turn the step off and on again with the new phone. |
| Lose the phone and the backup codes (super admin) | Change `ADMIN_PSD` in Vercel and redeploy. You sign in with the new password and no code, and the bell and your email say the step was switched off. Then turn it on again with the new phone: until then only Settings → Security opens. |
| Lose both (another administrator) | The super admin gives them a temporary password, which also turns the step off. After choosing a new password they turn it on again. |
| Change `JWT_SECRET_KEY` | Administrators are signed out and their second step is off: turn it on again. Customers and riders are signed out too, unless they have their own key (`JWT_CUSTOMER_SECRET`, `JWT_PARTNER_SECRET`). |

- The phone's secret is stored encrypted and the backup codes as hashes, so a copy of the database can't sign anybody in.
- A code works once. Five wrong passwords or codes from one place pause the sign-in for up to 15 minutes.
- Turning it on signs out that administrator's other sessions. Turning it on or off, or using a backup code, puts a notice in the bell.
- Turning it off is still allowed where it is required, to move to a new phone; the dashboard closes until it is on again.
- **Whoever can open the Vercel project can turn it off.** Turn on two-step sign-in for Vercel, GitHub and your email too.

## The password again before money changes

An administrator stays signed in all day. So that somebody at an unlocked computer can't move money, these need the
password typed **within the last 10 minutes** (signing in counts), in that same browser:

- everything saved under Finance: percentages, tax and money settings, paying sellers, corrections, refunds, brand payments;
- GreenFarm's mobile money number and the riders' cash limit;
- the main delivery fee: on or off, the pricing method, the standard fee, the distance prices and free delivery;
- creating or changing administrators, and changing who belongs to a seller's team, as both lead to money.

The server refuses the request before doing anything and the website shows a password box, then sends the same request
again. Not locked: counting riders' cash and checking mobile money at the door (done all day), and prices of boosts, adverts and
delivery. **To lock another action, add `requireRecentPassword` to its route**; no screen has to change.

## Changing and resetting a password

| Who | Change it while signed in | Forgotten |
|---|---|---|
| Customers and sellers | Account → Security | "Forgot password" on the sign-in page |
| Riders | Profile → Password | "Reset it" on the rider sign-in page |
| Administrators | Settings → Security | No email reset. The super admin gives a temporary password, or changes `ADMIN_PSD` in Vercel for their own. |

- Changing asks for the current password first and signs out every other phone and computer.
- A reset link is sent by email, works once and stops after 15 minutes. Only its hash is stored. Using it signs out everywhere.
- The answer is the same whether or not the email has an account, so the form can't be used to find out who does.
- Somebody who shops and delivers with one email has two accounts; a link for one never changes the other.
- A rider who is suspended or hasn't activated their account gets no link.

## Sign out everywhere

For a lost phone, or a computer somebody forgot to sign out of. One button ends every sign-in of **your own** account,
the browser you press it in included. It also stops phone notifications there: they are sent to a device whether or not
anybody is signed in, so signing out alone would leave a lost phone showing them.

| Who | Where |
|---|---|
| Customers and sellers | Account → Security |
| Riders | Profile, under the password |
| Administrators | Settings → Security |
| The super admin, for another administrator | Administrators → Sign out |

It asks for no password, as it only takes access away. If somebody may **know** your password, change it first.

## The alert when an administrator signs in

Every finished sign-in to a management account puts a notice in the bell (and on the phone, where push is on) with the
kind of browser, such as "Chrome on Windows". The super admin hears about everybody; other administrators only about
their own account.

- The browser says what it is, and can lie. The notice shows *that* somebody signed in, not proof of the device.
- It is one of the "Important system alerts", which each administrator can turn off for their own bell.
- No address or location is recorded.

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
| Password reset by email | `backend/services/passwordReset.ts`, `controllers/passwordResetController.ts`; `frontend/src/utils/resetAccounts.ts`, `pages/ForgotPassword.tsx`, `pages/ResetPassword.tsx` |
| Sign out everywhere | `signOutEverywhere` in `backend/middleware/auth.ts`; `SignOutEverywhere.tsx` in `frontend/src/components/settings`, `pages/delivery/profile` and `pages/admin/settings` |
| The admin sign-in alert | `notifyAdminSignIn` in `backend/services/notifications.ts`, `services/deviceLabel.ts` |
| Limits on guessing | `backend/middleware/rateLimit.ts` |
| What administrators may do | `backend/middleware/platformAuth.ts` |

Tests: `backend/tests/two-step.test.ts`, `require-two-step.test.ts`, `money-password.test.ts`, `sessions.test.ts`, `replaced-session.test.ts`, `security-hardening.test.ts`, `admin-login-path.test.ts`, `password-reset.test.ts`, `rider-password.test.ts`,
`sign-out-everywhere.test.ts`.
