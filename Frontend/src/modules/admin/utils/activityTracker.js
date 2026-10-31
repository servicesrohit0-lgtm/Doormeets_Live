import api from '../../../services/api';

/**
 * Panel activity for the admin log (Admin Management → Activity Logs).
 *
 * For admins other than the Super Admin, records each panel page opened and each button / tab / link
 * clicked, and sends them in small batches. Only the route and the visible label of what was clicked
 * leave the browser — never what is typed into a field. Elements inside [data-no-track] are skipped.
 * Changes (create / edit / delete) are logged by the server itself, with the values before and after.
 */

const ENDPOINT = '/admin/activity-logs/ui-events';
const FLUSH_MS = 4000;
const MAX_BATCH = 25;
const CLICKABLE = [
  'button', 'a[href]', 'summary', 'label', 'select',
  '[role="button"]', '[role="tab"]', '[role="menuitem"]', '[role="switch"]', '[role="checkbox"]', '[role="option"]',
  'input[type="checkbox"]', 'input[type="radio"]', 'input[type="submit"]', 'input[type="button"]'
].join(', ');

let queue = [];
let timer = null;
let active = false;
let lastView = '';
let lastClick = { key: '', at: 0 };

const tidy = (s, max = 120) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);

const labelFor = (el) => {
  if (!el.id) return null;
  try { return document.querySelector(`label[for="${CSS.escape(el.id)}"]`); } catch { return null; }
};

// what the admin sees on the thing they clicked (never a typed value)
const labelOf = (el) => {
  if (el.closest('[data-no-track]')) return '';
  const tag = el.tagName.toLowerCase();
  const named = el.getAttribute('aria-label') || el.getAttribute('title');
  if (named) return tidy(named);
  if (tag === 'input') {
    if (el.type === 'submit' || el.type === 'button') return tidy(el.value);
    return tidy((el.closest('label') || labelFor(el))?.innerText || el.name || el.type);
  }
  if (tag === 'select') return tidy(labelFor(el)?.innerText || el.name || 'Dropdown');
  return tidy(el.innerText || el.textContent || el.getAttribute('alt') || '');
};

const send = (events, keepalive) => {
  if (!keepalive) {
    api.post(ENDPOINT, { events }).catch(() => {});
    return;
  }
  // the page is closing: a plain fetch with keepalive still reaches the server
  try {
    const token = sessionStorage.getItem('adminAccessToken') || localStorage.getItem('adminAccessToken');
    fetch(`${api.defaults.baseURL || ''}${ENDPOINT}`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ events })
    }).catch(() => {});
  } catch { /* nothing to do */ }
};

export const flushActivity = (keepalive = false) => {
  clearTimeout(timer);
  timer = null;
  while (queue.length) send(queue.splice(0, 50), keepalive);
};

const push = (event) => {
  queue.push({ ...event, at: new Date().toISOString() });
  if (queue.length >= MAX_BATCH) flushActivity();
  else if (!timer) timer = setTimeout(() => flushActivity(), FLUSH_MS);
};

/** Call on every route change. Repeats of the same page are ignored. */
export const trackView = (path) => {
  if (!active || !path || path === lastView) return;
  lastView = path;
  push({ type: 'view', path });
};

const onClick = (ev) => {
  const el = ev.target?.closest?.(CLICKABLE);
  if (!el) return;
  const label = labelOf(el);
  if (!label) return;
  const path = window.location.pathname;
  // clicking a <label> also clicks its input: count it once
  const key = `${path}|${label}`;
  const now = Date.now();
  if (lastClick.key === key && now - lastClick.at < 500) return;
  lastClick = { key, at: now };
  push({ type: 'click', path, label });
};
const onHidden = () => { if (document.visibilityState === 'hidden') flushActivity(true); };
const onPageHide = () => flushActivity(true);

const stopActivityTracking = () => {
  if (!active) return;
  flushActivity(true);
  active = false;
  lastView = '';
  document.removeEventListener('click', onClick, true);
  document.removeEventListener('visibilitychange', onHidden);
  window.removeEventListener('pagehide', onPageHide);
};

/** Start recording (returns the function that stops it). Safe to call more than once. */
export const startActivityTracking = () => {
  if (!active) {
    active = true;
    document.addEventListener('click', onClick, true);
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
  }
  return stopActivityTracking;
};
