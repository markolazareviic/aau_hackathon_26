import { LOGIN } from '../config.js';
import { showToast } from '../components/toast.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import { getCurrentUser, isUniversityEmail, sendLoginEmail, signInDemo, signOut, verifyLoginCode } from '../services/session.js';
import { createViewRoot, esc } from '../utils/dom.js';

const RESEND_AFTER_S = 60; // Supabase allows one email per address per minute

// Only what the app really does (see services/reservations.js, liveSensor.js, emailAlerts.js).
const FEATURES = [
  ['Find a free room in seconds', 'See real-time availability across campus before you even walk over.'],
  ['The room knows you are there', 'Smart room hardware detects your presence.'],
  ['No-shows give the room back', 'Nobody arrives? The room gets freed up for other students.'],
];

// Decorative background: soft colour blobs drifting slowly behind a faint dot grid (CSS only).
const AURORA = '<div class="auth-aurora"><i></i><i></i><i></i><i></i><i></i></div>';

function brandPanel() {
  return `
    <aside class="auth-hero" aria-hidden="true">
      ${AURORA}
      <div class="auth-logo">
        <span class="auth-logo-mark"><i></i><i></i><i></i><i></i></span>
        UniSpaces
      </div>
      <div class="auth-hero-body">
        <h2><span class="hero-accent">Zero</span> wasted study space on campus.</h2>
        <ul class="auth-features">
          ${FEATURES.map(([title, text]) => `<li><strong>${title}</strong><span>${text}</span></li>`).join('')}
        </ul>
      </div>
      <p class="auth-hero-foot">Alpen-Adria-Universität Klagenfurt</p>
    </aside>`;
}

