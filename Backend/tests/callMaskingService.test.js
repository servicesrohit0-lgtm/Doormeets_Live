const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { cleanPhone, configured, initiateMaskedCall, providerDialFor, DEFAULT_MAKE_A_CALL_URL } = require('../services/callMaskingService');

const withEnv = async (vars, fn) => {
  const old = {};
  for (const key of Object.keys(vars)) {
    old[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(old)) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  }
};

test('cleanPhone normalizes common Indian mobile formats', () => {
  assert.equal(cleanPhone('+91 98765-43210'), '9876543210');
  assert.equal(cleanPhone('09876543210'), '9876543210');
  assert.equal(cleanPhone('9876543210'), '9876543210');
});

test('provider is configured only when api id and password are both present', async () => {
  await withEnv({ BULKSMSPLANS_API_ID: undefined, BULKSMSPLANS_API_PASSWORD: undefined }, () => {
    assert.equal(configured(), false);
  });
  await withEnv({ BULKSMSPLANS_API_ID: 'id', BULKSMSPLANS_API_PASSWORD: undefined }, () => {
    assert.equal(configured(), false);
  });
  await withEnv({ BULKSMSPLANS_API_ID: 'id', BULKSMSPLANS_API_PASSWORD: 'pw' }, () => {
    assert.equal(configured(), true);
  });
});

test('sends the documented makeACall payload and treats code 200 as success', async () => {
  const realPost = axios.post;
  let seen;
  axios.post = async (url, body) => {
    seen = { url, body };
    return { data: { code: 200, message: 'Initiate call successfully.', data: [] } };
  };
  try {
    await withEnv({ BULKSMSPLANS_API_ID: 'id', BULKSMSPLANS_API_PASSWORD: 'pw', BULKSMSPLANS_CLICK_TO_CALL_URL: undefined, BULKSMSPLANS_DIAL_AGENT: undefined, BULKSMSPLANS_DIAL_RECEIVER: undefined }, async () => {
      const result = await initiateMaskedCall({
        settings: { numberMaskingIvrNumber: '7971900043' },
        customerPhone: '+91 90000-00001',
        professionalPhone: '9000000002',
        firstDial: 'receiver',
        bookingNumber: 'B1'
      });
      assert.equal(seen.url, DEFAULT_MAKE_A_CALL_URL);
      assert.deepEqual(seen.body, {
        api_id: 'id',
        api_password: 'pw',
        ivr_number: '7971900043',
        dial: 'Customer',
        receiver_number: '9000000001',
        agent_number: '9000000002',
        ai_connect: false
      });
      assert.match(result.message, /Call initiated/);
    });
  } finally {
    axios.post = realPost;
  }
});

test('a non-200 provider code is reported as a rejection', async () => {
  const realPost = axios.post;
  axios.post = async () => ({ data: { code: 102, message: 'Insufficient balance' } });
  try {
    await withEnv({ BULKSMSPLANS_API_ID: 'id', BULKSMSPLANS_API_PASSWORD: 'pw' }, async () => {
      await assert.rejects(
        initiateMaskedCall({
          settings: { numberMaskingIvrNumber: '7971900043' },
          customerPhone: '9000000001',
          professionalPhone: '9000000002',
          firstDial: 'agent'
        }),
        (error) => error.code === 'MASKING_PROVIDER_REJECTED' && /Insufficient balance/.test(error.message)
      );
    });
  } finally {
    axios.post = realPost;
  }
});

test('dial names the party rung first, with the documented defaults', async () => {
  await withEnv({ BULKSMSPLANS_DIAL_AGENT: undefined, BULKSMSPLANS_DIAL_RECEIVER: undefined }, () => {
    assert.equal(providerDialFor('agent'), 'Agent');
    assert.equal(providerDialFor('receiver'), 'Customer');
  });
});

test('dial values can be overridden from the environment', async () => {
  await withEnv({ BULKSMSPLANS_DIAL_AGENT: 'agent', BULKSMSPLANS_DIAL_RECEIVER: 'Receiver' }, () => {
    assert.equal(providerDialFor('agent'), 'agent');
    assert.equal(providerDialFor('receiver'), 'Receiver');
  });
});

test('an admin call asks for the agent leg first', async () => {
  const realPost = axios.post;
  let seen;
  axios.post = async (url, body) => { seen = body; return { data: { code: 200, data: { call_id: 'c1' } } }; };
  try {
    await withEnv({ BULKSMSPLANS_API_ID: 'id', BULKSMSPLANS_API_PASSWORD: 'pw', BULKSMSPLANS_DIAL_AGENT: undefined }, async () => {
      const result = await initiateMaskedCall({
        settings: { numberMaskingIvrNumber: '7971900043' },
        customerPhone: '9000000001',
        professionalPhone: '9000000002',
        firstDial: 'agent'
      });
      assert.equal(seen.dial, 'Agent');
      // the provider always rings receiver_number first, so the agent goes there for agent-first calls
      assert.equal(seen.receiver_number, '9000000002');
      assert.equal(seen.agent_number, '9000000001');
      assert.equal(result.providerCallId, 'c1');
    });
  } finally {
    axios.post = realPost;
  }
});
