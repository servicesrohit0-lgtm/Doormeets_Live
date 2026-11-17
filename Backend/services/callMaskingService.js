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
 * Maps who should ring first ('agent' | 'receiver') to the provider's `dial` value.
 *
 * Per the provider panel ("First Dial: Agent / Receiver") `dial` names the party rung first.
 * The exact strings the API accepts are only in the panel's Web API Document, so they can be
 * overridden without a code change:
 *   BULKSMSPLANS_DIAL_AGENT     (default "Agent")
 *   BULKSMSPLANS_DIAL_RECEIVER  (default "Customer")
 */
const providerDialFor = (firstDial) => {
  const agentValue = String(process.env.BULKSMSPLANS_DIAL_AGENT || '').trim() || 'Agent';
  const receiverValue = String(process.env.BULKSMSPLANS_DIAL_RECEIVER || '').trim() || 'Customer';
  return firstDial === 'receiver' ? receiverValue : agentValue;
};

/** The request as logged: everything except the password. */
const loggable = (payload) => ({ ...payload, api_password: payload.api_password ? '***' : '' });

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

      /**
       * BulkSMSPlans "Make a Call" API:
       *   dial: "Agent"    → agent_number rings FIRST, then receiver_number is connected
       *   dial: "Customer" → receiver_number rings FIRST, then agent_number is connected
       *
       * firstDial: 'agent'    = admin/IVR initiated call → Agent rings first  → dial: "Agent"
       * firstDial: 'receiver' = customer initiated call  → Customer rings first → dial: "Customer"
       */
      // The provider ignores `dial` on this account and always rings receiver_number first. For an
      // agent-first call, put the agent in receiver_number so the agent's phone rings first.
      // Set BULKSMSPLANS_SWAP_NUMBERS=false to turn this off.
      const swap = firstDial === 'agent' && String(process.env.BULKSMSPLANS_SWAP_NUMBERS || 'true').toLowerCase() !== 'false';

      const payload = {
        api_id: process.env.BULKSMSPLANS_API_ID,
        api_password: process.env.BULKSMSPLANS_API_PASSWORD,
        ivr_number: ivrNumber,
        dial: providerDialFor(firstDial),
        receiver_number: swap ? agentNumber : receiverNumber,
        agent_number: swap ? receiverNumber : agentNumber,
        ai_connect: false
      };

      let response;
      try {
        response = await axios.post(process.env.BULKSMSPLANS_CLICK_TO_CALL_URL || DEFAULT_MAKE_A_CALL_URL, payload, {
          headers: { 'Content-Type': 'application/json' },
          timeout: Number(process.env.BULKSMSPLANS_TIMEOUT_MS || 15000)
        });
      } catch (requestError) {
        console.error('[CallMasking] provider request failed', JSON.stringify({ request: loggable(payload), status: requestError.response?.status, response: requestError.response?.data }));
        const providerMessage = requestError.response?.data?.message || requestError.message;
        throw failure('MASKING_PROVIDER_ERROR', `Masked call could not be initiated: ${providerMessage}`);
      }

      const data = response.data || {};
      // Kept on purpose: the provider's docs are private, so this is how the live call order is diagnosed.
      console.log('[CallMasking] makeACall', JSON.stringify({ firstDial, request: loggable(payload), response: data }));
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
