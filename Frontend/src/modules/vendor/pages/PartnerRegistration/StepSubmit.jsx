import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { FiCheck, FiAlertCircle, FiEdit2 } from 'react-icons/fi';
import api from '../../../../services/api';
import { PrimaryButton, BackButton, PageHead, showError, BRAND, StepFooter } from './ui';

const ROWS = [
  { key: 'mobile', label: 'Mobile verification', step: 1 },
  { key: 'city', label: 'City and zones', step: 2 },
  { key: 'basic', label: 'Basic details', step: 3 },
  { key: 'work', label: 'Profession', step: 4 },
  { key: 'address', label: 'Address', step: 5 },
  { key: 'documents', label: 'Documents', step: 6 }
];

/**
 * Page 7: every finished page shows a tick; the partner agrees to the declaration and submits.
 * The partner account is created by this Submit and by nothing before it: one request carries every page.
 * (A partner whose account already exists, from the older flow, just sends the final confirmation.)
 */
const StepSubmit = ({ form, account, steps, config, onGo, onBack, vendorId, onRegistered, onRestart }) => {
  const navigate = useNavigate();
  const [agree, setAgree] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const allDone = ROWS.every((r) => steps[r.key]);
  const consent = config?.consent || {};

  const submit = async () => {
    if (busy.current) return; // a double tap must not send the registration twice
    if (!allDone) return showError('Please finish every page first');
    if (!agree) return showError('Please tick the declaration to submit');
    busy.current = true; setSaving(true);
    try {
      if (account) {
        await api.post('/vendors/registration/submit', { consent: true });
        toast.success('Application submitted');
        if (vendorId) sessionStorage.setItem('pendingVendorId', String(vendorId));
        navigate('/vendor/pending-approval', { replace: true });
        return;
      }

      const a = form.address || {};
      const res = await api.post('/vendors/auth/register-partner', {
        verificationToken: form.verificationToken,
        name: form.name,
        businessName: form.businessName,
        referralCode: form.referralCode,
        gstin: form.gstin,
        cityId: form.cityId,
        zoneIds: form.zoneIds,
        professionIds: form.professionIds,
        workType: form.workType,
        experienceRange: form.experienceRange,
        workDescription: form.workDescription,
        experienceProof: form.experienceProof,
        address: { fullAddress: a.fullAddress, addressLine1: a.addressLine1, landmark: a.landmark, city: a.city, state: a.state, pincode: a.pincode, lat: a.lat, lng: a.lng },
        profilePhoto: form.profilePhoto,
        idProofType: form.idProofType,
        aadharName: form.aadharName,
        aadharNumber: form.aadharNumber,
        aadharFront: form.aadharFront,
        aadharBack: form.aadharBack,
        voterNumber: form.voterNumber,
        voterFront: form.voterFront,
        voterBack: form.voterBack,
        panNumber: form.panNumber,
        panDoc: form.panDoc,
        policeDoc: form.policeDoc,
        gstCertificate: form.gstCertificate,
        bank: form.bank,
        consent: true
      }, { timeout: 300000 }); // photos and documents travel with it, on a slow connection that takes a while

      if (!res.data?.success) return showError(res.data?.message || 'Could not submit your application');
      toast.success('Application submitted');
      onRegistered(res.data);
    } catch (err) {
      const data = err.response?.data;
      if (data?.code === 'ALREADY_REGISTERED') {
        showError('This number is already registered. Taking you to Login...');
        setTimeout(() => navigate('/vendor/login', { state: { phone: form.phone } }), 1200);
      } else if (data?.code === 'ACCOUNT_DELETED' || data?.code === 'VERIFICATION_EXPIRED') {
        showError(data.message);
        onRestart();
      } else if (data?.page) {
        // one page has something to fix: open it
        showError(data.message);
        onGo(data.page);
      } else {
        showError(data?.message || (err.code === 'ECONNABORTED' ? 'This is taking too long. Please check your internet and try again.' : 'Could not submit your application'));
      }
    } finally { busy.current = false; setSaving(false); }
  };

  return (
    <div className="space-y-5">
      <PageHead title="Review and submit" subtitle="Check that every page is complete. You can open any page to change it. Your account is created when you press Submit." />

      <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white">
        {ROWS.map((r) => {
          const done = !!steps[r.key];
          return (
            <li key={r.key} className="flex items-center gap-3 px-4 py-3">
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? 'bg-emerald-500 text-white' : 'bg-amber-100 text-amber-600'}`}>
                {done ? <FiCheck className="h-3.5 w-3.5 stroke-[3]" /> : <FiAlertCircle className="h-3.5 w-3.5" />}
              </span>
              <span className="flex-1 text-sm font-semibold text-gray-800">{r.label}</span>
              {r.step !== 1 && (
                <button type="button" onClick={() => onGo(r.step)} className="flex items-center gap-1 text-[11px] font-bold" style={{ color: BRAND }}>
                  <FiEdit2 className="h-3 w-3" /> {done ? 'Edit' : 'Complete'}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4">
        <p className="text-sm font-bold text-gray-900">{consent.title}</p>
        <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-gray-600">{consent.text}</p>
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-white p-3 ring-1 ring-gray-200">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 accent-[#B33A35]" />
          <span className="text-xs font-semibold text-gray-800">I have read the above and I agree. I want to submit my application.</span>
        </label>
      </div>

      <StepFooter onBack={onBack}>
        <PrimaryButton type="button" loading={saving} disabled={!allDone || !agree} onClick={submit}>Submit</PrimaryButton>
      </StepFooter>
    </div>
  );
};

export default StepSubmit;
