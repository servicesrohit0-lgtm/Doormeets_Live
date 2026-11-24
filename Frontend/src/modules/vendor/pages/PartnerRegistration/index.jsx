import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { FiAlertCircle } from 'react-icons/fi';
import api from '../../../../services/api';
import Logo from '../../../../components/common/Logo';
import LogoLoader from '../../../../components/common/LogoLoader';
import StepMobile from './StepMobile';
import StepCity from './StepCity';
import StepBasic from './StepBasic';
import StepWork from './StepWork';
import StepAddress from './StepAddress';
import StepDocuments from './StepDocuments';
import StepSubmit from './StepSubmit';
import loginIllustration from '../../../../assets/images/loginpage.png';
import { BRAND, showError, FooterContext } from './ui';

const DRAFT_KEY = 'partnerRegDraft';

const STEP_LIST = [
  { n: 1, label: 'Mobile' },
  { n: 2, label: 'City' },
  { n: 3, label: 'Details' },
  { n: 4, label: 'Profession' },
  { n: 5, label: 'Address' },
  { n: 6, label: 'Documents' },
  { n: 7, label: 'Submit' }
];
const KEYS = ['mobile', 'city', 'basic', 'work', 'address', 'documents', 'submit'];

const emptyForm = {
  phone: '', verificationToken: '',
  cityId: '', zoneIds: [],
  name: '', businessName: '', referralCode: '', gstin: '', gstRegistered: '',
  professionIds: [], workType: '', experienceRange: '', workDescription: '', experienceProof: '',
  address: {},
  profilePhoto: '', idProofType: 'aadhar',
  aadharName: '', aadharNumber: '', aadharFront: '', aadharBack: '',
  voterNumber: '', voterFront: '', voterBack: '',
  panNumber: '', panDoc: '', policeDoc: '',
  bank: {}, gstCertificate: ''
};

// only these (short, text) fields are kept while the partner has no account yet
// everything typed so far is kept, except the photos and documents (too big): those are asked again after a refresh
const DRAFT_FIELDS = ['phone', 'verificationToken', 'cityId', 'zoneIds', 'name', 'businessName', 'referralCode', 'gstin', 'gstRegistered',
  'professionIds', 'workType', 'experienceRange', 'workDescription', 'address', 'idProofType', 'aadharName', 'aadharNumber', 'voterNumber', 'panNumber', 'bank'];
const FILE_FIELDS = ['experienceProof', 'profilePhoto', 'aadharFront', 'aadharBack', 'voterFront', 'voterBack', 'panDoc', 'policeDoc', 'gstCertificate'];

const readDraft = () => {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; }
};

const fromProgress = (d) => ({
  ...emptyForm,
  phone: d.phone || '', verificationToken: 'done',
  cityId: d.cityId || '', zoneIds: d.zoneIds || [],
  name: d.name || '', businessName: d.businessName || '', referralCode: d.referralCode || '', gstin: d.gstin || '', gstRegistered: d.gstin ? 'yes' : 'no',
  professionIds: d.professionIds || [], workType: d.workType || '', experienceRange: d.experienceRange || '', workDescription: d.workDescription || '', experienceProof: d.experienceProof || '',
  address: d.address || {},
  profilePhoto: d.profilePhoto || '', idProofType: d.idProofType || 'aadhar',
  aadharName: d.aadhar?.name || d.name || '', aadharNumber: d.aadhar?.number || '', aadharFront: d.aadhar?.document || '', aadharBack: d.aadhar?.backDocument || '',
  voterNumber: d.voterId?.number || '', voterFront: d.voterId?.document || '', voterBack: d.voterId?.backDocument || '',
  panNumber: d.pan?.number || '', panDoc: d.pan?.document || '', policeDoc: d.policeDocument || '',
  bank: d.bankDetails || {}, gstCertificate: d.gstCertificate || ''
});

/**
 * The partner (vendor) registration, seven pages:
 * 1 Mobile verification · 2 City · 3 Basic details · 4 Profession · 5 Address · 6 Documents · 7 Submit.
 * Pages 1-3 run before the account exists (the account is created at the end of page 3); from page 4 on
 * everything is saved on the server, so a partner can leave and carry on later from any device.
 * `mode` is "public" on /vendor/signup and "authed" on /vendor/register.
 */
