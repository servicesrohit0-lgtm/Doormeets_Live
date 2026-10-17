import { useEffect, useState } from 'react';
import api from '../services/api';

// True when the logged-in account must not see or use online payment (Razorpay) — e.g. the App Store review
// login. The server enforces it too (403 ONLINE_PAYMENT_DISABLED); this hook is what hides the options.
// The answer is cached per login token so it does not flash on every screen.
const cache = new Map();

const currentToken = () => {
  const key = window.location.pathname.startsWith('/vendor') ? 'vendorAccessToken' : 'accessToken';
  return sessionStorage.getItem(key) || localStorage.getItem(key) || '';
};

const useOnlinePaymentDisabled = () => {
  const token = currentToken();
  const [disabled, setDisabled] = useState(() => (token && cache.get(token)) || false);

  useEffect(() => {
    if (!token) { setDisabled(false); return undefined; }
    if (cache.has(token)) { setDisabled(cache.get(token)); }
    let cancelled = false;
    api.get('/payments/online-status')
      .then((res) => {
        const value = !!res.data?.onlinePaymentDisabled;
        cache.set(token, value);
        if (!cancelled) setDisabled(value);
      })
      .catch(() => { /* leave as is: the server still blocks it */ });
    return () => { cancelled = true; };
  }, [token]);

  return disabled;
};

export default useOnlinePaymentDisabled;
