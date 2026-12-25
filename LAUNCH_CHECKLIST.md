# Launch checklist: separate live and development

Until launch, the live site and the developer's computer share one database, one Cloudinary account and one email
sender, on purpose: everything is trial data. Before real customers and real money, the live site gets its own. These
steps are done by the owner in Atlas, Cloudinary, the email provider and Vercel. No password, key or private address is
written here, and none may be added.

## What already protects the shared database (config/liveDatabase.ts)

- The live site marks its database as live (one record in the `deployment` collection).
- A local server refuses to start on that database unless `backend/.env` says `ALLOW_LIVE_DATABASE=yes`. With it, the
  server warns at start, and new customers there still need the emailed code.
- Helper scripts in `backend/scripts` change that database only when the command also says `--live-database`.
- The live site writes a warning to its Vercel logs when its database user may do more than read and write its own database.

## At launch

1. **New database for the live site.** Create a new Atlas cluster (or at least a new database) for production.
2. **A restricted database user.** In Atlas, Database Access: a new user with the built-in role **readWrite** on the
   production database only. Not "Atlas admin", not "Read and write to any database". Use a long generated password.
3. **Network access.** Allow the addresses Vercel needs. Remove this computer's address from the production cluster's list.
4. **Vercel settings.** Replace `MONGODB_URI` and `MONGODB_DB_NAME` with the new ones, for Production only. Also new:
   `JWT_SECRET_KEY` (and any `JWT_*_SECRET`), `ADMIN_PSD`, `ADMIN_LOGIN_PATH`, the `CLOUD_*` settings, the email settings
   (`SMTP_*`, `EMAIL_FROM`) and the Paystack live key and webhook. Then redeploy.
5. **This computer.** `backend/.env` points at a separate development database (it can stay on the old trial cluster),
   with its own user. Remove `ALLOW_LIVE_DATABASE`. The production password is never stored on this computer.
6. **Move the shop.** Copy only categories, products and settings to the new database. Upload product pictures to the
   new Cloudinary before the old account is closed.
7. **Check.**
   - The Vercel logs show no "The database user can do more than GreenFarm needs" warning.
   - Starting the local server says nothing about the live site's database.
   - In Atlas, the production user is only used from Vercel.
8. **Turn on the second sign-in step again.** The new `ADMIN_PSD` and `JWT_SECRET_KEY` switch it off (AUTH_SECURITY.md).
   Until it is on, only Settings → Security opens. Then delete `SUPER_ADMIN_TWO_STEP` from Vercel if it is still there:
   it lets the Super Admin in without the step.
