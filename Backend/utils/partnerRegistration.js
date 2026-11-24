/**
 * Partner (vendor) registration: the fixed choices shown on the registration pages, and the
 * wording shown on the last page when admin has not written their own yet.
 */
const EXPERIENCE_OPTIONS = [
  { value: 'lt1', label: 'Less than 1 year', years: 0 },
  { value: '1-2', label: '1-2 years', years: 1 },
  { value: '3-4', label: '3-4 years', years: 3 },
  { value: '5-7', label: '5-7 years', years: 5 },
  { value: '7-9', label: '7-9 years', years: 7 },
  { value: '10-15', label: '10-15 years', years: 10 }
];

const WORK_TYPES = [
  { value: 'individual', label: 'Individual' },
  { value: 'team', label: 'Work as a team' }
];

const DEFAULT_CONSENT_TITLE = 'Partner declaration';
const DEFAULT_CONSENT_TEXT = 'I confirm that every detail and document I have given is true and belongs to me. I agree to the Terms & Conditions and the Privacy Policy of Doormeets, and I understand that my account is activated only after the Doormeets team has verified and approved it.';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

module.exports = { EXPERIENCE_OPTIONS, WORK_TYPES, DEFAULT_CONSENT_TITLE, DEFAULT_CONSENT_TEXT, GSTIN_REGEX };
