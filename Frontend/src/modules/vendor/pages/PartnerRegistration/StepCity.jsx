import React, { useState } from 'react';
import { FiCheck, FiMapPin } from 'react-icons/fi';
import api from '../../../../services/api';
import { PrimaryButton, BackButton, PageHead, showError, BRAND, StepFooter } from './ui';

/** Page 2: the city, and the zones of that city the partner wants to work in. Zones are given after admin approval. */
const StepCity = ({ form, setForm, config, account, onDone, onBack }) => {
  const [saving, setSaving] = useState(false);
  const cities = config?.cities || [];
  const city = cities.find((c) => c._id === form.cityId);

  const pickCity = (id) => setForm((f) => ({ ...f, cityId: id, zoneIds: f.cityId === id ? f.zoneIds : [] }));
  const toggleZone = (id) => setForm((f) => ({ ...f, zoneIds: f.zoneIds.includes(id) ? f.zoneIds.filter((z) => z !== id) : [...f.zoneIds, id] }));

  const next = async () => {
    if (!city) return showError('Please select your city');
    if (!form.zoneIds.length) return showError('Please select at least one zone');
    if (!account) return onDone(); // saved with the account on the next page
    setSaving(true);
    try {
      await api.put('/vendors/registration/city', { cityId: form.cityId, zoneIds: form.zoneIds });
      onDone();
    } catch (err) {
      showError(err.response?.data?.message || 'Could not save your city');
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-5">
      <PageHead title="Select your city" subtitle="Choose the city you will work in, then the zones you want. Your zones are assigned once the Doormeets team approves your application." />

      {!config ? (
        <p className="py-8 text-center text-sm text-gray-400">Loading cities...</p>
      ) : cities.length === 0 ? (
        <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4 text-xs leading-relaxed text-amber-800">
          Registration is not open in any city right now. Please contact Doormeets support.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            {cities.map((c) => {
              const on = c._id === form.cityId;
              return (
                <button
                  key={c._id} type="button" onClick={() => pickCity(c._id)}
                  className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left transition-all active:scale-[0.98] ${on ? 'border-[#B33A35] bg-[#B33A35]/5 ring-1 ring-[#B33A35]' : 'border-gray-200 bg-white hover:border-gray-300'}`}
                >
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${on ? 'bg-[#B33A35] text-white' : 'bg-gray-100 text-gray-500'}`}><FiMapPin className="h-4 w-4" /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-gray-900">{c.name}</span>
                    {c.state && <span className="block truncate text-[11px] text-gray-500">{c.state}</span>}
                  </span>
                </button>
              );
            })}
          </div>

          {city && (
            <div className="animate-fade-in">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Zones in {city.name}</p>
                {form.zoneIds.length > 0 && <span className="text-[10px] font-bold" style={{ color: BRAND }}>{form.zoneIds.length} selected</span>}
              </div>
              <div className="space-y-2">
                {city.zones.map((z) => {
                  const on = form.zoneIds.includes(z._id);
                  return (
                    <button
                      key={z._id} type="button" onClick={() => toggleZone(z._id)}
                      className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition-all ${on ? 'border-[#B33A35] bg-[#B33A35]/5' : 'border-gray-200 bg-white hover:border-gray-300'}`}
                    >
                      <span className={`text-sm font-semibold ${on ? 'text-[#B33A35]' : 'text-gray-800'}`}>{z.name}</span>
                      <span className={`flex h-5 w-5 items-center justify-center rounded-md border ${on ? 'border-[#B33A35] bg-[#B33A35] text-white' : 'border-gray-300 bg-white'}`}>
                        {on && <FiCheck className="h-3.5 w-3.5 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      <StepFooter onBack={onBack}>
        <PrimaryButton type="button" loading={saving} disabled={!city || !form.zoneIds.length} onClick={next}>Next</PrimaryButton>
      </StepFooter>
    </div>
  );
};

export default StepCity;
