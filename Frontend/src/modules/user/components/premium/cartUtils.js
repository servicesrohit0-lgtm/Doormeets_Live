export const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = String(url).replace('/api/upload', '/upload');
  if (clean.startsWith('http')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

export const buildCartItemData = ({ service, category = null, brand = null }) => {
  const discount = Number(service?.discountPrice);
  const base = Number(service?.basePrice || service?.price || 0);

  let price = base;
  let originalPrice = null;

  if (discount > 0 && discount < base) {
    price = discount;
    originalPrice = base > 0 ? base : null;
  } else if (base > 0) {
    price = base;
    originalPrice = null;
  } else if (discount > 0) {
    price = discount;
    originalPrice = null;
  }

  return {
    serviceId: service?.id || service?._id,
    categoryId: category?.id || category?._id || service?.categoryId || null,
    title: service?.title || '',
    description: service?.description || '',
    icon: toAssetUrl(service?.icon || service?.image || ''),
    category: category?.title || service?.category || service?.categoryTitle || 'Service',
    categoryTitle: category?.title || service?.category || service?.categoryTitle || 'Service',
    categoryIcon: toAssetUrl(category?.homeIconUrl || category?.iconUrl || category?.icon || ''),
    sectionId: brand?.id || brand?._id || service?.brandId || null,
    sectionTitle: brand?.title || brand?.businessName || service?.brand?.title || '',
    sectionIcon: toAssetUrl(brand?.iconUrl || brand?.icon || service?.brand?.icon || ''),
    price,
    originalPrice,
    unitPrice: price,
    serviceCount: 1,
    // Real admin-set values only — never fabricate a placeholder rating/review count. A cart
    // line with nothing real to show should render as "no rating yet", not a made-up "4.8".
    rating: service?.rating || null,
    reviews: service?.reviews || service?.reviewsCount || service?.ratingCount || null,
    vendorId: service?.vendorId || brand?.vendorId || null,
    isPriceDisclosed: service?.isPriceDisclosed !== false,
    serviceType: service?.serviceType || 'package_base',
    isConsultation: service?.serviceType === 'image_base' || service?.isConsultation === true,
    workflow: service?.workflow || null,
    card: {
      title: service?.title || '',
      subtitle: service?.description || '',
      price,
      originalPrice,
      duration: service?.duration || '',
      description: service?.description || '',
      imageUrl: toAssetUrl(service?.icon || service?.image || ''),
      features: service?.features || []
    }
  };
};
