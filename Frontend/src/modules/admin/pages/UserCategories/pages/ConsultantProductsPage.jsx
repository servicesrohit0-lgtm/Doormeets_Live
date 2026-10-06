import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { FiPlus, FiEdit2, FiTrash2, FiX, FiImage, FiSearch, FiLayers } from 'react-icons/fi';
import api from '../../../../../services/api';
import { uploadToCloudinaryFull } from '../../../../../utils/cloudinaryUpload';
import ConsultantElementPageBuilderModal from './ConsultantElementPageBuilderModal';

const emptyForm = { name: '', description: '', price: '', images: [] };

// Admin catalog manager for an IMAGE_CONSULTANT category's products (e.g. sofa models a customer
// browses before booking a consultant visit). Modeled on PaintProductsPage.jsx's image-gallery
// grid, stripped of the paint-domain fields — this catalog is generic name+price+images[].
// Own category picker (scoped to this template) since a template can hold several categories,
// same pattern CategoriesPage.jsx uses to scope by filterTemplateId.
const ConsultantProductsPage = ({ filterTemplateId, zones = [] }) => {
  const [categories, setCategories] = useState([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [builderProduct, setBuilderProduct] = useState(null);
  const [editingProduct, setEditingProduct] = useState(null);
  const [formValues, setFormValues] = useState(emptyForm);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    const fetchCategories = async () => {
      try {
        const res = await api.get('/admin/categories');
        // /admin/categories returns `id` (not `_id`); normalise so the category id is never undefined.
        const all = (res.data.categories || res.data.data || []).map((c) => ({ ...c, _id: c._id || c.id }));
        const scoped = filterTemplateId
          ? all.filter(c => String(c.templateId || c.template || '') === String(filterTemplateId))
          : all;
        setCategories(scoped);
        setSelectedCategoryId(prev => prev || scoped[0]?._id || '');
      } catch (error) {
        console.error('Error fetching categories:', error);
      }
    };
    fetchCategories();
  }, [filterTemplateId]);

  const fetchProducts = useCallback(async () => {
    if (!selectedCategoryId) { setProducts([]); setLoading(false); return; }
    try {
      setLoading(true);
      const res = await api.get('/admin/consultant-products', {
        params: { categoryId: selectedCategoryId, search: search.trim() || undefined, limit: 100 }
      });
      if (res.data.success) setProducts(res.data.data || []);
    } catch (error) {
      console.error('Error fetching consultant products:', error);
      toast.error('Failed to load products');
    } finally {
      setLoading(false);
    }
  }, [selectedCategoryId, search]);

  useEffect(() => { fetchProducts(); }, [fetchProducts]);

  const openCreateModal = () => {
    setEditingProduct(null);
    setFormValues(emptyForm);
    setSaveError('');
    setIsModalOpen(true);
  };

  const openEditModal = (product) => {
    setEditingProduct(product);
    setSaveError('');
    setFormValues({
      name: product.name || '',
      description: product.description || '',
      price: product.price ?? '',
      images: product.images || []
    });
    setIsModalOpen(true);
  };

  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    try {
      setUploadingImage(true);
      const uploadPromises = files.map(file => uploadToCloudinaryFull(file, 'consultant_products'));
      const results = await Promise.all(uploadPromises);
      const newImages = results.map(r => ({ url: r.secure_url, publicId: r.public_id }));
      setFormValues(prev => ({
        ...prev,
        images: [...prev.images, ...newImages]
      }));
      toast.success(`${files.length} image(s) uploaded successfully`);
    } catch (error) {
      console.error('Image upload error:', error);
      toast.error('Image upload failed');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleDeleteImage = (index) => {
    setFormValues(prev => ({ ...prev, images: prev.images.filter((_, i) => i !== index) }));
  };

  const handleSave = async () => {
    // The dropdown shows its first option even while the state is still empty (e.g. before the
    // category list finished loading), so never send an empty categoryId — the API answers 400.
    const categoryId = selectedCategoryId || categories[0]?._id;
    if (!categoryId) return toast.error('Select a category first');
    if (!formValues.name.trim()) return toast.error('Product name is required');
    if (formValues.price !== '' && parseFloat(formValues.price) < 0) return toast.error('Price cannot be negative');

    try {
      setSaving(true);
      setSaveError('');
      const payload = {
        categoryId,
        name: formValues.name.trim(),
        description: formValues.description.trim(),
        price: formValues.price === '' ? 0 : parseFloat(formValues.price),
        images: formValues.images
      };
      const res = editingProduct
        ? await api.put(`/admin/consultant-products/${editingProduct._id}`, payload)
        : await api.post('/admin/consultant-products', payload);

      if (res.data.success) {
        toast.success(editingProduct ? 'Product updated' : 'Product created');
        setIsModalOpen(false);
        fetchProducts();
      } else {
        toast.error(res.data.message || 'Save failed');
      }
    } catch (error) {
      console.error('Save consultant product error:', error.response?.status, error.response?.data || error);
      const msg = error.response?.data?.message || error.message || 'Save failed';
      setSaveError(msg); // shown inside the modal too — the toast alone was easy to miss
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handlePageBuilderSave = async (data) => {
    const categoryId = selectedCategoryId || categories[0]?._id;
    if (!categoryId) throw new Error('Select a category first');
    const payload = {
      ...data,
      categoryId
    };
    const res = data._id
      ? await api.put(`/admin/consultant-products/${data._id}`, payload)
      : await api.post('/admin/consultant-products', payload);
    if (res.data.success) {
      fetchProducts();
    } else {
      throw new Error(res.data.message || 'Save failed');
    }
  };

  const handleDelete = async (product) => {
    if (!window.confirm(`Delete "${product.name}"? This cannot be undone.`)) return;
    try {
      const res = await api.delete(`/admin/consultant-products/${product._id}`);
      if (res.data.success) {
        toast.success('Product deleted');
        fetchProducts();
      }
    } catch (error) {
      console.error('Delete consultant product error:', error);
      toast.error('Failed to delete product');
    }
  };

  if (categories.length === 0) {
    return (
      <div className="p-8 text-center bg-white rounded-2xl border border-gray-100 shadow-sm text-sm text-gray-500">
        No categories found for this template yet. Create a category first, then come back here to manage its product catalog.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Title + primary action */}
      <div className="bg-white rounded-3xl border border-gray-150 shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
            <FiImage className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-black text-gray-900">Product Catalog</h2>
            <p className="text-xs text-gray-500 mt-0.5 max-w-xl">
              Items customers can pick as a reference before the consultant visit. They are shown with their price (or &quot;Included&quot;) but are
              <span className="font-semibold text-gray-700"> not charged</span> — only the consultation fee is.
            </p>
          </div>
        </div>
        <button
          onClick={openCreateModal}
          className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold flex items-center gap-2 justify-center shadow-md shadow-indigo-600/20 shrink-0"
        >
          <FiPlus /> Add Product
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-150 shadow-sm p-3 flex flex-col sm:flex-row gap-3 sm:items-end">
        <div>
          <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1">Category</label>
          <select
            value={selectedCategoryId}
            onChange={(e) => setSelectedCategoryId(e.target.value)}
            className="px-3 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white min-w-[200px]"
          >
            {categories.map(c => (
              <option key={c._id} value={c._id}>{c.title}</option>
            ))}
          </select>
        </div>
        <div className="flex-1 max-w-sm">
          <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1">Search</label>
          <div className="relative">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products..."
              className="w-full pl-9 pr-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>
        <p className="text-xs font-semibold text-gray-400 sm:ml-auto pb-2.5">
          {products.length} product{products.length === 1 ? '' : 's'}
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
        </div>
      ) : products.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-dashed border-gray-300 space-y-3">
          <FiImage className="w-9 h-9 text-gray-300 mx-auto" />
          <div>
            <p className="text-sm font-bold text-gray-700">No products yet</p>
            <p className="text-xs text-gray-400 mt-1">Add the first item customers can choose for this category.</p>
          </div>
          <button
            onClick={openCreateModal}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
          >
            <FiPlus /> Add Product
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {products.map((product) => (
            <div key={product._id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden group">
              <div className="aspect-square bg-gray-50 flex items-center justify-center overflow-hidden">
                {product.images?.[0]?.url ? (
                  <img src={product.images[0].url} alt={product.name} className="w-full h-full object-cover" />
                ) : (
                  <FiImage className="w-8 h-8 text-gray-300" />
                )}
              </div>
              <div className="p-3">
                <p className="text-sm font-bold text-gray-800 truncate">{product.name}</p>
                {/* Zone-wise prices are managed in the Pricing tab; show them here so the card reflects reality. */}
                {product.zonePrices?.length > 0 ? (
                  <div className="mt-0.5 space-y-0.5">
                    {product.zonePrices.map((zp) => (
                      <p key={zp.zoneId} className={`text-xs ${zp.isActive === false ? 'text-gray-300 line-through' : 'text-gray-600'}`}>
                        📍 {zones.find((z) => String(z._id || z.id) === String(zp.zoneId))?.name || 'Zone'}: <span className="font-semibold">₹{(zp.price || 0).toLocaleString('en-IN')}</span>
                        {zp.mrp > zp.price && <span className="text-gray-400 line-through ml-1">₹{zp.mrp.toLocaleString('en-IN')}</span>}
                      </p>
                    ))}
                    {product.price > 0 && <p className="text-[10px] text-gray-400">Other zones: ₹{product.price.toLocaleString('en-IN')}</p>}
                  </div>
                ) : (
                  <p className="text-xs text-gray-500 mt-0.5">₹{product.price?.toLocaleString('en-IN') || 0}</p>
                )}
                <div className="flex flex-col gap-1.5 mt-2">
                  <button
                    type="button"
                    onClick={() => setBuilderProduct(product)}
                    className="w-full px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <FiLayers className="w-3.5 h-3.5" /> 🎨 Element Page Builder
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => openEditModal(product)}
                      className="flex-1 px-2 py-1.5 bg-gray-100 hover:bg-gray-200 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <FiEdit2 className="w-3 h-3" /> Quick Edit
                    </button>
                    <button
                      onClick={() => handleDelete(product)}
                      className="px-2 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs cursor-pointer"
                    >
                      <FiTrash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Full Dynamic Element Page Builder Modal */}
      <ConsultantElementPageBuilderModal
        isOpen={!!builderProduct}
        onClose={() => setBuilderProduct(null)}
        product={builderProduct}
        categoryName={categories.find(c => c._id === selectedCategoryId)?.title || 'Design Concept'}
        onSave={handlePageBuilderSave}
      />

      <AnimatePresence>
        {isModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4"
            onClick={() => setIsModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between p-4 border-b border-gray-100 sticky top-0 bg-white">
                <h3 className="text-base font-bold text-gray-900">
                  {editingProduct ? 'Edit Product' : 'Add Product'}
                </h3>
                <button onClick={() => setIsModalOpen(false)} className="p-1.5 hover:bg-gray-100 rounded-lg">
                  <FiX />
                </button>
              </div>

              <div className="p-4 space-y-4">
                <div>
                  <label className="text-xs font-bold text-gray-600">Product Name <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={formValues.name}
                    onChange={(e) => setFormValues(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder="e.g. 3-Seater Recliner Sofa"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-600">Description <span className="font-normal text-gray-400">(optional)</span></label>
                  <textarea
                    value={formValues.description}
                    onChange={(e) => setFormValues(prev => ({ ...prev, description: e.target.value }))}
                    rows={3}
                    className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder="Short details about this item (material, size, finish)"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-600">Indicative Price (₹)</label>
                  <input
                    type="number"
                    value={formValues.price}
                    onChange={(e) => setFormValues(prev => ({ ...prev, price: e.target.value }))}
                    className="w-full mt-1 px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    placeholder="0"
                    min="0"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">Shown to the customer for reference only — not charged directly. Leave 0 to show the item as &quot;Included&quot;. Zone-wise prices are set in the service&apos;s Pricing step.</p>
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-600">Images</label>
                  <p className="text-[10px] text-gray-400">The first image is the cover shown to customers. Use clear, well-lit photos.</p>
                  <div className="grid grid-cols-4 gap-2 mt-1">
                    {formValues.images.map((img, idx) => (
                      <div key={idx} className="relative aspect-square rounded-lg overflow-hidden border border-gray-200 group">
                        <img src={img.url} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => handleDeleteImage(idx)}
                          className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity"
                        >
                          <FiTrash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                    <label className="aspect-square rounded-lg border-2 border-dashed border-gray-300 flex items-center justify-center cursor-pointer hover:border-indigo-400 hover:bg-indigo-50">
                      {uploadingImage ? (
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-indigo-600"></div>
                      ) : (
                        <FiPlus className="w-5 h-5 text-gray-400" />
                      )}
                      <input type="file" accept="image/*" multiple onChange={handleImageUpload} className="hidden" disabled={uploadingImage} />
                    </label>
                  </div>
                </div>
              </div>

              {saveError && (
                <p className="mx-4 mb-3 text-xs font-semibold text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2" style={{ overflowWrap: 'anywhere' }}>{saveError}</p>
              )}
              <div className="p-4 border-t border-gray-100 flex items-center justify-end gap-2 sticky bottom-0 bg-white">
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ConsultantProductsPage;
