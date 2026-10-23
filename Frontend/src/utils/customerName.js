// Before a vendor accepts a job only the customer's FIRST name is shown ("Rahul Kumar Sharma" -> "Rahul").
// A leading title (Mr, Mrs, Dr, Shri ...) is skipped. Same rule as Backend/utils/customerPrivacy.js.
const TITLE_RE = /^(mr|mrs|ms|miss|dr|prof|shri|smt|sri|shrimati|kumari)\.?$/i;

export const firstNameOnly = (fullName, fallback = 'Customer') => {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  const real = parts.find((p, i) => !(TITLE_RE.test(p) && i < parts.length - 1));
  return real || parts[0];
};
