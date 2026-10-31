import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiMail, FiPhone, FiMessageCircle, FiArrowLeft } from 'react-icons/fi';
import { configService } from '../../services/configService';

// Public support page (no login needed) for the user and vendor apps. Shows the support contacts the admin
// sets in Settings -> System & Support.
const digits = (s) => String(s || '').replace(/\D/g, '');
const whatsappLink = (s) => {
  const d = digits(s);
  return d ? `https://wa.me/${d.length === 10 ? `91${d}` : d}` : '';
};

const PublicSupport = ({ app = 'user' }) => {
  const [info, setInfo] = useState(null);
  const loginPath = app === 'vendor' ? '/vendor/login' : '/user/login';

  useEffect(() => {
    let cancelled = false;
    configService.getSettings()
      .then((res) => { if (!cancelled) setInfo(res?.settings || {}); })
      .catch(() => { if (!cancelled) setInfo({}); });
    return () => { cancelled = true; };
  }, []);

  const email = info?.supportEmail || 'support@doormeets.com';
  const phones = String(info?.supportPhone || '').split(',').map((p) => p.trim()).filter(Boolean);
  const whatsapp = info?.supportWhatsapp || '';

  const rows = [
    { key: 'email', icon: FiMail, label: 'Email', items: [{ text: email, href: `mailto:${email}` }] },
    { key: 'phone', icon: FiPhone, label: 'Call us', items: phones.map((p) => ({ text: p, href: `tel:${digits(p)}` })) },
    { key: 'wa', icon: FiMessageCircle, label: 'WhatsApp', items: whatsapp ? [{ text: whatsapp, href: whatsappLink(whatsapp), external: true }] : [] }
  ].filter((r) => r.items.length > 0);

  return (
    <div className="min-h-screen bg-white dark:bg-zinc-950 text-gray-900 dark:text-zinc-100 font-sans">
      <div className="max-w-md mx-auto px-5 py-8">
        <Link to={loginPath} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 dark:text-zinc-400 hover:text-gray-800 dark:hover:text-zinc-200">
          <FiArrowLeft className="w-4 h-4" /> Back to login
        </Link>

        <h1 className="mt-6 text-2xl font-bold">Contact Support</h1>
        <p className="mt-1.5 text-sm text-gray-500 dark:text-zinc-400">
          Having trouble signing in or need help with your account? Reach out and our team will get back to you.
        </p>

        <div className="mt-6 space-y-3">
          {info === null && <p className="text-sm text-gray-400">Loading…</p>}
          {rows.map((row) => (
            <div key={row.key} className="flex items-start gap-3 p-4 rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
              <span className="w-9 h-9 shrink-0 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center">
                <row.icon className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-gray-500 dark:text-zinc-400">{row.label}</p>
                {row.items.map((it) => (
                  <a
                    key={it.href}
                    href={it.href}
                    {...(it.external ? { target: '_blank', rel: 'noreferrer' } : {})}
                    className="block text-sm font-semibold text-gray-900 dark:text-zinc-100 hover:text-[#B33A35] break-all"
                  >
                    {it.text}
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>

        <p className="mt-8 text-center text-xs text-gray-400 dark:text-zinc-500">&copy; {new Date().getFullYear()} Doormeets. All rights reserved.</p>
      </div>
    </div>
  );
};

export default PublicSupport;
