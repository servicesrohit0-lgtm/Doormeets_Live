/**
 * Where the platform decides to send a WhatsApp message (the sending itself is whatsappService.js).
 * Everything here is fire-and-forget: it never delays or breaks the request that triggered it.
 *
 * .env
 *   WHATSAPP_LOGIN_TEMPLATE      template sent after a user logs in / registers (default first_launch_message)
 *   WHATSAPP_LOGIN_TEST_PHONES   TEST SWITCH. Comma-separated 10-digit numbers that receive the login message.
 *                                "*" = everybody. Empty / not set = nobody (the safe default).
 */
const whatsapp = require('./whatsappService');

const COOLDOWN_MS = 10 * 60 * 1000; // one login message per number per 10 minutes (double logins, retries)
const lastSent = new Map();

const tenDigits = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);

const allowedForLogin = (phone) => {
  const list = String(process.env.WHATSAPP_LOGIN_TEST_PHONES || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes('*')) return true;
  return list.map(tenDigits).includes(tenDigits(phone));
};

/** After a successful user login / registration. `user` needs { phone, name }. */
const notifyUserLogin = (user) => {
  try {
    if (!whatsapp.isEnabled() || !user || !user.phone) return;
    if (!allowedForLogin(user.phone)) return;
    const key = tenDigits(user.phone);
    const now = Date.now();
    if (lastSent.get(key) && now - lastSent.get(key) < COOLDOWN_MS) return;
    lastSent.set(key, now);
    if (lastSent.size > 5000) lastSent.clear();

    const template = process.env.WHATSAPP_LOGIN_TEMPLATE || 'first_launch_message';
    // first_launch_message has no variables; a template that uses {{1}} gets the customer's first name.
    const vars = template === 'first_launch_message' ? [] : [String(user.name || 'there').split(' ')[0]];
    whatsapp.sendTemplate(user.phone, template, vars)
      .then((r) => { if (!r.success) console.warn(`[WhatsApp] login message to ***${key.slice(-4)} not sent: ${r.error}`); })
      .catch(() => {});
  } catch (err) {
    console.warn('[WhatsApp] notifyUserLogin error:', err.message);
  }
};

module.exports = { notifyUserLogin };
