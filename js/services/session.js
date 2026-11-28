import { load, remove, save } from './storage.js';

const KEY = 'user';

export const ROLES = Object.freeze(['Student', 'Teacher / Assistant', 'Professor', 'Staff', 'Admin']);

// Used until someone logs in, so the app is usable immediately in the demo.
export const DEMO_USER = Object.freeze({
  id: 'demo-user',
  name: 'Demo Student',
  email: 'demo.student@edu.aau.at',
  role: 'Student',
  isDemo: true,
});

export function getCurrentUser() {
  return load(KEY) ?? DEMO_USER;
}

// Accepts .edu domains and AAU addresses (e.g. @aau.at, @edu.aau.at).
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

export function signIn({ email, role }) {
  const normalized = email.trim().toLowerCase();
  const user = { id: normalized, email: normalized, name: nameFromEmail(normalized), role, isDemo: false };
  save(KEY, user);
  return user;
}

export function signOut() {
  remove(KEY);
}
