# Supabase setup (real login + secure database)

Do these steps once. Steps 1–3 are in the Supabase dashboard; step 4 sets up the email service
that sends the 6-digit codes; step 5 is the login email itself.

## 1. Database
SQL Editor → New query → paste [`schema.sql`](schema.sql) → **Run**.

> This deletes and recreates the app tables (bookings, found items, presence, demo clock).

## 2. Where login links may go
Authentication → **URL Configuration**
- **Site URL**: your Vercel address, e.g. `https://your-app.vercel.app`
- **Redirect URLs** → Add URL:
  - `https://your-app.vercel.app/**`
  - `http://localhost:5500/**` (or the address you use locally, e.g. `http://127.0.0.1:5500/**`)

## 3. Login settings
Authentication → **Sign In / Providers**
- **Email**: enabled. Open it and set **Email OTP Length = 6** and **Email OTP Expiration = 600**
  (10 minutes). Save.
- **Allow anonymous sign-ins**: on (powers "Continue with demo account").

## 4. Your own email service (custom SMTP)
Supabase's built-in sender only emails your Supabase team, a few times per hour, and its templates
are locked. Connect a free email service. Pick **one**:

### Option 4a – Brevo (no domain needed, easiest)
1. Sign up at brevo.com (free: 300 emails/day).
2. **Senders, domains & dedicated IPs → Senders → Add a sender**: enter the email address the codes
   should come from (e.g. your own address) and confirm the verification email Brevo sends you.
3. **SMTP & API → SMTP** tab → **Generate a new SMTP key**. Copy the key and note the **SMTP server**,
   **port** and **login** shown on that page.
4. In Supabase: Authentication → **Emails** → **SMTP Settings** → **Enable custom SMTP**:
   | Field | Value |
   |---|---|
   | Sender email | `aau.unispaces@gmail.com` (verified in Brevo) |
   | Sender name | `UniSpaces AAU` |
   | Host | `smtp-relay.brevo.com` |
   | Port | `587` |
   | Username | the SMTP login from step 3 (looks like `xxxx@smtp-brevo.com`) |
   | Password | the SMTP key from step 3 |

   Save.

Without your own domain, some codes may land in spam. Fine for a hackathon.

### Option 4b – Resend (best delivery, needs a domain you own)
1. Sign up at resend.com → **Domains → Add domain** → add the DNS records it shows at your domain
   provider → wait until the domain is **Verified**.
2. **API Keys → Create API key** (permission: sending access). Copy it.
3. In Supabase: Authentication → **Emails** → **SMTP Settings** → **Enable custom SMTP**:
   | Field | Value |
   |---|---|
   | Sender email | e.g. `login@yourdomain.com` |
   | Sender name | `UniSpaces AAU` |
   | Host | `smtp.resend.com` |
   | Port | `465` |
   | Username | `resend` |
   | Password | the API key |

   Save.

Then (either option): Authentication → **Rate Limits** → set **emails per hour** to e.g. `100`.

## 5. The login email (code)
Authentication → **Emails** → **Templates**. Do this for **Confirm signup** and for **Magic Link**:
1. **Subject**: `Your UniSpaces AAU code: {{ .Token }}`
2. **Message body**: switch to the source/HTML view, delete everything, paste the contents of
   [`email-template.html`](email-template.html).
3. **Save changes**.

Confirm signup is sent on someone's first login, Magic Link on every later one – both need the code.

## 6. Test
1. Open the app → enter your university email → **Send login code**.
2. The email arrives with a 6-digit code (and a link). Type or paste the code – it logs in by itself.
3. Log in with a second account (or the demo account) in another browser and try to cancel the
   first account's booking: it must be refused.

## Switching back to link-only
If custom SMTP is not set up, set `LOGIN.emailCodes` to `false` in `js/config.js`. The app then
asks people to click the link in Supabase's default email instead of typing a code.

## What is protected
- Everyone can **see** room status and bookings (the door screen works without login).
- Only logged-in users (verified `…aau.at` / `….edu` email, or the demo account) can write.
- You can only create, cancel or check in **your own** bookings.
- The database refuses double bookings, changing a booking's room/time/owner, and reopening a
  cancelled or released booking.
- Other people's no-shows are released by the server function `expire_no_shows()`.
- Sample bookings and the door-screen no-show demo are marked as demo data and can be changed by
  any logged-in user, so the demo keeps working. They never belong to a real person.
