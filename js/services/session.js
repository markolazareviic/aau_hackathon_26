/*
 * Login with Supabase Auth.
 *  - University users get an email with a login link (Supabase's default template). Clicking it
 *    opens the app and logs them in. If the email template also contains {{ .Token }} (needs
 *    custom SMTP), the 6-digit code from the email works too.
 *  - Demo: an anonymous Supabase account, so judges can try the app without an inbox.
 * The session is kept by supabase-js (localStorage) and survives reloads. getCurrentUser() stays
 * synchronous for the rest of the app; it is filled once by initSession() before the first render.
 */
import { supabase } from '../../supabase.js';
import { notifyLive } from './live.js';
import { load, remove, save } from './storage.js';

/** Nobody logged in. `isDemo` keeps its old meaning in the app: "not logged in". */
export const GUEST = Object.freeze({ id: 'guest', name: 'Guest', email: '', isDemo: true, isAnonymous: false });

let current = GUEST;

// Where to continue after the email link: { email, next }.
const PENDING_KEY = 'pendingLogin';

// Accepts .edu domains and AAU addresses (e.g. @aau.at, @edu.aau.at). The database checks the same.
export function isUniversityEmail(email) {
  return /^[^\s@]+@([a-z0-9-]+\.)*(edu|aau\.at)$/i.test(email.trim());
}

function nameFromEmail(email) {
  return email
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function toUser(authUser) {
  if (!authUser) return GUEST;
  const meta = authUser.user_metadata ?? {};
  const anonymous = Boolean(authUser.is_anonymous);
  return {
    id: authUser.id,
    email: authUser.email ?? '',
    name: meta.name || (anonymous ? 'Demo Student' : nameFromEmail(authUser.email ?? 'User')),
    isDemo: false,
    isAnonymous: anonymous,
  };
}

function setCurrent(user) {
  const changed = user.id !== current.id || user.name !== current.name;
  current = user;
  if (changed) notifyLive();
}

/**
 * Restores the login. Returns where to go next:
 *  { next } after coming back from the email link, { error } if the link was invalid/expired.
 */
export async function initSession() {
  remove('user'); // login of the old simulated version
  // An expired or used link comes back as "#error=…&error_description=…".
  const hash = new URLSearchParams(location.hash.replace(/^#\/?/, ''));
  const linkError = hash.get('error_description') || hash.get('error');
  const pending = load(PENDING_KEY);

  try {
    // Waits for supabase-js to read a session from the link (it also clears the tokens from the URL).
    const { data } = await supabase.auth.getSession();
    current = toUser(data.session?.user);
  } catch (error) {
    console.warn('[session] could not restore login:', error.message ?? error);
  }

  // Login/logout in another tab, token refresh, session expiry. No Supabase calls inside the callback.
  supabase.auth.onAuthStateChange((_event, session) => setCurrent(toUser(session?.user)));

  if (linkError) {
    history.replaceState(history.state, '', `${location.pathname}${location.search}`);
    return { error: 'This login link has expired or was already used. Please request a new one.' };
  }
  if (!current.isDemo && pending) {
    remove(PENDING_KEY);
    return { next: pending.next || '/map' };
  }
  return {};
}

export function getCurrentUser() {
  return current;
}

// Turns Supabase errors into messages people understand.
function friendly(error) {
  const text = `${error?.message ?? ''}`.toLowerCase();
  if (error?.status === 429 || text.includes('rate limit') || text.includes('security purposes')) {
    return 'Too many codes requested. Please wait a minute and try again.';
  }
  if (text.includes('expired') || text.includes('invalid') || text.includes('token')) {
    return 'That code is wrong or has expired. Check your email or send a new one.';
  }
  if (text.includes('not authorized') || text.includes('smtp') || text.includes('sending')) {
    return 'We could not send an email to this address right now. Use the demo account or try again later.';
  }
  if (text.includes('anonymous')) {
    return 'The demo account is not enabled yet (Supabase → Authentication → Anonymous sign-ins).';
  }
  if (text.includes('fetch') || text.includes('network')) {
    return 'No connection to the server. Check your internet and try again.';
  }
  return error?.message || 'Something went wrong. Please try again.';
}

/** Emails a login link (and code, if the template has one). Creates the account on first login. */
export async function sendLoginEmail(email, next = '/map') {
  const normalized = email.trim().toLowerCase();
  if (!isUniversityEmail(normalized)) throw new Error('Please use your university email (ending in .edu or aau.at).');
  save(PENDING_KEY, { email: normalized, next });
  const { error } = await supabase.auth.signInWithOtp({
    email: normalized,
    options: {
      shouldCreateUser: true,
      data: { name: nameFromEmail(normalized) },
      // The link brings people back to this app (must be listed under Redirect URLs in Supabase).
      emailRedirectTo: `${location.origin}${location.pathname}`,
    },
  });
  if (error) throw new Error(friendly(error));
}

/** Checks the code with Supabase; on success the user is logged in. */
export async function verifyLoginCode(email, code) {
  const { data, error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code, type: 'email' });
  if (error) throw new Error(friendly(error));
  remove(PENDING_KEY);
  setCurrent(toUser(data.user));
  return current;
}

/** Anonymous demo account (no email). Needs "Anonymous sign-ins" enabled in Supabase. */
export async function signInDemo() {
  const { data, error } = await supabase.auth.signInAnonymously({
    options: { data: { name: 'Demo Student' } },
  });
  if (error) throw new Error(friendly(error));
  setCurrent(toUser(data.user));
  return current;
}

export async function signOut() {
  await supabase.auth.signOut();
  setCurrent(GUEST);
}
