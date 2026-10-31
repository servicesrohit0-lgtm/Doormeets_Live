import { toast } from 'react-hot-toast';

// Shared by the three interior catalog pages: Master Product -> Product -> Element.

export const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

export const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = String(url).replace('/api/upload', '/upload');
  if (clean.startsWith('http') || clean.startsWith('data:')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

export const share = (title) => {
  if (navigator.share) {
    navigator.share({ title, url: window.location.href }).catch(() => {});
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(window.location.href).then(() => toast.success('Link copied to clipboard!'));
  }
};

/**
 * Put the consultation of a Master Product's category in the cart and go to checkout. The elements
 * the customer looked at travel with the booking (Booking.selectedConsultantProducts) so the
 * consultant knows what they have in mind. Same shape the old category page sends.
 */
export const bookConsultation = async ({ addToCart, navigate, consultation, title, image, elements = [] }) => {
  if (!consultation?.serviceId) {
    toast.error('Consultation booking is not available for this design yet.');
    return;
  }
  if (consultation.available === false) {
    toast.error('Consultation booking is not available in your area yet.');
    return;
  }
  const fee = Number(consultation.fee) || 0;
  const selectedConsultantProducts = elements.map((e) => ({
    productId: e._id,
    name: e.name,
    price: Number(e.price) || 0,
    image: e.images?.[0]?.url || '',
    quantity: Math.max(1, Number(e.line?.quantity) || 1)
  }));

  const directItem = {
    serviceId: consultation.serviceId,
    categoryId: consultation.categoryId,
    title: `${title} Consultation`,
    price: fee,
    unitPrice: fee,
    originalPrice: fee,
    image: image || '',
    quantity: 1,
    serviceType: 'image_base',
    isConsultation: true,
    selectedConsultantProducts,
    card: { title: `${title} Consultation`, price: fee, originalPrice: fee },
    dynamicFields: selectedConsultantProducts.length > 0 ? [
      { name: 'Selected Elements', label: 'Selected Elements', value: selectedConsultantProducts.map((p) => p.name).join(', ') }
    ] : []
  };

  try {
    await addToCart(directItem);
    navigate('/user/checkout');
  } catch (err) {
    navigate('/user/checkout', { state: { directItem } });
  }
};
