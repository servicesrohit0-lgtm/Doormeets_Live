import React, { useState } from 'react';
import { FiX, FiPlus, FiTrash2 } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { adminUserService } from '../../../../services/adminUserService';

const inputCls = 'w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500';
const labelCls = 'text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1';

const emptyAddress = () => ({
  type: 'home', addressLine1: '', addressLine2: '', city: '', state: '', pincode: '', landmark: '', isDefault: false
});

const Field = ({ label, children }) => (
  <div>
    <label className={labelCls}>{label}</label>
    {children}
  </div>
);

const Toggle = ({ label, checked, onChange }) => (
  <label className="flex items-center justify-between gap-3 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg cursor-pointer">
    <span className="text-xs font-semibold text-gray-700">{label}</span>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 accent-green-600" />
  </label>
);

const EditUserModal = ({ user, onClose, onSaved, walletLocked = false }) => {
  const [form, setForm] = useState({
    name: user.name || '',
    phone: user.phone || '',
    email: user.email || '',
    isActive: user.isActive !== false,
    isPhoneVerified: !!user.isPhoneVerified,
    isEmailVerified: !!user.isEmailVerified,
    walletBalance: user.wallet?.balance ?? 0,
    walletPenalty: user.wallet?.penalty ?? 0,
    loyaltyPoints: user.loyaltyPoints ?? 0,
    adjustmentReason: ''
  });
  const [addresses, setAddresses] = useState((user.addresses || []).map((a) => ({ ...emptyAddress(), ...a })));
  const [saving, setSaving] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setFlag = (key) => (val) => setForm((f) => ({ ...f, [key]: val }));

  const setAddr = (i, key, val) =>
    setAddresses((list) => list.map((a, idx) => {
      if (idx !== i) return key === 'isDefault' && val ? { ...a, isDefault: false } : a;
      return { ...a, [key]: val };
    }));

  const balanceChanged = Number(form.walletBalance) !== Number(user.wallet?.balance ?? 0);
  const pointsChanged = Number(form.loyaltyPoints) !== Number(user.loyaltyPoints ?? 0);

  const handleSave = async (e) => {
    e.preventDefault();
    if ((balanceChanged || pointsChanged) && !form.adjustmentReason.trim()) {
      toast.error('Please add a reason for the wallet / loyalty points change');
      return;
    }
    try {
      setSaving(true);
      const res = await adminUserService.updateUser(user._id, {
        ...form,
        walletBalance: walletLocked ? undefined : Number(form.walletBalance),
        walletPenalty: Number(form.walletPenalty),
        loyaltyPoints: Number(form.loyaltyPoints),
        addresses
      });
      if (res.success) {
        toast.success(res.message || 'User updated');
        onSaved(res.data);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to update user');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50">
      <form onSubmit={handleSave} className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
          <div>
            <h3 className="text-sm font-bold text-gray-900">Edit User</h3>
            <p className="text-[10px] text-gray-400">ID: {user._id}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500">
            <FiX className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <section className="space-y-3">
            <p className="text-[11px] font-extrabold text-gray-800 uppercase tracking-wider">Profile</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Name"><input className={inputCls} value={form.name} onChange={set('name')} required /></Field>
              <Field label="Phone"><input className={inputCls} value={form.phone} onChange={set('phone')} required /></Field>
              <Field label="Email"><input type="email" className={inputCls} value={form.email} onChange={set('email')} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Toggle label="Account active" checked={form.isActive} onChange={setFlag('isActive')} />
              <Toggle label="Phone verified" checked={form.isPhoneVerified} onChange={setFlag('isPhoneVerified')} />
              <Toggle label="Email verified" checked={form.isEmailVerified} onChange={setFlag('isEmailVerified')} />
            </div>
          </section>

          <section className="space-y-3">
            <p className="text-[11px] font-extrabold text-gray-800 uppercase tracking-wider">Wallet &amp; Loyalty</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Wallet balance (₹)">
                <input type="number" min="0" step="0.01" className={`${inputCls} ${walletLocked ? 'opacity-60 cursor-not-allowed' : ''}`} value={form.walletBalance} onChange={set('walletBalance')} disabled={walletLocked}
                  title={walletLocked ? 'Use the Adjust wallet button in the users list' : undefined} />
              </Field>
              <Field label="Pending penalty (₹)"><input type="number" min="0" step="0.01" className={inputCls} value={form.walletPenalty} onChange={set('walletPenalty')} /></Field>
              <Field label="Loyalty points"><input type="number" min="0" step="1" className={inputCls} value={form.loyaltyPoints} onChange={set('loyaltyPoints')} /></Field>
            </div>
            {(balanceChanged || pointsChanged) && (
              <Field label="Reason for change (shown in user's history)">
                <input className={inputCls} value={form.adjustmentReason} onChange={set('adjustmentReason')} placeholder="e.g. Refund for failed payment" />
              </Field>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-extrabold text-gray-800 uppercase tracking-wider">Addresses</p>
              <button type="button" onClick={() => setAddresses((l) => [...l, emptyAddress()])} className="flex items-center gap-1 text-[11px] font-bold text-green-700 hover:underline">
                <FiPlus className="w-3 h-3" /> Add address
              </button>
            </div>
            {addresses.length === 0 && <p className="text-[11px] text-gray-400 italic">No addresses</p>}
            {addresses.map((a, i) => (
              <div key={i} className="p-3 border border-gray-200 rounded-xl space-y-2 bg-gray-50/50">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input className={inputCls} placeholder="Address line 1" value={a.addressLine1 || ''} onChange={(e) => setAddr(i, 'addressLine1', e.target.value)} />
                  <input className={inputCls} placeholder="Address line 2" value={a.addressLine2 || ''} onChange={(e) => setAddr(i, 'addressLine2', e.target.value)} />
                  <input className={inputCls} placeholder="City" value={a.city || ''} onChange={(e) => setAddr(i, 'city', e.target.value)} />
                  <input className={inputCls} placeholder="State" value={a.state || ''} onChange={(e) => setAddr(i, 'state', e.target.value)} />
                  <input className={inputCls} placeholder="Pincode" value={a.pincode || ''} onChange={(e) => setAddr(i, 'pincode', e.target.value)} />
                  <input className={inputCls} placeholder="Landmark" value={a.landmark || ''} onChange={(e) => setAddr(i, 'landmark', e.target.value)} />
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <select className="px-2 py-1 bg-white border border-gray-200 rounded-lg text-[11px]" value={a.type || 'home'} onChange={(e) => setAddr(i, 'type', e.target.value)}>
                      <option value="home">Home</option>
                      <option value="work">Work</option>
                      <option value="other">Other</option>
                    </select>
                    <label className="flex items-center gap-1.5 text-[11px] text-gray-600 cursor-pointer">
                      <input type="checkbox" checked={!!a.isDefault} onChange={(e) => setAddr(i, 'isDefault', e.target.checked)} className="accent-green-600" /> Default
                    </label>
                  </div>
                  <button type="button" onClick={() => setAddresses((l) => l.filter((_, idx) => idx !== i))} className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg">
                    <FiTrash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </section>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={saving} className="px-5 py-2 text-xs font-bold text-white bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-60">
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default EditUserModal;
