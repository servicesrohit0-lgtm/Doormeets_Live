import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import api from '../../../../services/api';

const DEFAULT_INTERVAL_SECONDS = 30;
const HIDDEN_PATHS = ['/login', '/signup', '/welcome'];

const isLoggedIn = () => {
  try {
    return Boolean(sessionStorage.getItem('accessToken') || localStorage.getItem('accessToken'));
  } catch {
    return false;
  }
};

/**
 * Gently asks guests who are browsing without an account to log in.
 * The interval (and on/off) is managed from Admin > Settings; it repeats until they log in.
 */
const LoginReminder = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const [config, setConfig] = useState({ enabled: true, intervalMs: DEFAULT_INTERVAL_SECONDS * 1000 });

  const onAuthPage = HIDDEN_PATHS.some(p => location.pathname.includes(p));

  useEffect(() => {
    let cancelled = false;
    api.get('/public/config').then((res) => {
      const s = res?.data?.settings || res?.settings || {};
      const seconds = Number(s.loginReminderIntervalSeconds);
      if (cancelled) return;
      setConfig({
        enabled: s.loginReminderEnabled !== false,
        intervalMs: (Number.isFinite(seconds) && seconds >= 5 ? seconds : DEFAULT_INTERVAL_SECONDS) * 1000
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (onAuthPage || !config.enabled) {
      setOpen(false);
      return undefined;
    }
    const timer = setTimeout(() => {
      if (!isLoggedIn()) setOpen(true);
    }, config.intervalMs);
    return () => clearTimeout(timer);
  }, [round, onAuthPage, config]);

  const dismiss = () => {
    setOpen(false);
    setRound(r => r + 1);
  };

  const goLogin = () => {
    setOpen(false);
    navigate('/user/login', { state: { from: location } });
  };

  return (
    <AnimatePresence>
      {open && !onAuthPage && config.enabled && (
        <motion.div
          className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center bg-black/40 p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={dismiss}
        >
          <motion.div
            className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl text-center"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-lg font-black text-gray-800">Login to continue</h3>
            <p className="text-sm text-gray-500 mt-2">
              Log in to book services, track your bookings and get exclusive offers.
            </p>
            <button
              onClick={goLogin}
              className="mt-5 w-full py-3 rounded-xl text-white font-bold active:scale-95 transition"
              style={{ backgroundColor: '#00a6a6' }}
            >
              Login / Sign up
            </button>
            <button onClick={dismiss} className="mt-2 w-full py-2 text-sm text-gray-400 font-medium">
              Maybe later
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default LoginReminder;
