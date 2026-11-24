import React, { useEffect, useState } from 'react';
import { FiCheck, FiUsers, FiAward } from 'react-icons/fi';
import api from '../../../../services/api';
import { Field, SelectBox, TextArea, PrimaryButton, BackButton, PageHead, showError, BRAND, StepFooter } from './ui';

/** Page 4: professions (as many as they do), team or individual, years of experience, and a note about their work. */
const StepWork = ({ form, setForm, config, account, onDone, onBack }) => {
  const [professions, setProfessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/public/professions')
      .then((r) => setProfessions(r.data?.data || []))
      .catch(() => showError('Could not load the professions'))
      .finally(() => setLoading(false));
  }, []);

  const toggle = (id) => setForm((f) => ({ ...f, professionIds: f.professionIds.includes(id) ? f.professionIds.filter((p) => p !== id) : [...f.professionIds, id] }));

  const next = async () => {
    if (!form.professionIds.length) return showError('Please select at least one profession');
    if (!form.workType) return showError('Please choose Individual or Work as a team');
    if (!form.experienceRange) return showError('Please select your work experience');
    if (!account) return onDone(); // saved with the registration on the last page
    setSaving(true);
    try {
      await api.put('/vendors/registration/work', {
        professionIds: form.professionIds,
        workType: form.workType,
        experienceRange: form.experienceRange,
        workDescription: form.workDescription
      });
      onDone();
    } catch (err) {
      showError(err.response?.data?.message || 'Could not save your work details');
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-5">
      <PageHead title="Your profession" subtitle="Select every kind of work you do. You will receive jobs for the services under these professions." />

      <div>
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
      </div>

      <Field label="Work as">
        <SelectBox icon={FiUsers} placeholder="Team or individual" value={form.workType}
          onChange={(v) => setForm((f) => ({ ...f, workType: v }))} options={config?.workTypes || []} />
      </Field>

      <Field label="Work experience">
        <SelectBox icon={FiAward} placeholder="Select your experience" value={form.experienceRange}
          onChange={(v) => setForm((f) => ({ ...f, experienceRange: v }))} options={config?.experienceOptions || []} />
      </Field>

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
