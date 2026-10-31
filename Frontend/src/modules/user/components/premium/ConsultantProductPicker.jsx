import React, { useState, useEffect } from 'react';
import api from '../../../../services/api';
import ConsultantPageRenderer from '../../../../components/consultant/ConsultantPageRenderer';

// IMAGE_CONSULTANT (serviceType 'image_base') set/product browse — shown on
// PremiumServiceDetailPage for this service type. Lets the customer pick the complete set and/or
// products from the admin's catalog (see admin ConsultantProductsPage.jsx) as reference for the
// consultant — (customers no longer pick products: the consultant builds the final bill at the visit) only the consultation fee is charged, not the picked items (see Booking.js's
// selectedConsultantProducts).
const ConsultantProductPicker = ({ categoryId, selectedProducts, onChangeSelectedProducts, onConsultation }) => {
  const [products, setProducts] = useState([]);
  const [page, setPage] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!categoryId) { setLoading(false); return; }
    const fetchPage = async () => {
      try {
        setLoading(true);
        // Page (set price + admin-built blocks) and products in one call — see the Page Builder tab.
        // Zone-wise prices: send the customer's saved zone (server falls back to their coordinates).
        const params = { categoryId };
        try {
          const zoneId = localStorage.getItem('user_zone_id');
          const lat = localStorage.getItem('user_lat');
          const lng = localStorage.getItem('user_lng');
          if (zoneId) params.zoneId = zoneId;
          if (lat && lng) { params.lat = lat; params.lng = lng; }
        } catch { /* storage unavailable — default prices apply */ }
        const res = await api.get('/public/consultant-page', { params });
        if (res.data.success) {
          setProducts(res.data.data?.products || []);
          setPage(res.data.data?.page || null);
          // Consultation fee/availability for this zone — the detail page prices the booking with it.
          if (res.data.data?.consultation) onConsultation?.(res.data.data.consultation);
        }
      } catch (error) {
        console.error('Error fetching consultant page:', error);
      } finally {
        setLoading(false);
      }
    };
    fetchPage();
  }, [categoryId]);

  const toggleProduct = (product) => {
    if (selectedProducts.some(p => p.productId === product._id)) {
      onChangeSelectedProducts(selectedProducts.filter(p => p.productId !== product._id));
    } else {
      onChangeSelectedProducts([
        ...selectedProducts,
        { productId: product._id, name: product.name, price: product.price || 0, image: product.images?.[0]?.url || '', quantity: 1 }
      ]);
    }
  };

  // The complete set is one extra entry flagged isSet (no productId) — see Booking.selectedConsultantProducts.
  const setSelected = selectedProducts.some(p => p.isSet);
  const toggleSet = () => {
    if (setSelected) {
      onChangeSelectedProducts(selectedProducts.filter(p => !p.isSet));
    } else {
      onChangeSelectedProducts([
        ...selectedProducts,
        { isSet: true, name: page?.setTitle || 'Complete set', price: page?.setPrice || 0, image: page?.setImages?.[0] || '', quantity: 1 }
      ]);
    }
  };

  const updateProductQuantity = (productId, delta) => {
    onChangeSelectedProducts(selectedProducts
      .map((p) => String(p.productId) === String(productId) ? { ...p, quantity: (p.quantity || 1) + delta } : p)
      .filter((p) => p.isSet || (p.quantity || 0) > 0));
  };

  const updateSetQuantity = (delta) => {
    onChangeSelectedProducts(selectedProducts
      .map((p) => p.isSet ? { ...p, quantity: (p.quantity || 1) + delta } : p)
      .filter((p) => !p.isSet || (p.quantity || 0) > 0));
  };

  if (loading) return null;

  return (
    <div className="mt-5 md:mt-8 space-y-5 md:space-y-6">
      <ConsultantPageRenderer
        page={page}
        products={products}
        interactive={false}
        showHowItWorks
        selectedProducts={selectedProducts}
        onToggleProduct={toggleProduct}
        onUpdateProductQuantity={updateProductQuantity}
        setSelected={setSelected}
        onToggleSet={toggleSet}
        onUpdateSetQuantity={updateSetQuantity}
      />
    </div>
  );
};

export default ConsultantProductPicker;
