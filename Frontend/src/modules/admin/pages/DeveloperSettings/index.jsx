import { useState } from 'react';
import { FiAlertTriangle, FiLoader, FiTrash2 } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { clearDevelopmentData } from '../../services/settingsService';

const DeveloperSettings = () => {
  const [confirmation, setConfirmation] = useState('');
  const [isClearing, setIsClearing] = useState(false);
  const [result, setResult] = useState(null);

  const isConfirmed = confirmation.trim().toUpperCase() === 'CLEAR';

  const handleClear = async () => {
    if (!isConfirmed) {
      toast.error('Type CLEAR to enable this action.');
      return;
    }

    setIsClearing(true);
    setResult(null);
    try {
      const response = await clearDevelopmentData();
      setResult(response);
      setConfirmation('');
      toast.success('Development booking and payment data cleared.');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not clear development data.');
    } finally {
      setIsClearing(false);
    }
  };

  const deletedCount = result ? Object.values(result.deleted || {}).reduce((total, count) => total + count, 0) : 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-amber-700">Super Admin Only</p>
        <h1 className="mt-1 text-3xl font-bold text-slate-900">Dev Settings</h1>
        <p className="mt-2 text-slate-600">Reset booking and payment-flow data before a new finance test run.</p>
      </div>

      <section className="rounded-2xl border border-red-200 bg-red-50 p-5 shadow-sm sm:p-7">
        <div className="flex gap-3">
          <div className="mt-0.5 rounded-full bg-red-100 p-2 text-red-700"><FiAlertTriangle /></div>
          <div>
            <h2 className="text-lg font-bold text-red-950">Clear booking and payment history</h2>
            <p className="mt-1 text-sm leading-6 text-red-800">
              This permanently deletes bookings, bills, invoices, transactions, settlements, withdrawals, earnings reports, and related reviews. It resets user, vendor, worker, and shop-owner wallet amounts to zero.
            </p>
            <p className="mt-2 text-sm font-medium text-red-900">Accounts, services, categories, plans, and settings are kept.</p>
          </div>
        </div>

        <div className="mt-6 max-w-md">
          <label htmlFor="clear-confirmation" className="block text-sm font-semibold text-slate-800">Type CLEAR to enable the button</label>
          <input
            id="clear-confirmation"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value.toUpperCase())}
            placeholder="CLEAR"
            autoComplete="off"
            className="mt-2 w-full rounded-lg border border-red-300 bg-white px-3 py-2.5 font-mono text-sm uppercase outline-none transition focus:border-red-600 focus:ring-2 focus:ring-red-200"
          />
          <button
            type="button"
            onClick={handleClear}
            disabled={!isConfirmed || isClearing}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isClearing ? <FiLoader className="animate-spin" /> : <FiTrash2 />}
            {isClearing ? 'Clearing...' : 'Clear'}
          </button>
        </div>
      </section>

      {result && (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-950">
          <h2 className="font-bold">Reset complete</h2>
          <p className="mt-1">Removed {deletedCount} history records and reset {Object.values(result.walletsReset || {}).reduce((total, count) => total + count, 0)} account wallets.</p>
        </section>
      )}
    </div>
  );
};

export default DeveloperSettings;
