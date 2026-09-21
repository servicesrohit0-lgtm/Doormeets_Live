// Service.serviceType → how the admin sees it. A Normal-template service is stored as 'package_base',
// so the two share one option.
export const SERVICE_TYPE_OPTIONS = [
  { value: 'minute_base', label: 'Minute based' },
  { value: 'package_base', label: 'Package / Normal service' },
  { value: 'subscription_base', label: 'Subscription based' },
  { value: 'image_base', label: 'Image based (Consultant)' },
  { value: 'multi_visit', label: 'Multi visit' },
  { value: 'dynamic_base', label: 'Dynamic' }
];

const BADGE = {
  minute_base: 'bg-blue-50 text-blue-700 border-blue-200',
  package_base: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  subscription_base: 'bg-violet-50 text-violet-700 border-violet-200',
  image_base: 'bg-purple-50 text-purple-700 border-purple-200',
  multi_visit: 'bg-orange-50 text-orange-700 border-orange-200',
  dynamic_base: 'bg-gray-50 text-gray-600 border-gray-200'
};

export const serviceTypeLabel = (t) => SERVICE_TYPE_OPTIONS.find((o) => o.value === t)?.label || '';
export const serviceTypeBadgeClass = (t) => BADGE[t] || BADGE.dynamic_base;
