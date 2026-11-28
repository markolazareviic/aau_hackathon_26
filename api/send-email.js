/*
 * POST /api/send-email  (Vercel serverless function)
 * Body: { toEmail, toName, subject, htmlContent }
 * Header: Authorization: Bearer <Supabase access token of the logged-in user>
 *
 * Sends one email through Brevo (https://api.brevo.com/v3/smtp/email) from the verified sender
 * "UniSpaces AAU <aau.unispaces@gmail.com>", using the BREVO_API_KEY environment variable.
 *
 * Security: this must not be an open relay for the Brevo account. The caller has to be logged in
 * (the token is checked with Supabase) and can only email their OWN address. Demo/anonymous
 * accounts have no email and are refused.
 */

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const SENDER = { name: 'UniSpaces AAU', email: 'aau.unispaces@gmail.com' };

// Read from the environment only (Vercel → Settings → Environment Variables; locally .env).
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;

const MAX_SUBJECT = 200;
const MAX_HTML = 50_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function send(res, status, body) {
  res.status(status).json(body);
}

// Who is calling? Returns the Supabase user (or null) for the bearer token.
async function getUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return response.json();
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { error: 'Method not allowed. Use POST.' });
  }

  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) return send(res, 500, { error: 'BREVO_API_KEY is not set on the server.' });
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return send(res, 500, { error: 'SUPABASE_URL and SUPABASE_ANON_KEY must be set on the server.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return send(res, 400, { error: 'Body must be JSON.' });
    }
  }
  const { toEmail, toName, subject, htmlContent } = body || {};

  if (typeof toEmail !== 'string' || !EMAIL_RE.test(toEmail)) return send(res, 400, { error: 'A valid toEmail is required.' });
  if (typeof subject !== 'string' || !subject.trim() || subject.length > MAX_SUBJECT) {
    return send(res, 400, { error: `subject is required (max ${MAX_SUBJECT} characters).` });
  }
  if (typeof htmlContent !== 'string' || !htmlContent.trim() || htmlContent.length > MAX_HTML) {
    return send(res, 400, { error: 'htmlContent is required (max 50 000 characters).' });
  }

  let user;
  try {
    user = await getUser(req);
  } catch {
    return send(res, 502, { error: 'Could not verify the login.' });
  }
  if (!user || !user.email) return send(res, 401, { error: 'Please log in with your university email.' });
  if (user.email.toLowerCase() !== toEmail.trim().toLowerCase()) {
    return send(res, 403, { error: 'You can only send notifications to your own email address.' });
  }

  try {
    const response = await fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: SENDER,
        to: [{ email: toEmail.trim(), ...(typeof toName === 'string' && toName.trim() ? { name: toName.trim().slice(0, 100) } : {}) }],
        subject: subject.trim(),
        htmlContent,
      }),
    });
    const data = await response.json().catch(() => ({}));
    return send(res, response.ok ? 200 : response.status, response.ok ? { ok: true, ...data } : { ok: false, error: data.message || 'Brevo refused the email.', details: data });
  } catch {
    return send(res, 502, { ok: false, error: 'Could not reach Brevo.' });
  }
};
