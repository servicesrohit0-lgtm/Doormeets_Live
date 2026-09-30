import React, { useState } from 'react';
import { FiAlertCircle, FiX } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { adminUserService } from '../../../../services/adminUserService';

const inputCls = 'w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500';
const labelCls = 'text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1';

const initialForm = {
  name: '', phone: '', email: '', addressLine1: '', addressLine2: '', city: '', state: '', pincode: '', landmark: ''
};

const Field = ({ label, required = false, children }) => (
  <div>
    <label className={labelCls}>{label}{required ? ' *' : ''}</label>
    {children}
  </div>
);

const AddUserModal = ({ onClose, onCreated }) => {
  const [form, setForm] = useState(initialForm);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const isExistingUserError = /already exists|deleted user account/i.test(errorMessage);
  const set = (key) => (event) => {
    setErrorMessage('');
    setForm((current) => ({ ...current, [key]: event.target.value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    const phone = form.phone.replace(/\D/g, '').slice(-10);
    if (form.name.trim().length < 2) return toast.error('Enter the user name');
    if (!/^\d{10}$/.test(phone)) return toast.error('Enter a valid 10-digit phone number');

    try {
      setSaving(true);
      const response = await adminUserService.createUser({
        name: form.name.trim(),
        phone,
        email: form.email.trim() || null,
        address: {
          type: 'home',
          addressLine1: form.addressLine1.trim(),
          addressLine2: form.addressLine2.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          pincode: form.pincode.trim(),
          landmark: form.landmark.trim()
        }
      });
      if (response.success) {
        toast.success(response.message || 'User added successfully');
        onCreated(response.data);
      }
    } catch (error) {
      const message = error.message || 'Failed to add user';
      setErrorMessage(message);
      toast.error(message, { duration: 5000 });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50">
      <form onSubmit={handleSubmit} className="bg-white rounded-2xl w-full max-w-xl max-h-[90vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
          <div>
            <h3 className="text-sm font-bold text-gray-900">Add User</h3>
            <p className="text-[10px] text-gray-400">Create a new customer account</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500">
            <FiX className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMessage && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-red-700">
              <FiAlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="text-xs font-bold">{isExistingUserError ? 'User already exists' : 'Unable to add user'}</p>
                <p className="mt-0.5 text-[11px]">{errorMessage}</p>
              </div>
            </div>
          )}

          <section className="space-y-3">
            <p className="text-[11px] font-extrabold text-gray-800 uppercase tracking-wider">Basic details</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Name" required><input className={inputCls} value={form.name} onChange={set('name')} maxLength={60} required /></Field>
              <Field label="Phone" required><input type="tel" inputMode="numeric" className={inputCls} value={form.phone} onChange={set('phone')} placeholder="10-digit mobile number" required /></Field>
              <div className="sm:col-span-2">
                <Field label="Email"><input type="email" className={inputCls} value={form.email} onChange={set('email')} placeholder="Optional" /></Field>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <div>
              <p className="text-[11px] font-extrabold text-gray-800 uppercase tracking-wider">Address</p>
              <p className="text-[10px] text-gray-400 mt-0.5">Optional. If you enter an address, line 1, city, state and pincode are required.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Address line 1"><input className={inputCls} value={form.addressLine1} onChange={set('addressLine1')} /></Field>
              <Field label="Address line 2"><input className={inputCls} value={form.addressLine2} onChange={set('addressLine2')} /></Field>
              <Field label="City"><input className={inputCls} value={form.city} onChange={set('city')} /></Field>
              <Field label="State"><input className={inputCls} value={form.state} onChange={set('state')} /></Field>
              <Field label="Pincode"><input inputMode="numeric" maxLength={6} className={inputCls} value={form.pincode} onChange={set('pincode')} /></Field>
              <Field label="Landmark"><input className={inputCls} value={form.landmark} onChange={set('landmark')} /></Field>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={saving} className="px-5 py-2 text-xs font-bold text-white bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-60">
            {saving ? 'Adding...' : 'Add User'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default AddUserModal;
