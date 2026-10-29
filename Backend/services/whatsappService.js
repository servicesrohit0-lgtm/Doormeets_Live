/**
 * WhatsApp messages through MBG Card / ChatHub (https://chatbot.digitalmbg.com).
 *
 * Settings (Backend/.env, never committed):
 *   WHATSAPP_API_KEY   the account API key (sent as the x-api-key header)
 *   WHATSAPP_API_BASE  default https://chatbotbe.digitalmbg.com/api
 *   WHATSAPP_ENABLED   set to "false" to switch every WhatsApp send off
 *
 * Every function resolves to { success, ... } and NEVER throws, so a WhatsApp problem can not break
 * the booking / login flow that called it. The caller decides what to do on failure (e.g. fall back to SMS).
 *
 * Outside Meta's 24-hour customer-service window only an APPROVED TEMPLATE can be sent (sendTemplate);
 * plain text / media work only after the customer has written to the business number in the last 24 hours.
 */
const BASE = (process.env.WHATSAPP_API_BASE || 'https://chatbotbe.digitalmbg.com/api').replace(/\/+$/, '');
const TIMEOUT_MS = 15000;

const isEnabled = () => !!process.env.WHATSAPP_API_KEY && String(process.env.WHATSAPP_ENABLED).toLowerCase() !== 'false';

/** "98765 43210", "+91 98765-43210", "09876543210" -> "919876543210" (Indian numbers); null if it is not a valid mobile. */
const toSenderId = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : '';
  if (!/^[6-9]\d{9}$/.test(ten)) return null;
  return `91${ten}`;
};

const call = async (method, path, body) => {
  if (!isEnabled()) return { success: false, skipped: true, error: 'WhatsApp is not configured' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { 'x-api-key': process.env.WHATSAPP_API_KEY, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    // The API answers success:true with msg "Profile not found" when the key's account has no WhatsApp number connected
    const ok = res.ok && data && data.success !== false && !/profile not found/i.test(String(data.msg || ''));
    if (!ok) {
      console.warn(`[WhatsApp] ${method} ${path} failed (${res.status}): ${(data && (data.msg || data.message)) || 'no message'}`);
    }
    return { success: !!ok, status: res.status, data, error: ok ? null : ((data && (data.msg || data.message)) || `HTTP ${res.status}`) };
  } catch (err) {
    console.warn(`[WhatsApp] ${method} ${path} error: ${err.name === 'AbortError' ? 'timed out' : err.message}`);
    return { success: false, error: err.name === 'AbortError' ? 'WhatsApp request timed out' : err.message };
  } finally {
    clearTimeout(timer);
  }
};

const withRecipient = (phone, fn) => {
  const to = toSenderId(phone);
  if (!to) return Promise.resolve({ success: false, error: 'Invalid mobile number' });
  return fn(to);
};

/** Free text (only inside the 24-hour window). */
const sendText = (phone, text) => withRecipient(phone, (to) => call('POST', '/whatsapp/send_text', { text: String(text || ''), senderId: to }));

/** Approved template. `bodyVariables` = values for {{1}}, {{2}}, ... in order. */
const sendTemplate = (phone, templateName, bodyVariables = []) => withRecipient(phone, (to) => call('POST', '/whatsapp/send_meta_templet', {
  templateName,
  to,
  variables: { body: (bodyVariables || []).map((v) => String(v ?? '')) }
}));

/** Image / video / document / audio by public URL. */
const sendMedia = (kind, phone, url, caption = '') => withRecipient(phone, (to) => {
  const path = { image: '/whatsapp/send_image', video: '/whatsapp/send_video', document: '/whatsapp/send_doc', audio: '/whatsapp/send_audio' }[kind];
  if (!path) return Promise.resolve({ success: false, error: 'Unknown media type' });
  return call('POST', path, { url, senderId: to, ...(kind === 'audio' ? {} : { caption }) });
});

/** Templates approved on the connected WhatsApp Business account. */
const listTemplates = () => call('GET', '/whatsapp/get_my_meta_templets');

module.exports = { isEnabled, toSenderId, sendText, sendTemplate, sendMedia, listTemplates };
