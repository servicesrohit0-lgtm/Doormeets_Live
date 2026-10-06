import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  FiX, 
  FiPlus, 
  FiTrash2, 
  FiUploadCloud, 
  FiCheck, 
  FiLayers, 
  FiSave,
  FiBox,
  FiShield
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { uploadToCloudinaryFull } from '../../../../../utils/cloudinaryUpload';

const SPEC_ICON_OPTIONS = [
  { id: 'material', label: 'Material (Leaf / Eco)' },
  { id: 'size', label: 'Panel Size (3D Cube)' },
  { id: 'color', label: 'Colour (Palette)' },
  { id: 'profile', label: 'Profile (Vertical Fluted)' },
  { id: 'surface', label: 'Surface (Wood Texture)' },
  { id: 'application', label: 'Application (Indoor Wall / Home)' },
  { id: 'warranty', label: 'Warranty (Shield)' },
  { id: 'box', label: 'General / Custom (Cube)' }
];

const inputCls = "w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none transition-all";
const labelCls = "block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1.5";

const ConsultantElementPageBuilderModal = ({
  isOpen,
  onClose,
  product,
  categoryName = 'Design Concept',
  onSave
}) => {
  const [formData, setFormData] = useState({
    name: '',
    elementCode: '',
    breadcrumb: '',
    badge: '',
    subtitle: '',
    price: 0,
    priceUnit: 'piece',
    deliveryNote: 'Delivery & other charges included',
    images: [],
    specifications: [],
    includedItems: [],
    accordions: [],
    disclaimer: 'Actual product colour may vary slightly from screen and physical samples.'
  });
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');

  useEffect(() => {
    if (product && isOpen) {
      setFormData({
        name: product.name || '',
        elementCode: product.elementCode || '',
        breadcrumb: product.breadcrumb || `${categoryName}  >  Element`,
        badge: product.badge || (Number(product.price) === 0 ? 'Included in this design' : ''),
        subtitle: product.subtitle || product.description || '',
        price: product.price ?? 0,
        priceUnit: product.priceUnit || 'piece',
        deliveryNote: product.deliveryNote !== undefined ? product.deliveryNote : 'Delivery & other charges included',
        images: Array.isArray(product.images) ? product.images : [],
        specifications: (product.specifications && product.specifications.length > 0)
          ? product.specifications
          : [
              { label: 'Material', value: 'WPC', icon: 'material' },
              { label: 'Panel Size', value: '2900 × 160 × 12 mm', icon: 'size' },
              { label: 'Colour', value: 'Natural Oak', icon: 'color' },
              { label: 'Profile', value: 'Vertical Fluted', icon: 'profile' },
              { label: 'Surface', value: 'Wood Texture', icon: 'surface' },
              { label: 'Application', value: 'Indoor Wall', icon: 'application' }
            ],
        includedItems: (product.includedItems && product.includedItems.length > 0)
          ? product.includedItems
          : (product.features && product.features.length > 0)
            ? product.features
            : [
                'Product delivery',
                'Cutting and edge finishing',
                'Installation in selected wall area'
              ],
        accordions: (product.accordions && product.accordions.length > 0)
          ? product.accordions
          : [
              {
                title: 'Product & care details',
                content: 'Clean with a soft, dry or slightly damp microfibre cloth. Avoid harsh chemical cleaners or abrasive scouring pads.'
              },
              {
                title: 'Installation requirements',
                content: 'Requires a flat, structurally sound wall surface. Fastened using high-grade adhesive and concealed interlocking clips.'
              }
            ],
        disclaimer: product.disclaimer !== undefined ? product.disclaimer : 'Actual product colour may vary slightly from screen and physical samples.'
      });
    }
  }, [product, isOpen, categoryName]);

  if (!isOpen) return null;

  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    try {
      setUploadingImage(true);
      const uploadPromises = files.map(file => uploadToCloudinaryFull(file, 'consultant_products'));
      const results = await Promise.all(uploadPromises);
      const newImages = results.map(r => ({ url: r.secure_url, publicId: r.public_id }));
      setFormData(prev => ({
        ...prev,
        images: [...prev.images, ...newImages]
      }));
      toast.success(`${files.length} banner image${files.length > 1 ? 's' : ''} uploaded successfully`);
    } catch (error) {
      console.error('Image upload error:', error);
      toast.error('Image upload failed');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    if (!imageUrlInput.trim()) return;
    setFormData(prev => ({
      ...prev,
      images: [...prev.images, { url: imageUrlInput.trim(), publicId: `url_${Date.now()}` }]
    }));
    setImageUrlInput('');
    toast.success('Image banner added');
  };

  const removeImage = (idx) => {
    setFormData(prev => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== idx)
    }));
  };

  const moveImage = (idx, dir) => {
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= formData.images.length) return;
    const list = [...formData.images];
    const temp = list[idx];
    list[idx] = list[newIdx];
    list[newIdx] = temp;
    setFormData(prev => ({ ...prev, images: list }));
  };

  // Specs helper
  const addSpecification = () => {
    setFormData(prev => ({
      ...prev,
      specifications: [...prev.specifications, { label: '', value: '', icon: 'box' }]
    }));
  };

  const updateSpecification = (idx, patch) => {
    setFormData(prev => {
      const copy = [...prev.specifications];
      copy[idx] = { ...copy[idx], ...patch };
      return { ...prev, specifications: copy };
    });
  };

  const removeSpecification = (idx) => {
    setFormData(prev => ({
      ...prev,
      specifications: prev.specifications.filter((_, i) => i !== idx)
    }));
  };

  // Included Items helper
  const addIncludedItem = () => {
    setFormData(prev => ({
      ...prev,
      includedItems: [...prev.includedItems, '']
    }));
  };

  const updateIncludedItem = (idx, value) => {
    setFormData(prev => {
      const copy = [...prev.includedItems];
      copy[idx] = value;
      return { ...prev, includedItems: copy };
    });
  };

  const removeIncludedItem = (idx) => {
    setFormData(prev => ({
      ...prev,
      includedItems: prev.includedItems.filter((_, i) => i !== idx)
    }));
  };

  // Accordion helper
  const addAccordion = () => {
    setFormData(prev => ({
      ...prev,
      accordions: [...prev.accordions, { title: '', content: '' }]
    }));
  };

  const updateAccordion = (idx, patch) => {
    setFormData(prev => {
      const copy = [...prev.accordions];
      copy[idx] = { ...copy[idx], ...patch };
      return { ...prev, accordions: copy };
    });
  };

  const removeAccordion = (idx) => {
    setFormData(prev => ({
      ...prev,
      accordions: prev.accordions.filter((_, i) => i !== idx)
    }));
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (!formData.name.trim()) {
      return toast.error('Element Name is required');
    }
    try {
      setSaving(true);
      await onSave({
        ...product,
        ...formData,
        price: Number(formData.price) || 0,
        specifications: formData.specifications.filter(s => s.label.trim() && s.value.trim()),
        includedItems: formData.includedItems.filter(i => i.trim()),
        accordions: formData.accordions.filter(a => a.title.trim())
      });
      toast.success('Element page saved successfully!');
      onClose();
    } catch (error) {
      console.error('Error saving element details:', error);
      toast.error(error.message || 'Failed to save element');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm overflow-hidden">
      <motion.div 
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        className="bg-gray-50 rounded-3xl shadow-2xl border border-gray-200 w-full max-w-4xl h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 bg-white border-b border-gray-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-bold">
              <FiLayers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-gray-900 leading-tight">
                Element Page Builder: <span className="text-indigo-600">{formData.name || 'New Element'}</span>
              </h2>
              <p className="text-[11px] text-gray-400 font-medium mt-0.5">
                Configure full element specs, carousel images, price breakdown, and care details.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50"
            >
              <FiSave className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Element Page'}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl hover:bg-gray-100 text-gray-400 hover:text-gray-600 flex items-center justify-center transition-colors cursor-pointer"
            >
              <FiX className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body: Full Width Form Builder */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* 1. Basic Details */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4 shadow-2xs">
              <h3 className="text-xs font-black uppercase tracking-wider text-gray-800 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-600" />
                1. Basic Info & Tagging
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Element Title *</label>
                  <input
                    className={inputCls}
                    placeholder="e.g. Oak Fluted Panel"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Element Code / ID</label>
                  <input
                    className={inputCls}
                    placeholder="e.g. DM-WP-OF-001"
                    value={formData.elementCode}
                    onChange={(e) => setFormData({ ...formData, elementCode: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Breadcrumb / Category Tag</label>
                  <input
                    className={inputCls}
                    placeholder="e.g. Fluted Oak TV Wall > Element"
                    value={formData.breadcrumb}
                    onChange={(e) => setFormData({ ...formData, breadcrumb: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Badge (e.g. Included in this design)</label>
                  <input
                    className={inputCls}
                    placeholder="e.g. Included in this design"
                    value={formData.badge}
                    onChange={(e) => setFormData({ ...formData, badge: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>Subtitle / Short Description</label>
                <textarea
                  rows={2}
                  className={inputCls}
                  placeholder="e.g. Natural-oak vertical fluted panel with a clean architectural finish."
                  value={formData.subtitle}
                  onChange={(e) => setFormData({ ...formData, subtitle: e.target.value })}
                />
              </div>
            </div>

            {/* 2. Pricing & Delivery */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4 shadow-2xs">
              <h3 className="text-xs font-black uppercase tracking-wider text-gray-800 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                2. Price & Delivery Note
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>Price (₹) (0 for Included)</label>
                  <input
                    type="number"
                    className={inputCls}
                    placeholder="0"
                    value={formData.price}
                    onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Price Unit</label>
                  <input
                    className={inputCls}
                    placeholder="e.g. piece, sq ft, unit"
                    value={formData.priceUnit}
                    onChange={(e) => setFormData({ ...formData, priceUnit: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Delivery / Charges Note</label>
                  <input
                    className={inputCls}
                    placeholder="e.g. Delivery & other charges included"
                    value={formData.deliveryNote}
                    onChange={(e) => setFormData({ ...formData, deliveryNote: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* 3. Images Carousel / Banners */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-gray-800 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-purple-600" />
                    3. Banner Images Carousel ({formData.images.length} Banners)
                  </h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Upload multiple images or paste URLs to form the top hero carousel slider.
                  </p>
                </div>

                <label className="px-3.5 py-2 bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs">
                  <FiUploadCloud className="w-4 h-4" />
                  {uploadingImage ? 'Uploading Banners...' : '+ Upload Multiple Banners'}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    disabled={uploadingImage}
                    onChange={handleImageUpload}
                  />
                </label>
              </div>

              {/* Direct URL Input Row */}
              <div className="flex items-center gap-2 pt-1">
                <input
                  className={inputCls}
                  placeholder="Or paste an image URL here (e.g. https://images.unsplash.com/...)"
                  value={imageUrlInput}
                  onChange={(e) => setImageUrlInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddImageUrl(); } }}
                />
                <button
                  type="button"
                  onClick={handleAddImageUrl}
                  className="px-3.5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-200 rounded-xl text-xs font-bold shrink-0 transition-all cursor-pointer"
                >
                  + Add URL
                </button>
              </div>

              {formData.images.length === 0 ? (
                <div className="p-6 rounded-xl bg-gray-50 border border-dashed border-gray-200 text-center space-y-1">
                  <p className="text-xs font-bold text-gray-700">No banner images added yet</p>
                  <p className="text-[11px] text-gray-400">Click <strong>"+ Upload Multiple Banners"</strong> above or paste an image link to add multiple slides.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 pt-1">
                  {formData.images.map((img, idx) => (
                    <div key={idx} className="relative aspect-[4/3] rounded-2xl overflow-hidden border border-gray-200 bg-gray-100 shadow-2xs group flex flex-col justify-between">
                      <img src={img.url} alt="" className="w-full h-full object-cover" />
                      
                      <div className="absolute top-1.5 inset-x-1.5 flex items-center justify-between pointer-events-none">
                        <span className="px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-xs text-white text-[10px] font-bold">
                          Slide #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeImage(idx)}
                          className="w-6 h-6 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center pointer-events-auto transition-opacity cursor-pointer shadow-sm"
                          title="Remove banner"
                        >
                          <FiTrash2 className="w-3 h-3" />
                        </button>
                      </div>

                      {formData.images.length > 1 && (
                        <div className="absolute bottom-1.5 inset-x-1.5 flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveImage(idx, -1)}
                            className="px-2 py-0.5 rounded-md bg-black/70 hover:bg-black text-white text-[11px] font-bold disabled:opacity-30 cursor-pointer shadow-sm"
                            title="Move slide left"
                          >
                            ‹
                          </button>
                          <button
                            type="button"
                            disabled={idx === formData.images.length - 1}
                            onClick={() => moveImage(idx, 1)}
                            className="px-2 py-0.5 rounded-md bg-black/70 hover:bg-black text-white text-[11px] font-bold disabled:opacity-30 cursor-pointer shadow-sm"
                            title="Move slide right"
                          >
                            ›
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 4. Product Specifications */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-gray-800 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-blue-600" />
                    4. Product Specifications Grid
                  </h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Itemized spec cards (Material, Panel Size, Colour, Profile, Surface, Application)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addSpecification}
                  className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-all"
                >
                  <FiPlus /> Add Spec
                </button>
              </div>

              <div className="space-y-2.5">
                {formData.specifications.map((spec, idx) => (
                  <div key={idx} className="p-3 rounded-xl border border-gray-200 bg-gray-50/60 flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                    <div className="w-36 shrink-0">
                      <label className="block text-[10px] font-bold text-gray-500 uppercase">Icon</label>
                      <select
                        value={spec.icon || 'box'}
                        onChange={(e) => updateSpecification(idx, { icon: e.target.value })}
                        className="w-full px-2 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-semibold text-gray-800"
                      >
                        {SPEC_ICON_OPTIONS.map(opt => (
                          <option key={opt.id} value={opt.id}>{opt.label}</option>
                        ))}
                      </select>
                    </div>

                    <div className="flex-1 min-w-[120px]">
                      <label className="block text-[10px] font-bold text-gray-500 uppercase">Label</label>
                      <input
                        placeholder="e.g. Material"
                        value={spec.label}
                        onChange={(e) => updateSpecification(idx, { label: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-semibold text-gray-800"
                      />
                    </div>

                    <div className="flex-1 min-w-[140px]">
                      <label className="block text-[10px] font-bold text-gray-500 uppercase">Value</label>
                      <input
                        placeholder="e.g. Natural Oak / WPC"
                        value={spec.value}
                        onChange={(e) => updateSpecification(idx, { value: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-semibold text-gray-800"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => removeSpecification(idx)}
                      className="text-red-500 hover:text-red-700 p-1.5 cursor-pointer mt-4"
                      title="Remove specification"
                    >
                      <FiTrash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* 5. Included with This Element Checklist */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-gray-800 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-600" />
                    5. Included with This Element
                  </h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Key deliverables (e.g. Product delivery, Cutting, Installation)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addIncludedItem}
                  className="px-3 py-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-all"
                >
                  <FiPlus /> Add Item
                </button>
              </div>

              <div className="space-y-2">
                {formData.includedItems.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
                      <FiCheck className="w-3.5 h-3.5 text-emerald-700 stroke-[3]" />
                    </div>
                    <input
                      placeholder="e.g. Product delivery / Cutting and edge finishing"
                      value={item}
                      onChange={(e) => updateIncludedItem(idx, e.target.value)}
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={() => removeIncludedItem(idx)}
                      className="text-red-500 hover:text-red-700 p-2 cursor-pointer"
                    >
                      <FiTrash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* 6. Accordions / FAQs / Care Details */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-gray-800 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-600" />
                    6. Expandable Details & Accordions
                  </h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Product & care details, Installation requirements, Maintenance, etc.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addAccordion}
                  className="px-3 py-1.5 bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-all"
                >
                  <FiPlus /> Add Accordion
                </button>
              </div>

              <div className="space-y-3">
                {formData.accordions.map((acc, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/60 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        placeholder="Accordion Title (e.g. Product & care details)"
                        value={acc.title}
                        onChange={(e) => updateAccordion(idx, { title: e.target.value })}
                        className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-bold text-gray-900"
                      />
                      <button
                        type="button"
                        onClick={() => removeAccordion(idx)}
                        className="text-red-500 hover:text-red-700 p-1.5 cursor-pointer"
                      >
                        <FiTrash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Accordion Content / Description"
                      value={acc.content}
                      onChange={(e) => updateAccordion(idx, { content: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-xs text-gray-700"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* 7. Disclaimer */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3 shadow-2xs">
              <h3 className="text-xs font-black uppercase tracking-wider text-gray-800 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-gray-500" />
                7. Bottom Disclaimer Note
              </h3>
              <input
                className={inputCls}
                placeholder="e.g. Actual product colour may vary slightly from screen and physical samples."
                value={formData.disclaimer}
                onChange={(e) => setFormData({ ...formData, disclaimer: e.target.value })}
              />
            </div>
        </div>
      </motion.div>
    </div>
  );
};

export default ConsultantElementPageBuilderModal;
