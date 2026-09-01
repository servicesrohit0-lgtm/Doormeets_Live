import React, { useState, useEffect } from 'react';
import { FiCheck, FiImage, FiUpload, FiX } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';

// IMAGE_CONSULTANT (serviceType 'image_base') product browse + upload — shown on
// PremiumServiceDetailPage for this service type. Lets the customer pick products from the
// admin's ConsultantProduct catalog (see admin ConsultantProductsPage.jsx) and/or upload photos
// of their own space, both purely informational for the vendor doing the consultation — nothing
// here is purchased directly (see Booking.js's selectedConsultantProducts/customerUploadedImages).
const ConsultantProductPicker = ({ categoryId, selectedProducts, onChangeSelectedProducts, uploadedImages, onChangeUploadedImages }) => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!categoryId) { setLoading(false); return; }
    const fetchProducts = async () => {
      try {
        setLoading(true);
        const res = await api.get('/public/consultant-products', { params: { categoryId } });
        if (res.data.success) setProducts(res.data.data || []);
      } catch (error) {
        console.error('Error fetching consultant products:', error);
      } finally {
        setLoading(false);
      }
    };
    fetchProducts();
  }, [categoryId]);

  const isSelected = (product) => selectedProducts.some(p => p.productId === product._id);

  const toggleProduct = (product) => {
    if (isSelected(product)) {
      onChangeSelectedProducts(selectedProducts.filter(p => p.productId !== product._id));
    } else {
      onChangeSelectedProducts([
        ...selectedProducts,
        { productId: product._id, name: product.name, price: product.price || 0, image: product.images?.[0]?.url || '' }
      ]);
    }
  };

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const { uploadToCloudinary } = await import('../../../../utils/cloudinaryUpload');
      const url = await uploadToCloudinary(file, 'consultation_uploads');
      onChangeUploadedImages([...uploadedImages, url]);
    } catch (error) {
      console.error('Consultation image upload error:', error);
      toast.error('Image upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const removeUploadedImage = (idx) => {
    onChangeUploadedImages(uploadedImages.filter((_, i) => i !== idx));
  };

  if (loading) return null;

  return (
    <div className="mt-5 md:mt-8 space-y-5 md:space-y-6">
      {products.length > 0 && (
        <div className="space-y-3 md:space-y-4">
          <h2 className="text-base font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Choose what you have in mind
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Select any that match — the vendor will use these as reference during your consultation.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {products.map((product) => {
              const selected = isSelected(product);
              return (
                <button
                  type="button"
                  key={product._id}
                  onClick={() => toggleProduct(product)}
                  className="relative text-left rounded-xl overflow-hidden border transition-all"
                  style={{
                    borderColor: selected ? 'var(--primary)' : 'var(--border)',
                    boxShadow: selected ? '0 0 0 2px var(--primary)' : 'none'
                  }}
                >
                  <div className="aspect-square bg-gray-50 flex items-center justify-center overflow-hidden">
                    {product.images?.[0]?.url ? (
                      <img src={product.images[0].url} alt={product.name} className="w-full h-full object-cover" />
                    ) : (
                      <FiImage className="w-6 h-6 text-gray-300" />
                    )}
                    {selected && (
                      <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center text-white" style={{ background: 'var(--primary)' }}>
                        <FiCheck className="w-3 h-3" />
                      </div>
                    )}
                  </div>
                  <div className="px-2 py-1.5">
                    <p className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{product.name}</p>
                    {product.price > 0 && (
                      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>₹{product.price.toLocaleString()}</p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-3">
        <h2 className="text-base font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
          Upload photos of your space (optional)
        </h2>
        <div className="grid grid-cols-4 gap-2">
          {uploadedImages.map((url, idx) => (
            <div key={idx} className="relative aspect-square rounded-lg overflow-hidden border" style={{ borderColor: 'var(--border)' }}>
              <img src={url} alt="" className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={() => removeUploadedImage(idx)}
                className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center"
              >
                <FiX className="w-3 h-3" />
              </button>
            </div>
          ))}
          <label className="aspect-square rounded-lg border-2 border-dashed flex items-center justify-center cursor-pointer" style={{ borderColor: 'var(--border)' }}>
            {uploading ? (
              <div className="animate-spin rounded-full h-4 w-4 border-b-2" style={{ borderColor: 'var(--primary)' }}></div>
            ) : (
              <FiUpload className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
            )}
            <input type="file" accept="image/*" onChange={handleUpload} className="hidden" disabled={uploading} />
          </label>
        </div>
      </div>
    </div>
  );
};

export default ConsultantProductPicker;
