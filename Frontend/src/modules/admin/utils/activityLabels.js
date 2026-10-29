/**
 * Plain-language names for the activity log (Admin Management → Activity Logs): which part of Settings
 * was changed, what each field is called, and how its value reads ("On", "30 seconds", "₹500").
 * The section list matches SETTINGS_SECTIONS in Backend/utils/adminAccess/activityLog.js.
 */

const SETTINGS_SECTIONS = [
  [/^loginReminder/, 'Login Reminder'],
  [/^numberMasking/, 'Number Masking'],
  [/^(minuteSlots|minuteSlotInterval|minuteWholeDay|slots|slotInterval|sameDaySlot)/i, 'Booking Slots'],
  [/^(razorpay|isOnlinePaymentEnabled|codAdvance)/, 'Payments'],
  [/^(cloudinary|storageProvider)/, 'File Storage'],
  [/^reviewerKudwa/, 'App Store Review Mode'],
  [/^(company|invoice|partnerInvoice|sacCode|platformSacCode)/, 'Company & Invoice'],
  [/^(serviceGst|partsGst|vendorCgst|vendorSgst|vendorTaxRates|tds)/, 'GST & Tax'],
  [/^(support|twitterUrl|instagramUrl|youtubeUrl|linkedinUrl)/, 'Support & Social Links'],
  [/^(privacyPolicy|termsAndConditions)$/, 'Privacy & Terms'],
  [/^(instantBooking|isInstantBookingEnabled|showArrivalTime)/, 'Instant Booking'],
  [/^loyaltyPoints/, 'Loyalty Points'],
  [/^(referral|shopReferral)/, 'Referrals'],
  [/^(commission|platformFee)/, 'Commission & Platform Fees'],
  [/^mcq/, 'MCQ Test'],
  [/^policeVerification/, 'Police Verification'],
  [/^(cancellationPenalty|visitedCharges)/, 'Cancellation & Visit Charges'],
  [/^(maxSearchTime|waveDuration|searchRadius)/, 'Vendor Search'],
  [/^(vendorBusy|vendorStale|vendorCashLimit|walletCredit|maxWalletUsage)/, 'Vendors & Wallet'],
  [/^(rescheduleResponse|bookingReminder)/, 'Booking Reminders'],
  [/^levelConfig$/, 'Vendor Levels'],
  [/^aboutPageConfig$/, 'About Page'],
  [/^cancellationPageConfig$/, 'Cancellation Policy Page'],
  [/^userPlanPageConfig$/, 'Plans Page']
];

const FIELD_LABELS = {
  loginReminderEnabled: 'Login reminder',
  loginReminderIntervalSeconds: 'Show the reminder every',
  numberMaskingEnabled: 'Number masking',
  numberMaskingIvrNumber: 'IVR number',
  numberMaskingIvrId: 'IVR ID',
  isOnlinePaymentEnabled: 'Online payment',
  reviewerKudwaZoneEnabled: 'App Store review mode',
  storageProvider: 'File storage',
  minuteWholeDayEnabled: 'Whole Day option',
  slotsStartTime: 'First booking slot',
  slotsEndTime: 'Last booking slot',
  slotIntervalGap: 'Gap between slots',
  minuteSlotsStartTime: 'First slot (minute based)',
  minuteSlotsEndTime: 'Last slot (minute based)',
  minuteSlotIntervalGap: 'Gap between slots (minute based)',
  mcqTimeLimitMinutes: 'MCQ test time limit',
  isInstantBookingEnabled: 'Instant booking',
  cancellationPenalty: 'Cancellation charge',
  visitedCharges: 'Visit charge',
  searchRadius: 'Vendor search radius'
};

export const isSettingsPath = (path) => /^\/api\/admin\/settings\/?$/.test(path || '');

export const settingsSections = (body) => {
  const names = [];
  Object.keys(body && typeof body === 'object' && !Array.isArray(body) ? body : {}).forEach((k) => {
    const name = (SETTINGS_SECTIONS.find(([re]) => re.test(k)) || [null, 'General'])[1];
    if (!names.includes(name)) names.push(name);
  });
  return names;
};

const humanize = (key) => String(key)
  .replace(/^is(?=[A-Z])/, '')
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/[_-]+/g, ' ')
  .trim()
  .toLowerCase()
  .replace(/^./, (c) => c.toUpperCase());

export const fieldLabel = (key) => FIELD_LABELS[key] || humanize(key);

export const formatValue = (key, v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (v === '[hidden]') return 'hidden';
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  if (typeof v === 'number') {
    if (/Seconds$/.test(key)) return `${v} second${v === 1 ? '' : 's'}`;
    if (/(Minutes|Gap)$/.test(key)) return `${v} min`;
    if (/Hours$/.test(key)) return `${v} hr`;
    if (/Days$/.test(key)) return `${v} day${v === 1 ? '' : 's'}`;
    if (/(Percentage|Percent)$/.test(key)) return `${v}%`;
    if (/(Charge|Charges|Penalty|Fee|Price|Amount|Limit|Value|Reward)/.test(key)) return `₹${v.toLocaleString('en-IN')}`;
    if (/Radius$/.test(key)) return `${v} km`;
    return String(v);
  }
  if (typeof v === 'string') return v.length > 80 ? `${v.slice(0, 80)}…` : v;
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? '' : 's'}`;
  const json = JSON.stringify(v);
  return json.length > 80 ? `${json.slice(0, 80)}…` : json;
};
