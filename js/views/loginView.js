import { showToast } from '../components/toast.js';
import { notifyLive } from '../services/live.js';
import { reassignReservations } from '../services/reservations.js';
import { DEMO_USER, ROLES, getCurrentUser, isUniversityEmail, signIn, signOut } from '../services/session.js';
import { createViewRoot, esc } from '../utils/dom.js';

const CODE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;

function randomCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function renderLoginView(container) {
  const root = createViewRoot(container, 'view view-login');
  // step: 'email' | 'code'
  const state = { step: 'email', email: '', role: ROLES[0], code: null, expiresAt: 0, attempts: 0, error: '' };

  function render() {
    const user = getCurrentUser();

    if (!user.isDemo) {
      root.innerHTML = `
        <div class="page-header"><div><h1>Account</h1></div></div>
        <section class="card auth-card">
          <dl class="info-grid info-grid--compact">
            <div class="info-wide"><dt>Name</dt><dd>${esc(user.name)}</dd></div>
            <div class="info-wide"><dt>Email</dt><dd>${esc(user.email)}</dd></div>
            <div class="info-wide"><dt>Role</dt><dd>${esc(user.role)}</dd></div>
          </dl>
          <div class="form-actions section">
            <a class="btn" href="#/reservations">My bookings</a>
            <button type="button" class="btn btn--ghost" data-sign-out>Log out</button>
          </div>
        </section>`;
      return;
    }

    const error = state.error ? `<p class="form-error" role="alert">${esc(state.error)}</p>` : '';

    if (state.step === 'email') {
      root.innerHTML = `
        <div class="page-header">
          <div>
            <h1>Log in</h1>
            <p class="muted">For students, teachers, professors and staff.</p>
          </div>
        </div>
        <section class="card auth-card">
          <form data-email-form novalidate>
            <label class="field">
              <span class="field-label">University email</span>
              <input name="email" type="email" required autocomplete="email" placeholder="firstname.lastname@edu.aau.at" value="${esc(state.email)}">
            </label>
            <label class="field">
              <span class="field-label">I am a</span>
              <select name="role">
                ${ROLES.map((r) => `<option${r === state.role ? ' selected' : ''}>${esc(r)}</option>`).join('')}
              </select>
            </label>
            ${error}
            <button class="btn btn--block" type="submit">Send login code</button>
          </form>
        </section>`;
      root.querySelector('input[name="email"]').focus();
      return;
    }

    root.innerHTML = `
      <div class="page-header">
        <div>
          <h1>Check your email</h1>
          <p class="muted">We sent a 6-digit code to <strong>${esc(state.email)}</strong>.</p>
        </div>
      </div>
      <section class="card auth-card">
        <div class="notice" role="note">
          <strong>Demo:</strong><span>Emails are simulated. Your code is <strong>${state.code}</strong>.</span>
        </div>
        <form data-code-form novalidate class="section">
          <label class="field">
            <span class="field-label">Login code</span>
            <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required placeholder="123456" class="code-input">
          </label>
          ${error}
          <button class="btn btn--block" type="submit">Log in</button>
        </form>
        <div class="form-actions section">
          <button type="button" class="link-button" data-resend>Send a new code</button>
          <button type="button" class="link-button" data-change-email>Use another email</button>
        </div>
      </section>`;
    root.querySelector('input[name="code"]').focus();
  }

  function sendCode() {
    state.code = randomCode();
    state.expiresAt = Date.now() + CODE_TTL_MS;
    state.attempts = 0;
    state.step = 'code';
    state.error = '';
  }

  root.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;

    if (form.matches('[data-email-form]')) {
      state.email = form.elements.namedItem('email').value.trim();
      state.role = form.elements.namedItem('role').value;
      if (!isUniversityEmail(state.email)) {
        state.error = 'Please use your university email (ending in .edu or aau.at).';
      } else {
        sendCode();
      }
      render();
      return;
    }

    if (form.matches('[data-code-form]')) {
      const code = form.elements.namedItem('code').value.trim();
      state.attempts++;
      if (Date.now() > state.expiresAt) {
        state.error = 'This code has expired. Send a new one.';
      } else if (state.attempts > MAX_ATTEMPTS) {
        state.error = 'Too many attempts. Send a new code.';
      } else if (code !== state.code) {
        state.error = 'Wrong code. Please try again.';
      } else {
        const user = signIn({ email: state.email, role: state.role });
        reassignReservations(DEMO_USER.id, user.id);
        showToast(`Welcome, ${user.name.split(' ')[0]}!`, 'success');
        notifyLive();
        location.hash = '#/find';
        return;
      }
      render();
    }
  });

  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-resend]')) {
      sendCode();
      showToast('A new code was sent.');
      render();
    } else if (event.target.closest('[data-change-email]')) {
      state.step = 'email';
      state.error = '';
      render();
    } else if (event.target.closest('[data-sign-out]')) {
      signOut();
      state.step = 'email';
      showToast('You are logged out.');
      notifyLive();
      render();
    }
  });

  render();
  return null;
}
