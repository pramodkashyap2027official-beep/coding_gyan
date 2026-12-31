# Coding Gyan — Full-stack learning platform

## Features
- Student registration/login/logout with bcrypt password hashes and HTTP-only JWT cookies.
- SQLite users, courses, enrollments, quiz attempts, lessons, assignments, community, certificates and payment records.
- Timed sample quizzes with saved history.
- JavaScript isolated browser runner; Python via Pyodide; C, C++ and Java through Judge0 API proxy.
- Razorpay Standard Checkout with server-created orders, HMAC signature verification and payment webhook.
- Admin course create/edit/delete, lesson publishing, user role management; teachers can publish assignments/announcements and add lessons.
- Rate limiting, Helmet, input limits and parameterized SQL.

## Run locally
1. Install Node.js 20+.
2. Extract this folder and run `npm install`.
3. Copy `.env.example` to `.env`. Set a strong `JWT_SECRET` (32+ characters).
4. Set `ADMIN_EMAIL` to the email you will use for the first admin account. Register using that email; it will receive the admin role. If the user already exists, restart after setting `ADMIN_EMAIL` to promote that exact account.
5. Run `npm start` (or use `start-windows.bat` / `start-linux-macos.sh`).
6. Open `http://localhost:3000`. Do not open `public/index.html` directly.

SQLite data is stored in `data/coding-gyan.sqlite`. A local JWT key is generated automatically in development if not supplied.

## Compiler setup
C/C++/Java compilation uses Judge0. For development the default endpoint is `https://ce.judge0.com`; it is a shared public service, intended for testing and not a production uptime guarantee. Configure `JUDGE0_URL` to a private/self-hosted Judge0 CE or managed endpoint for production. If using Judge0 through RapidAPI, also set `JUDGE0_API_KEY` and `JUDGE0_HOST`. The server proxy applies source/input size limits, runtime/memory caps, response limits and a per-minute rate limit. Never execute untrusted code directly on the web application server.

## Razorpay setup
1. Create a Razorpay account and enable Test Mode.
2. Put `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in server `.env`; never expose the secret in frontend code.
3. Configure webhook URL `https://YOUR-DOMAIN/api/payments/webhook` in Razorpay Dashboard and subscribe to `payment.captured`.
4. Test a checkout in Test Mode. Switch to Live keys only after account/KYC approval and successful end-to-end testing.
5. Paid enrollment is only granted after server-side signature verification or a verified captured-payment webhook. Free courses use the normal Enroll action.

## Admin and teacher management
- Admin access is bootstrapped only for the exact `ADMIN_EMAIL` value. Public signup otherwise creates students.
- Admin can create, edit and delete courses, add lessons, and change users between student/teacher/admin roles.
- Teachers can publish assignments and announcements and add lessons. Protected routes enforce roles on the server.

## Before production launch
- Use HTTPS and production secrets; use private Judge0 with resource isolation and monitoring.
- Complete Razorpay live-mode onboarding and test refunds, failed payments, duplicate webhooks and reconciliation.
- Add email verification, password reset, CSRF protections appropriate to deployment, audit logs, backups, privacy/terms/refund pages, and automated end-to-end tests.
- Add real video storage/streaming and upload management. Certificate PDF generation and complete course lesson progression are not yet implemented.
- npm dependency installation and live third-party payment/compiler transactions must be completed in your deployment environment; this workspace could not finish dependency installation because the package registry request timed out.


## Free course completion certificates

- Students receive a free certificate automatically after marking **every published lesson** in an enrolled course complete.
- The student dashboard shows lesson-by-lesson progress; the Certificates page lists issued certificates.
- `View / Save PDF` opens a print-ready certificate. In the browser print dialog, choose **Save as PDF**.
- Each certificate has a unique ID and QR code that opens `/verify/:certificateId`. Verification is public and shows whether the record is valid or revoked.
- Admins can review the certificate registry in **Teacher / Admin → Certificate registry** and revoke an incorrect certificate.
- A course must have at least one published lesson before it can issue a certificate. Add lessons from the Teacher / Admin workspace. The certificate is a private Coding Gyan course completion record, not a government or university-accredited qualification.
- Set `PUBLIC_BASE_URL` to the public HTTPS site URL in production so QR codes point to the correct domain. The certificate print page loads its QR generator from a CDN, so the browser needs internet access when opening that page.

## Latest platform improvements
- Added installable PWA metadata and a lightweight service worker for the app shell. API responses are deliberately not cached.
- Assignment page now shows a student's previous submission and allows updating it; guests are prompted to sign in before submitting.
- Free course enrollment refreshes the learning dashboard after success.
- Added a Render deployment blueprint with persistent storage for the SQLite database.

## Deploying the full-stack app
The existing Netlify URL is a static-site host. This project uses Express and SQLite; deploying only `public/index.html` to Netlify does not run the API, authentication, database, compiler proxy or certificate endpoints. Deploy this project as a Node web service (the included `render.yaml` is a starting point), attach persistent storage, set `PUBLIC_BASE_URL` to the final HTTPS URL, and configure `ADMIN_EMAIL`. Then register with that email to bootstrap the admin account. Keep API secrets only in the hosting provider's environment settings. The current app is same-origin, so the simplest deployment is to serve both the frontend and API from the Node service.

## Verification performed for this update
- `node --check server.js` passed.
- Browser JavaScript extracted from `public/index.html` passed `node --check`.
- Project file and manifest JSON checks passed.
- A full live integration run could not be completed in this workspace: dependency installation timed out, and no production database, Razorpay account keys, OpenAI key or dedicated Judge0 service was available. Treat payments, AI chat and external compiler execution as requiring provider configuration and end-to-end testing before public launch.


## Learner profile and registration update

New registrations collect full name, email, password, gender (including “Prefer not to say”), city, date of birth and mobile number. Education level, institution and learning goal are optional. Existing databases are upgraded automatically with additive SQLite columns; existing accounts are retained and can complete/update their profile from My profile. Email is shown as read-only in the profile editor. Personal details are not rendered in public community views.

The mobile number is collected as profile information only; SMS/OTP verification is not implemented. Email verification and password reset are also not implemented in this release.

## Registration and profile update

The account form collects full name, email, gender, city, date of birth and mobile number. Education level, institution and learning goal are optional. Registration includes a confirm-password check in the browser. Logged-in learners can edit their profile from **My profile**; email remains read-only. The registration dialog is scrollable on smaller screens so the full form and submit button remain reachable. Existing SQLite databases receive additive user-column migrations on startup.