export function renderLoginView(container, { query } = {}) {
  const root = createViewRoot(container, 'view view-login');
  // step: 'email' | 'code'
  // step: 'email' | 'sent'
  const state = { step: 'email', email: '', error: query?.error ?? '', busy: false, sentAt: 0, digits: [] };
  const next = query?.next && query.next.startsWith('/') && !query.next.startsWith('/login') ? query.next : '/map';
  let timer = null;

  // Runs once: notifyLive() below also triggers this view's own live listener, which would call
  // finishLogin again and again (stack overflow, page stuck on "Checking…").
  let finished = false;
  function finishLogin() {
    if (finished) return;
    finished = true;
    notifyLive();
    // Success: the code boxes turn green, then the login screen glides away into the app.
    root.querySelector('.otp')?.classList.add('is-success');
    root.querySelector('.auth-shell')?.classList.add('is-leaving');
    setTimeout(() => {
      location.hash = `#${next}`;
      showToast('Welcome!', 'success');
    }, motionMs(650));
  }

  // ----- Smooth step changes (email <-> code) -----
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motionMs = (ms) => (reducedMotion() ? 0 : ms);
  let enterDirection = null; // 'forward' | 'back': the next render slides the panel in from that side

  /** Slides the current step out; resolves when it is gone. */
  function leaveStep(direction) {
    const inner = root.querySelector('.auth-panel-inner');
    if (!inner || reducedMotion()) return Promise.resolve();
    inner.classList.remove('is-step-in', 'is-step-in-back'); // otherwise the old "in" animation wins
    inner.classList.add(direction === 'back' ? 'is-step-out-back' : 'is-step-out');
    enterDirection = direction;
    return new Promise((resolve) => setTimeout(resolve, 220));
  }

  function secondsUntilResend() {
    return Math.max(0, RESEND_AFTER_S - Math.floor((Date.now() - state.sentAt) / 1000));
  }

  function render() {
    const user = getCurrentUser();
    document.body.classList.toggle('is-auth', user.isDemo);

    if (!user.isDemo) {
      root.innerHTML = `
        <div class="page-header"><div><h1>Account</h1></div></div>
        <section class="card auth-account">
          <div class="auth-account-head">
            <span class="avatar">${esc(user.name.charAt(0))}</span>
            <div><strong>${esc(user.name)}</strong><div class="muted">${user.isAnonymous ? 'Demo account' : esc(user.email)}</div></div>
          </div>
          <dl class="info-grid info-grid--compact">
            <div class="info-wide"><dt>Email</dt><dd>${user.isAnonymous ? 'No email – demo account' : esc(user.email)}</dd></div>
          </dl>
          <div class="form-actions section">
            <a class="btn" href="#/reservations">My bookings</a>
            <button type="button" class="btn btn--ghost" data-sign-out>Log out</button>
          </div>
        </section>`;
      return;
    }

    const error = state.error ? `<p class="form-error" role="alert">${esc(state.error)}</p>` : '';
    const disabled = state.busy ? ' disabled' : '';
    let panel;

    if (state.step === 'email') {
      panel = `
        <h1>Log in</h1>
        <p class="muted">Use your university email. We'll send you a ${LOGIN.emailCodes ? 'one-time code' : 'login link'} – no password needed.</p>
        <form data-email-form novalidate class="auth-form">
          <label class="field">
            <span class="field-label">University email</span>
            <input name="email" type="email" required autocomplete="email" placeholder="example@edu.aau.at" value="${esc(state.email)}"${disabled}>
          </label>
          ${error}
          <button class="btn btn--block btn--lg" type="submit"${disabled}>${state.busy ? 'Sending…' : LOGIN.emailCodes ? 'Send login code' : 'Email me a login link'}</button>
        </form>
        <div class="auth-divider"><span>or</span></div>
        <button type="button" class="btn btn--ghost btn--block btn--lg" data-demo${disabled}>Continue with demo account</button>`;
    } else {
      const wait = secondsUntilResend();
      const resend = `
        <button type="button" class="link-button auth-resend" data-resend${wait || state.busy ? ' disabled' : ''}>
          ${resendLabel(wait)}
        </button>`;

      panel = LOGIN.emailCodes
        ? `
          <button type="button" class="link-button auth-back" data-change-email${disabled}>← Use another email</button>
          <h1>Enter your code</h1>
          <p class="muted">We sent a ${LOGIN.codeLength}-digit code to <strong>${esc(state.email)}</strong>.
            You can also just click the link in the email.</p>
          <form data-code-form novalidate class="auth-form">
            <div class="otp${state.error ? ' has-error' : ''}" style="grid-template-columns:repeat(${LOGIN.codeLength},1fr)" role="group" aria-label="${LOGIN.codeLength}-digit login code">
              ${Array.from({ length: LOGIN.codeLength }, (_, i) => `
                <input class="otp-digit" data-digit="${i}" inputmode="numeric" pattern="[0-9]*"
                       autocomplete="${i === 0 ? 'one-time-code' : 'off'}" aria-label="Digit ${i + 1}"
                       value="${esc(state.digits[i] ?? '')}"${disabled}>`).join('')}
            </div>
            ${error}
            <button class="btn btn--block btn--lg" type="submit"${disabled}>${state.busy ? 'Checking…' : 'Log in'}</button>
          </form>
          <p class="muted auth-small">It can take a minute to arrive – check your spam folder too.</p>
          ${resend}`
        : `
          <button type="button" class="link-button auth-back" data-change-email${disabled}>← Use another email</button>
          <h1>Check your email</h1>
          <p class="muted">We sent a login link to <strong>${esc(state.email)}</strong>.
            Open the email and click <strong>Log In</strong>. This page continues automatically.</p>
          <p class="muted auth-small">It can take a minute to arrive – check your spam folder too.</p>
          ${error}
          ${resend}`;
    }

    const panelHtml = `
      <div class="auth-logo auth-logo--mobile">
        <span class="auth-logo-mark"><i></i><i></i><i></i><i></i></span>
        UniSpaces
      </div>
      ${panel}`;
    // Only the form side changes between renders, so the background keeps moving smoothly.
    let inner = root.querySelector('.auth-shell .auth-panel-inner');
    if (inner) {
      inner.innerHTML = panelHtml;
    } else {
      root.innerHTML = `
        <div class="auth-shell">
          ${brandPanel()}
          <section class="auth-panel">
            <div class="auth-panel-glow" aria-hidden="true">${AURORA}</div>
            <div class="auth-panel-inner">${panelHtml}</div>
          </section>
        </div>`;
      inner = root.querySelector('.auth-panel-inner');
    }
    // Only touch the animation classes when a new step slides in: swapping them otherwise would
    // restart the panel's fade-in on every render (e.g. when a button shows "Sending…").
    if (enterDirection) {
      inner.classList.remove('is-step-out', 'is-step-out-back', 'is-step-in', 'is-step-in-back');
      void inner.offsetWidth; // restart the animation
      inner.classList.add(enterDirection === 'back' ? 'is-step-in-back' : 'is-step-in');
      enterDirection = null;
    }
    if (state.busy) return;
    if (state.step === 'email') root.querySelector('input[name="email"]')?.focus();
    else focusDigit(Math.min(state.digits.filter(Boolean).length, LOGIN.codeLength - 1));
  }

  function resendLabel(wait) {
    const what = LOGIN.emailCodes ? 'code' : 'link';
    return wait ? `Send a new ${what} in ${wait}s` : `Didn't get it? Send a new ${what}`;
  }

  // ----- 6-digit code boxes: type, paste, backspace and arrows move between boxes -----
  const digitInputs = () => [...root.querySelectorAll('.otp-digit')];

  function focusDigit(i) {
    const input = digitInputs()[i];
    input?.focus();
    input?.select();
  }

  function readDigits() {
    state.digits = digitInputs().map((input) => input.value);
    return state.digits.join('');
  }

  function fillDigits(text, from = 0) {
    const inputs = digitInputs();
    const chars = text.replace(/\D/g, '').split('');
    chars.slice(0, inputs.length - from).forEach((c, k) => { inputs[from + k].value = c; });
    const code = readDigits();
    focusDigit(Math.min(from + chars.length, inputs.length - 1));
    if (code.length === LOGIN.codeLength) submitCode(code);
  }

  function submitCode(code) {
    if (state.busy) return;
    if (!new RegExp(`^\\d{${LOGIN.codeLength}}$`).test(code)) {
      state.error = `Enter the ${LOGIN.codeLength}-digit code from the email.`;
      render();
      return;
    }
    run(async () => {
      try {
        finishLogin(await verifyLoginCode(state.email, code));
      } catch (error) {
        state.digits = [];
        throw error;
      }
    });
  }

  root.addEventListener('input', (event) => {
    const input = event.target.closest('.otp-digit');
    if (!input) return;
    const i = Number(input.dataset.digit);
    const typed = input.value.replace(/\D/g, '');
    if (typed.length >= LOGIN.codeLength) return fillDigits(typed, 0); // browser autofill of the whole code
    const value = typed.slice(-1); // typing over a filled box keeps the new digit
    input.value = value;
    if (state.error) {
      state.error = '';
      root.querySelector('.form-error')?.remove();
      root.querySelector('.otp')?.classList.remove('has-error');
    }
    const code = readDigits();
    if (value && i < LOGIN.codeLength - 1) focusDigit(i + 1);
    if (code.length === LOGIN.codeLength) submitCode(code);
  });

  root.addEventListener('keydown', (event) => {
    const input = event.target.closest('.otp-digit');
    if (!input) return;
    const i = Number(input.dataset.digit);
    if (event.key === 'Backspace' && !input.value && i > 0) {
      event.preventDefault();
      digitInputs()[i - 1].value = '';
      readDigits();
      focusDigit(i - 1);
    } else if (event.key === 'ArrowLeft' && i > 0) {
      event.preventDefault();
      focusDigit(i - 1);
    } else if (event.key === 'ArrowRight' && i < LOGIN.codeLength - 1) {
      event.preventDefault();
      focusDigit(i + 1);
    }
  });

  root.addEventListener('paste', (event) => {
    const input = event.target.closest('.otp-digit');
    if (!input) return;
    event.preventDefault();
    fillDigits(event.clipboardData?.getData('text') ?? '', 0);
  });

  // Only the resend countdown needs ticking; it updates the button text in place.
  function startResendTimer() {
    clearInterval(timer);
    timer = setInterval(() => {
      const button = root.querySelector('[data-resend]');
      if (!button) return clearInterval(timer);
      const wait = secondsUntilResend();
      button.disabled = wait > 0 || state.busy;
      button.textContent = resendLabel(wait);
      if (!wait) clearInterval(timer);
    }, 1000);
  }

  async function run(task) {
    state.busy = true;
    state.error = '';
    render();
    try {
      await task();
    } catch (error) {
      state.error = error.message;
    } finally {
      state.busy = false;
      if (getCurrentUser().isDemo) render();
    }
  }

  async function sendCode() {
    await sendLoginEmail(state.email, next);
    if (state.step !== 'sent') await leaveStep('forward'); // email form slides out, code entry slides in
    state.step = 'sent';
    state.digits = [];
    state.sentAt = Date.now();
    startResendTimer();
  }

  root.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;

    if (form.matches('[data-email-form]')) {
      state.email = form.elements.namedItem('email').value.trim();
      if (!isUniversityEmail(state.email)) {
        state.error = 'Please use your university email (ending in .edu or aau.at).';
        render();
        return;
      }
      run(sendCode);
      return;
    }

    if (form.matches('[data-code-form]')) submitCode(readDigits());
  });

  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-demo]')) {
      run(async () => finishLogin(await signInDemo()));
    } else if (event.target.closest('[data-resend]')) {
      run(async () => {
        await sendCode();
        showToast(LOGIN.emailCodes ? 'A new code was sent.' : 'A new login link was sent.');
      });
    } else if (event.target.closest('[data-change-email]')) {
      leaveStep('back').then(() => {
        state.step = 'email';
        state.error = '';
        render();
      });
    } else if (event.target.closest('[data-sign-out]')) {
      signOut().finally(() => {
        state.step = 'email';
        showToast('You are logged out.');
        notifyLive();
        render();
      });
    }
  });

  // The link was opened in another tab: that tab logs in, and this one follows.
  const stopWatching = onLiveUpdate(() => {
    if (state.step === 'sent' && !getCurrentUser().isDemo) finishLogin(getCurrentUser());
  });

  render();
  return () => {
    stopWatching();
    clearInterval(timer);
    document.body.classList.remove('is-auth');
  };
}
