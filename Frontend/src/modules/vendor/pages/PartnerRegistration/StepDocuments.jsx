import React, { useState } from 'react';
import { FiUser, FiCreditCard, FiFileText, FiHash } from 'react-icons/fi';
import api from '../../../../services/api';
import { Field, TextInput, FileBox, PrimaryButton, BackButton, PageHead, showError, BRAND, StepFooter } from './ui';

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const Section = ({ title, tag, children }) => (
  <section className="rounded-2xl border border-gray-100 bg-gray-50/60 p-4">
    <div className="mb-3 flex items-center justify-between">
      <h3 className="text-sm font-bold text-gray-900">{title}</h3>
      {tag && <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-gray-400 ring-1 ring-gray-200">{tag}</span>}
    </div>
    <div className="space-y-3">{children}</div>
  </section>
);

/**
 * Page 6: profile photo, ID proof (Aadhaar or Voter ID), PAN card are required.
 * Police verification, bank details and the GST certificate are optional.
 */
const StepDocuments = ({ form, setForm, account, onDone, onBack }) => {
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); };
  const setBank = (patch) => setForm((f) => ({ ...f, bank: { ...(f.bank || {}), ...patch } }));
  const bank = form.bank || {};
  const aadhar = form.idProofType !== 'voter';

  const validate = () => {
    const e = {};
    if (!form.profilePhoto) e.profilePhoto = 'Profile photo is required';
    if (aadhar) {
      const name = (form.aadharName || '').trim();
      if (!/^[a-zA-Z\s]{2,}$/.test(name)) e.aadharName = 'Enter the name as on the Aadhaar card (letters only)';
      if (!/^\d{12}$/.test(form.aadharNumber || '') || /^(\d)\1{11}$/.test(form.aadharNumber || '')) e.aadharNumber = 'Enter a valid 12-digit Aadhaar number';
      if (!form.aadharFront) e.aadharFront = 'Aadhaar front side is required';
      if (!form.aadharBack) e.aadharBack = 'Aadhaar back side is required';
    } else {
      if (!/^[A-Z]{3}[0-9]{7}$/.test((form.voterNumber || '').toUpperCase())) e.voterNumber = 'Enter a valid Voter ID number (like ABC1234567)';
      if (!form.voterFront) e.voterFront = 'Voter ID front side is required';
    }
    if (!PAN.test((form.panNumber || '').toUpperCase())) e.panNumber = 'PAN must look like ABCDE1234F';
    if (!form.panDoc) e.panDoc = 'PAN card photo is required';
    if (form.gstin && !GSTIN.test(form.gstin)) e.gstin = 'Enter a valid 15-character GST number';
    const anyBank = bank.accountHolderName || bank.accountNumber || bank.ifsc || bank.bankName;
    if (anyBank) {
      if (!(bank.accountHolderName || '').trim()) e.bankHolder = 'Enter the account holder name';
      if (!/^\d{9,18}$/.test((bank.accountNumber || '').replace(/\s/g, ''))) e.bankNumber = 'Account number must be 9 to 18 digits';
      if (!IFSC.test((bank.ifsc || '').toUpperCase())) e.bankIfsc = 'Enter a valid IFSC code (like SBIN0001234)';
    }
    setErrors(e);
    const first = Object.values(e)[0];
    if (first) showError(first);
    return !first;
  };

  const next = async () => {
    if (!validate()) return;
    if (!account) return onDone(); // sent with the registration on the last page
    setSaving(true);
    try {
      const gstin = (form.gstin || '').trim().toUpperCase();
      await api.put('/vendors/profile', {
        profilePhoto: form.profilePhoto,
        panNumber: form.panNumber.toUpperCase(),
        panDocument: form.panDoc,
        gstin,
        // the tax bracket is "registered" only with a GST number AND its certificate
        isGstRegistered: !!(gstin && form.gstCertificate),
        ...(form.gstCertificate ? { gstCertificate: form.gstCertificate } : {}),
        ...(aadhar ? {
          aadharName: form.aadharName.trim(),
          aadharNumber: form.aadharNumber,
          aadharDocument: form.aadharFront,
          aadharBackDocument: form.aadharBack
        } : {})
      });
      await api.put('/vendors/registration/extras', {
        idProofType: aadhar ? 'aadhar' : 'voter',
        ...(aadhar ? {} : { voterNumber: form.voterNumber.toUpperCase(), voterDocument: form.voterFront, ...(form.voterBack ? { voterBackDocument: form.voterBack } : {}) }),
        bankDetails: {
          accountHolderName: bank.accountHolderName || '',
          accountNumber: (bank.accountNumber || '').replace(/\s/g, ''),
          ifsc: (bank.ifsc || '').toUpperCase(),
          bankName: bank.bankName || '',
          upiId: bank.upiId || ''
        }
      });
      // a police paper that was just chosen (an already stored one is a link and stays)
      if (form.policeDoc && form.policeDoc.startsWith('data:')) {
        await api.post('/vendors/verification/police', { documentUrl: form.policeDoc });
      }
      onDone();
    } catch (err) {
      showError(err.response?.data?.message || 'Could not save your documents');
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <PageHead title="Documents" subtitle="Upload clear photos of your original documents. Everything is used only to verify you." />

      <Section title="Profile photo" tag="Required">
        <FileBox label="Your photo" accept="image/*" value={form.profilePhoto} error={errors.profilePhoto} onChange={(v) => set({ profilePhoto: v })} hint="A clear photo of your face" />
      </Section>

      <Section title="ID proof" tag="Required">
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white p-1 ring-1 ring-gray-200">
          {[['aadhar', 'Aadhaar card'], ['voter', 'Voter ID card']].map(([v, l]) => (
            <button key={v} type="button" onClick={() => set({ idProofType: v })}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${(form.idProofType || 'aadhar') === v ? 'text-white shadow' : 'text-gray-500'}`}
              style={(form.idProofType || 'aadhar') === v ? { backgroundColor: BRAND } : undefined}>{l}</button>
          ))}
        </div>
        {aadhar ? (
          <>
            <Field label="Name as on Aadhaar" error={errors.aadharName}>
              <TextInput icon={FiUser} value={form.aadharName || ''} onChange={(e) => set({ aadharName: e.target.value.replace(/[^a-zA-Z\s]/g, '') })} placeholder="Name on the card" />
            </Field>
            <Field label="Aadhaar number" error={errors.aadharNumber}>
              <TextInput icon={FiCreditCard} inputMode="numeric" maxLength={12} value={form.aadharNumber || ''} onChange={(e) => set({ aadharNumber: e.target.value.replace(/\D/g, '').slice(0, 12) })} placeholder="12-digit number" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <FileBox label="Front" value={form.aadharFront} error={errors.aadharFront} onChange={(v) => set({ aadharFront: v })} />
              <FileBox label="Back" value={form.aadharBack} error={errors.aadharBack} onChange={(v) => set({ aadharBack: v })} />
            </div>
          </>
        ) : (
          <>
            <Field label="Voter ID number" error={errors.voterNumber}>
              <TextInput icon={FiCreditCard} maxLength={10} value={form.voterNumber || ''} onChange={(e) => set({ voterNumber: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="ABC1234567" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <FileBox label="Front" value={form.voterFront} error={errors.voterFront} onChange={(v) => set({ voterFront: v })} />
              <FileBox label="Back" optional value={form.voterBack} onChange={(v) => set({ voterBack: v })} />
            </div>
          </>
        )}
      </Section>

      <Section title="PAN card" tag="Required">
        <Field label="PAN number" error={errors.panNumber}>
          <TextInput icon={FiHash} maxLength={10} value={form.panNumber || ''} onChange={(e) => set({ panNumber: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="ABCDE1234F" />
        </Field>
        <FileBox label="PAN card photo" value={form.panDoc} error={errors.panDoc} onChange={(v) => set({ panDoc: v })} />
      </Section>

      <Section title="Police verification" tag="Optional">
        <FileBox label="Police verification certificate" optional value={form.policeDoc} onChange={(v) => set({ policeDoc: v })}
          hint="Do not have it yet? Skip this and the Doormeets team will arrange it for you." />
      </Section>

      <Section title="Bank details" tag="Optional">
        <Field label="Account holder name" error={errors.bankHolder}>
          <TextInput value={bank.accountHolderName || ''} onChange={(e) => setBank({ accountHolderName: e.target.value })} placeholder="Name as in the bank" />
        </Field>
        <Field label="Account number" error={errors.bankNumber}>
          <TextInput inputMode="numeric" value={bank.accountNumber || ''} onChange={(e) => setBank({ accountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) })} placeholder="Account number" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="IFSC code" error={errors.bankIfsc}>
            <TextInput maxLength={11} value={bank.ifsc || ''} onChange={(e) => setBank({ ifsc: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="SBIN0001234" />
          </Field>
          <Field label="Bank name">
            <TextInput value={bank.bankName || ''} onChange={(e) => setBank({ bankName: e.target.value })} placeholder="Bank" />
          </Field>
        </div>
        <Field label="UPI ID" optional>
          <TextInput value={bank.upiId || ''} onChange={(e) => setBank({ upiId: e.target.value.trim() })} placeholder="name@bank" />
        </Field>
      </Section>

      <Section title="GST" tag="Optional">
        <Field label="GST number" error={errors.gstin}>
          <TextInput icon={FiFileText} maxLength={15} value={form.gstin || ''} onChange={(e) => set({ gstin: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="22AAAAA0000A1Z5" />
        </Field>
        <FileBox label="GST certificate" optional value={form.gstCertificate} onChange={(v) => set({ gstCertificate: v })} hint="Add the certificate if you are GST registered" />
      </Section>

      <StepFooter onBack={onBack}>
        <PrimaryButton type="button" loading={saving} onClick={next}>Next</PrimaryButton>
      </StepFooter>
    </div>
  );
};

export default StepDocuments;
