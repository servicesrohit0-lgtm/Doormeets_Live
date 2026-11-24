import React, { useEffect, useState } from 'react';
import { FiCheck, FiUsers, FiAward } from 'react-icons/fi';
import api from '../../../../services/api';
import { Field, SelectBox, TextArea, FileBox, PrimaryButton, PageHead, showError, BRAND, StepFooter } from './ui';

/** Page 4: professions (as many as they do), team or individual, years of experience, an optional proof photo, and a note about their work. */
const StepWork = ({ form, setForm, config, account, onDone, onBack }) => {
  const [professions, setProfessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const clearError = (k) => setErrors((e) => (e[k] ? { ...e, [k]: '' } : e));

  useEffect(() => {
    api.get('/public/professions')
      .then((r) => setProfessions(r.data?.data || []))
      .catch(() => showError('Could not load the professions'))
      .finally(() => setLoading(false));
  }, []);

  const toggle = (id) => {
    clearError('professions');
    setForm((f) => ({ ...f, professionIds: f.professionIds.includes(id) ? f.professionIds.filter((p) => p !== id) : [...f.professionIds, id] }));
  };

  const next = async () => {
    const e = {};
    if (!form.professionIds.length) e.professions = 'Please select at least one profession';
    if (!form.workType) e.workType = 'Please choose Individual or Work as a team';
    if (!form.experienceRange) e.experienceRange = 'Please select your work experience';
    setErrors(e);
    const first = Object.values(e)[0];
    if (first) return showError(first);
    if (!account) return onDone(); // saved with the registration on the last page
    setSaving(true);
    try {
      await api.put('/vendors/registration/work', {
        professionIds: form.professionIds,
        workType: form.workType,
        experienceRange: form.experienceRange,
        workDescription: form.workDescription,
        experienceProof: form.experienceProof || ''
      });
      onDone();
    } catch (err) {
      showError(err.response?.data?.message || 'Could not save your work details');
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-5">
      <PageHead title="Your profession" subtitle="Select every kind of work you do. You will receive jobs for the services under these professions." />

      <div className={errors.professions ? 'rounded-2xl border border-red-500 bg-red-50/40 p-2 ring-1 ring-red-500' : ''}>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Profession</p>
          {form.professionIds.length > 0 && <span className="text-[10px] font-bold" style={{ color: BRAND }}>{form.professionIds.length} selected</span>}
        </div>
        {loading ? (
          <p className="py-6 text-center text-sm text-gray-400">Loading professions...</p>
        ) : professions.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-400">No professions available right now.</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {professions.map((p) => {
              const on = form.professionIds.includes(p._id);
              return (
                <button
                  key={p._id} type="button" onClick={() => toggle(p._id)}
                  className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition-all active:scale-[0.99] ${on ? 'border-[#B33A35] bg-[#B33A35]/5' : 'border-gray-200 bg-white hover:border-gray-300'}`}
                >
                  <span className={`text-sm font-semibold ${on ? 'text-[#B33A35]' : 'text-gray-800'}`}>{p.name}</span>
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${on ? 'border-[#B33A35] bg-[#B33A35] text-white' : 'border-gray-300 bg-white'}`}>
                    {on && <FiCheck className="h-3.5 w-3.5 stroke-[3]" />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {errors.professions && <p className="mt-2 px-1 text-[11px] font-medium text-red-500">{errors.professions}</p>}
      </div>

      <Field label="Work as" error={errors.workType}>
        <SelectBox icon={FiUsers} placeholder="Team or individual" value={form.workType} invalid={!!errors.workType}
          onChange={(v) => { clearError('workType'); setForm((f) => ({ ...f, workType: v })); }} options={config?.workTypes || []} />
      </Field>

      <Field label="Work experience" error={errors.experienceRange}>
        <SelectBox icon={FiAward} placeholder="Select your experience" value={form.experienceRange} invalid={!!errors.experienceRange}
          onChange={(v) => { clearError('experienceRange'); setForm((f) => ({ ...f, experienceRange: v })); }} options={config?.experienceOptions || []} />
      </Field>

      <FileBox label="Experience proof" optional accept="image/*" value={form.experienceProof}
        onChange={(v) => setForm((f) => ({ ...f, experienceProof: v }))}
        hint="A photo of your past work, a certificate or an ID card that shows your experience" />

      <Field label="About your work" optional hint="Tell us what you have done so far: types of jobs, tools you use, areas you cover.">
        <TextArea rows={4} maxLength={1000} value={form.workDescription || ''} placeholder="Write a few lines about your work"
          onChange={(e) => setForm((f) => ({ ...f, workDescription: e.target.value }))} />
      </Field>

      <StepFooter onBack={onBack}>
        <PrimaryButton type="button" loading={saving} onClick={next}>Next</PrimaryButton>
      </StepFooter>
    </div>
  );
};

export default StepWork;
