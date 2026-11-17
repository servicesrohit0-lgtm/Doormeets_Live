const axios = require('axios');

// BulkSMSPlans IVR "Make a call" Web API (two-party bridge). Documented in the panel under
// IVR Portal > Web API Document. Auth is api_id + api_password inside the JSON body.
const DEFAULT_MAKE_A_CALL_URL = 'https://web.bulksmsplans.com/bsp/api/ivr/makeACall';

const cleanPhone = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
};

const configured = () => Boolean(
  process.env.BULKSMSPLANS_API_ID &&
  process.env.BULKSMSPLANS_API_PASSWORD
);

/**
 * Maps who we want rung first ('agent' | 'receiver') to the provider's `dial` value.
 *
 * On the live line the provider rings the party NOT named in `dial` first and connects the named
 * one after that leg is answered: sending `dial: 'Agent'` rang the customer first. So by default
 * we name the party that should be rung second.
 *
 * BULKSMSPLANS_DIAL_MODE=named switches back to "`dial` is the party rung first", in case the
 * provider account behaves that way, without a code change.
 */
const providerDialFor = (firstDial) => {
  const namesFirstLeg = String(process.env.BULKSMSPLANS_DIAL_MODE || '').trim().toLowerCase() === 'named';
  const firstIsReceiver = firstDial === 'receiver';
  if (namesFirstLeg) return firstIsReceiver ? 'Customer' : 'Agent';
  return firstIsReceiver ? 'Agent' : 'Customer';
};

const failure = (code, message) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

const initiateMaskedCall = async ({ settings, customerPhone, professionalPhone, firstDial, bookingNumber }) => {
  if (!configured()) {
    throw failure('MASKING_NOT_CONFIGURED', 'Number masking provider is not configured on the server.');
  }

  const receiverNumber = cleanPhone(customerPhone);
  const agentNumber = cleanPhone(professionalPhone);
  if (!/^[6-9]\d{9}$/.test(receiverNumber)) {
    throw failure('MASKING_PHONE_INVALID', 'The receiver must have a valid 10-digit Indian mobile number.');
  }
  if (!/^\d{6,15}$/.test(agentNumber)) {
    throw failure('MASKING_AGENT_NUMBER_INVALID', 'The assigned agent must have a numeric contact number (6–15 digits).');
  }

  const ivrNumber = cleanPhone(settings?.numberMaskingIvrNumber || process.env.BULKSMSPLANS_IVR_NUMBER);
  if (!/^\d{6,15}$/.test(ivrNumber)) {
    throw failure('MASKING_IVR_NOT_CONFIGURED', 'IVR number configuration is incomplete.');
  }

  // firstDial is who should ring first: the person who tapped Call ('agent' for admin calls).
  // The provider's values are "Customer" (receiver_number) and "Agent" (agent_number); see
  // providerDialFor for how they map.
  const payload = {
    api_id: process.env.BULKSMSPLANS_API_ID,
    api_password: process.env.BULKSMSPLANS_API_PASSWORD,
    ivr_number: ivrNumber,
    dial: providerDialFor(firstDial),
    receiver_number: receiverNumber,
    agent_number: agentNumber,
    ai_connect: false
  };

  let response;
  try {
    response = await axios.post(process.env.BULKSMSPLANS_CLICK_TO_CALL_URL || DEFAULT_MAKE_A_CALL_URL, payload, {
      headers: { 'Content-Type': 'application/json' },
      timeout: Number(process.env.BULKSMSPLANS_TIMEOUT_MS || 15000)
    });
  } catch (requestError) {
    const providerMessage = requestError.response?.data?.message || requestError.message;
    throw failure('MASKING_PROVIDER_ERROR', `Masked call could not be initiated: ${providerMessage}`);
  }

  const data = response.data || {};
  if (Number(data.code) !== 200) {
    throw failure('MASKING_PROVIDER_REJECTED', data.message || 'Masked call provider rejected the request.');
  }

  return {
    providerCallId: String(data.data?.call_id || data.data?.id || data.call_id || ''),
    message: 'Call initiated. Please answer the incoming call.',
    bookingNumber
  };
};

module.exports = { cleanPhone, configured, initiateMaskedCall, providerDialFor, DEFAULT_MAKE_A_CALL_URL };