const PartnerRegistration = ({ mode = 'public' }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState(null);
  const [account, setAccount] = useState(mode === 'authed');
  const [form, setForm] = useState(emptyForm);
  const [step, setStep] = useState(1);
  const [serverSteps, setServerSteps] = useState({});
  const [vendorId, setVendorId] = useState(null);
  const [rejected, setRejected] = useState('');
  const [footerNode, setFooterNode] = useState(null);

  useEffect(() => {
    api.get('/public/partner-registration').then((r) => setConfig(r.data)).catch(() => showError('Could not load the registration details'));
  }, []);

  // ── start-up ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (mode === 'authed') {
        if (!localStorage.getItem('vendorAccessToken')) { navigate('/vendor/login', { replace: true }); return; }
        try {
          const res = await api.get('/vendors/registration/progress');
          if (cancelled) return;
          const { steps, data, approvalStatus, rejectedReason } = res.data;
          try { const v = JSON.parse(localStorage.getItem('vendorData') || '{}'); setVendorId(v.id || v._id || null); } catch { /* no stored vendor */ }
          if (approvalStatus === 'approved') { navigate('/vendor/dashboard', { replace: true }); return; }
          setForm(fromProgress(data));
          setServerSteps({ ...steps, basic: true });
          if (steps.submitted && approvalStatus !== 'rejected') { navigate('/vendor/pending-approval', { replace: true }); return; }
          if (approvalStatus === 'rejected') { setRejected(rejectedReason || 'Please check your details and documents and submit again.'); setStep(6); }
          else setStep(!steps.city ? 2 : !steps.work ? 4 : !steps.address ? 5 : !steps.documents ? 6 : 7);
        } catch (err) {
          if (err.response?.status === 401) { navigate('/vendor/login', { replace: true }); return; }
          showError('Could not load your registration');
        }
      } else {
        // a fresh registration on this device starts signed out
        localStorage.removeItem('vendorAccessToken');
        localStorage.removeItem('vendorRefreshToken');
        localStorage.removeItem('vendorData');
        const draft = readDraft();
        const phoneFromLogin = location.state?.phone;
        if (draft && draft.form && (!phoneFromLogin || phoneFromLogin === draft.form.phone)) {
          // a fresh verification (the partner just logged in with this number) replaces the saved one
          const token = location.state?.verificationToken || draft.form.verificationToken;
          setForm({ ...emptyForm, ...draft.form, verificationToken: token || '' });
          setStep(token ? Math.min(Math.max(draft.step || 2, 2), 7) : 1);
        } else if (phoneFromLogin) {
          setForm({ ...emptyForm, phone: String(phoneFromLogin).replace(/\D/g, '').slice(-10), verificationToken: location.state?.verificationToken || '' });
          if (location.state?.verificationToken) setStep(2);
        }
      }
      if (!cancelled) setReady(true);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // keep the short text answers while there is no account yet
  useEffect(() => {
    if (!ready || account) return;
    try {
      const small = {};
      DRAFT_FIELDS.forEach((k) => { small[k] = form[k]; });
      const full = { ...small };
      FILE_FIELDS.forEach((k) => { full[k] = form[k]; });
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ form: full, step }));
      } catch {
        // photos too big for the browser storage: keep the typed answers at least
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ form: small, step }));
      }
    } catch { /* storage may be unavailable */ }
  }, [form, step, ready, account]);

  // tell the server which page this person is on, so admin can see where registrations stop
  // (only after the mobile number is verified; a failure here never gets in the person's way)
  useEffect(() => {
    if (!ready || account || !form.verificationToken) return;
    api.post('/public/partner-registration/progress', { verificationToken: form.verificationToken, step, name: form.name, cityId: form.cityId }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, ready, account, form.verificationToken]);

  const scrollTop = () => { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* ignore */ } };
  const go = useCallback((n) => { setStep(n); scrollTop(); }, []);
  const mark = (key, next) => { setServerSteps((s) => ({ ...s, [key]: true })); go(next); };

  // what the stepper and the review page show as finished
  const steps = useMemo(() => {
    const a = form.address || {};
    const hasId = form.idProofType === 'voter'
      ? !!(form.voterNumber && form.voterFront)
      : !!(form.aadharNumber && form.aadharFront && form.aadharBack);
    return {
      mobile: !!form.verificationToken,
      city: !!(form.cityId && form.zoneIds.length > 0),
      basic: !!(form.name && form.name.trim().length > 1),
      work: !!(form.professionIds.length > 0 && form.workType && form.experienceRange),
      address: !!(a.fullAddress && a.lat != null && a.lat !== '' && a.lng != null && a.lng !== ''),
      documents: !!(form.profilePhoto && form.panNumber && form.panDoc && hasId)
    };
  }, [form]);

  const restart = () => {
    setForm((f) => ({ ...f, verificationToken: '' }));
    go(1);
  };

  // the partner is created only now, by the last page; this signs them in and opens the "under review" page
  const onRegistered = (res) => {
    localStorage.removeItem(DRAFT_KEY);
    localStorage.setItem('vendorAccessToken', res.accessToken);
    localStorage.setItem('vendorRefreshToken', res.refreshToken);
    localStorage.setItem('vendorData', JSON.stringify(res.vendor));
    const id = res.vendor && (res.vendor.id || res.vendor._id);
    if (id) sessionStorage.setItem('pendingVendorId', String(id));
    navigate('/vendor/pending-approval', { replace: true });
  };

  const logout = () => {
    localStorage.removeItem('vendorAccessToken');
    localStorage.removeItem('vendorRefreshToken');
    localStorage.removeItem('vendorData');
    navigate('/vendor/login');
  };

  if (!ready) {
    return <div className="flex min-h-[100dvh] items-center justify-center bg-[#F4F5F8]"><LogoLoader /></div>;
  }

  const back = (n) => () => go(n);
  const lockedFirst = account; // the phone is verified once the account exists

  // page 1 is laid out exactly like the vendor login page: the picture on top, the form under it
  if (step === 1) {
    return (
      <div className="min-h-[100dvh] flex flex-col justify-start md:justify-center md:py-12 md:px-6 lg:px-8 relative overflow-x-hidden font-['Montserrat'] bg-[#F4F5F8] md:bg-gray-100 text-gray-900">
        <div className="w-full max-w-md mx-auto md:rounded-3xl md:shadow-2xl overflow-hidden flex flex-col min-h-[100dvh] md:min-h-0 relative animate-fade-in bg-white border-0 md:border md:border-gray-100">
          <div className="w-full h-[220px] relative flex items-center justify-center select-none border-b border-gray-100 overflow-hidden bg-[#F4F5F8]">
            <img
              src={loginIllustration}
              alt="Register as a partner"
              loading="eager"
              fetchPriority="high"
              className="w-full h-full object-cover scale-105 transition-all duration-300"
              style={{ transform: 'scale(1.05)' }}
            />
          </div>
          <StepMobile form={form} setForm={setForm} onDone={() => go(2)} />
        </div>
      </div>
    );
  }

  const current = STEP_LIST[step - 1];

  return (
    <FooterContext.Provider value={footerNode}>
      <div className="flex min-h-[100dvh] flex-col bg-white font-['Montserrat']">
        {/* top bar: page 1 shows no steps, so the partner is not put off by how many there are */}
        {step === 1 ? null : (
        <header className="sticky top-0 z-20 border-b border-gray-100 bg-white/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-xl items-center justify-between px-5 py-3">
            <Logo className="h-8 w-auto" />
            {/* "Already registered? Login" is on the first page only */}
            {account && (
              <button type="button" onClick={logout} className="text-xs font-semibold text-gray-500 hover:text-gray-800">Log out</button>
            )}
          </div>
          <div className="mx-auto w-full max-w-xl px-5 pb-3">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className="uppercase tracking-wider text-gray-400">Register as a partner</span>
              <span className="text-gray-500">Step {step} of {STEP_LIST.length}</span>
            </div>
            <div className="mt-2 flex gap-1" role="progressbar" aria-valuemin={1} aria-valuemax={STEP_LIST.length} aria-valuenow={step} aria-label={current.label}>
              {STEP_LIST.map((s) => (
                <span key={s.n} className="h-1.5 flex-1 rounded-full transition-all duration-300" style={{ backgroundColor: s.n <= step ? BRAND : '#E5E7EB' }} />
              ))}
            </div>
          </div>
        </header>
        )}

        {/* page */}
        <main className={`mx-auto w-full max-w-xl flex-1 px-5 pb-8 ${step === 1 ? 'flex flex-col justify-center pt-8' : 'pt-6'}`}>
          {rejected && (
            <div className="mb-5 flex items-start gap-2 rounded-2xl border border-red-100 bg-red-50 p-3.5 text-xs text-red-600">
              <FiAlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div><p className="font-bold">Your application needs a correction</p><p className="mt-0.5 text-red-500">{rejected}</p></div>
            </div>
          )}

          {step === 1 && <StepMobile form={form} setForm={setForm} onDone={() => go(2)} />}
          {step === 2 && <StepCity form={form} setForm={setForm} config={config} account={account} onDone={() => (account ? mark('city', 3) : go(3))} onBack={lockedFirst ? undefined : back(1)} />}
          {step === 3 && <StepBasic form={form} setForm={setForm} account={account} onDone={() => go(4)} onBack={back(2)} />}
          {step === 4 && <StepWork form={form} setForm={setForm} config={config} account={account} onDone={() => mark('work', 5)} onBack={back(3)} />}
          {step === 5 && <StepAddress form={form} setForm={setForm} config={config} account={account} onDone={() => mark('address', 6)} onBack={back(4)} />}
          {step === 6 && <StepDocuments form={form} setForm={setForm} account={account} onDone={() => mark('documents', 7)} onBack={back(5)} />}
          {step === 7 && <StepSubmit form={form} account={account} steps={steps} config={config} onGo={go} onBack={back(6)} vendorId={vendorId} onRegistered={onRegistered} onRestart={restart} />}
        </main>

        {/* the Back / Next buttons of every page live here */}
        {step > 1 && (
          <footer className="sticky bottom-0 z-20 border-t border-gray-100 bg-white/95 px-5 pt-3 backdrop-blur" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
            <div ref={setFooterNode} />
          </footer>
        )}
      </div>
    </FooterContext.Provider>
  );
};

export default PartnerRegistration;
