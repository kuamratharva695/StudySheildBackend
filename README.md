# Study Lock Backend (Node.js + Express + Prisma + PostgreSQL)

## Setup
1. Node 18+ required. `npm install` (also runs `prisma generate`).
2. MongoDB (must be a **replica set** - Prisma requirement). Choose one:
   - **Atlas (recommended):** cloud.mongodb.com > Create free cluster (M0) > Database Access: add a user + password >
     Network Access: add your server IP (or 0.0.0.0/0 for testing) > Connect > Drivers > copy the `mongodb+srv://...` string,
     add the DB name before `?` (e.g. `.../studyshield?retryWrites=true&w=majority`) and put it in `DATABASE_URL`.
   - **Local:** `docker compose up -d` (single-node replica set) and keep the default `DATABASE_URL`.
3. `.env` is pre-created from `.env.example`. Set a strong `JWT_SECRET` (server refuses to start without it).
4. `npm run dev` -> creates collections/indexes (`prisma db push`) and starts on http://localhost:3000/api
   Check: http://localhost:3000/api/health

## Connect the Flutter app
- Flutter `app_config.dart`: `USE_MOCK_API = false`
- Flutter `.env`: `API_BASE_URL=http://<PC-LAN-IP>:3000/api` (emulator: `http://10.0.2.2:3000/api`)

## Endpoints (JSON; `Authorization: Bearer <token>` except register/login/google/health)
1. **Auth:** POST /auth/register, /auth/login, /auth/google, /auth/guest {deviceId} (Skip & continue) | GET /auth/me | GET,PUT /user/profile (signup name) | PUT /user/fcm-token | DELETE /user
2. **Onboarding:** POST /onboarding/save (partial, merges: hear, exam, distraction, screenTime, phoneProblems, remember, studyGoal, schedule, studyTime, completed) | GET /onboarding
3. **Focus timer:** POST /focus/start, /focus/end | GET /focus/history, /focus/stats
4. **Strict Lock:** POST /strict-lock/on {sessionId} | POST /strict-lock/off {emergency} (403 until the timer ends; emergency allowed) | GET /strict-lock/status
5. **Blocked log:** POST /blocked-log {events:[{packageName,appName,reason,action,at}]} | GET /blocked-log?days=7 (events + per-app summary)
6. **PRO:** POST /subscription/create-order {plan:"pro_1month", gateway, phone} -> Rs.1, 30 days, `autoPay:false` | POST /subscription/verify | GET /subscription/status | POST /subscription/cancel (no auto-renew exists; PRO stays until expiry)
7. **Block apps:** GET /blocklist/catalog (Moj, Facebook, Reddit, Snapchat, YouTube) | POST /blocklist/save | GET /blocklist/get
8. **Achievements:** GET /achievements (streak, totalFocusSeconds, focusScore, milestones, todayBlocks, latestMinutes)
9. **Gift:** POST /gift/claim (idempotent) | GET /gift/status
10. **Settings:** GET,PUT /settings (strictLock, blockApps, blockNotifications, studySchedule, youtubeStudyMode, internetProtection, uninstallProtection, sound, blockSplitScreen, blockFloatingWindow). Changing Strict Lock / Uninstall Protection OFF is rejected while a strict timer runs.
11. **Milestone card:** GET /milestone/latest -> {name (signup name), minutes, focusScore}
Also: schedules (/schedule/*), rooms (/rooms/*), /leaderboard, /notifications/send.
Free-plan limits are OFF by default; set `ENFORCE_FREE_LIMITS=true` to enable them.
Note: app-level "can't be uninstalled/closed" is enforced on the phone by the Android app (Accessibility + Device Admin); the server tracks the lock window and refuses early unlock.

## Cashfree (real keys)
- `.env`: `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV` (`sandbox` for test keys, `production` for live), `PUBLIC_API_URL` (your https API URL), `MOCK_PAYMENTS=false`.
- `POST /subscription/create-order` creates the Cashfree order on THIS server (field `cashfree`: `checkoutUrl`, `returnUrl`). The secret key is never in the app.
- `/subscription/verify` asks Cashfree for the order status and enables PRO only when it is `PAID` and the amount matches.
- Create-order body: `{plan, gateway: "cashfree"|"play", phone}` (phone required for Cashfree).
- The checkout page `GET /api/cashfree/checkout` is served from your own domain: whitelist that domain in the Cashfree dashboard for live mode.

## Firebase push (FCM HTTP v1)
1. Firebase console > your project > Project settings > Service accounts > Generate new private key.
2. Save the JSON on the server and set `FIREBASE_SERVICE_ACCOUNT_PATH`, or set `FIREBASE_SERVICE_ACCOUNT_BASE64`.
3. The app registers its device token with `PUT /user/fcm-token`. `POST /notifications/send` then delivers pushes.

## Google Play Billing
Server-side receipt verification is NOT bundled; verify returns 501 unless `ALLOW_UNVERIFIED_PLAY=true` (dev only).

## Other notes
- Free plan limits enforced server-side: 3 blocked apps, 1 schedule, Strict Lock = PRO.
- Streak = consecutive days with focus (ending today/yesterday) minus emergency unlocks inside that streak.
  Day boundary uses `STREAK_TZ_OFFSET_MIN` (default 330 = IST).
- `ADMIN_EMAILS` (comma separated) may send notifications to other users.
