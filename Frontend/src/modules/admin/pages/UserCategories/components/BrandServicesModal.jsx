import React, { useState, useEffect } from 'react';
import { FiPlus, FiEdit2, FiTrash2, FiSave, FiX } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import Modal from './Modal'; // Assuming Modal is in same directory
import { serviceService } from '../../../../../services/catalogService';
import { z } from 'zod';

const serviceSchema = z.object({
  title: z.string().min(2, "Title is required"),
  basePrice: z.number().min(0, "Price must be non-negative"),
  gstPercentage: z.number().min(0).max(100).default(18),
  discountPrice: z.number().optional()
});

const BrandServicesModal = ({ isOpen, onClose, brand, subCategories = [], canEdit = true, canDelete = true }) => {
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    title: '',
    basePrice: '',
    gstPercentage: 18,
    discountPrice: '',
    subCategoryId: '',
    description: '',
    features: '',
    steps: ''
  });

  useEffect(() => {
    if (isOpen && brand) {
      loadServices();
    } else {
      setServices([]);
      resetForm();
    }
  }, [isOpen, brand]);

  const loadServices = async () => {
    try {
      setLoading(true);
      const response = await serviceService.getAll({ brandId: brand.id });
      if (response.success) {
        setServices(response.services || []);
      }
    } catch (error) {
      console.error('Failed to load services:', error);
      toast.error('Failed to load services');
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setForm({
      title: '',
      basePrice: '',
      gstPercentage: 18,
      discountPrice: '',
      subCategoryId: '',
      description: '',
      features: '',
      steps: ''
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const data = {
      title: form.title,
      basePrice: Number(form.basePrice),
      gstPercentage: Number(form.gstPercentage),
      discountPrice: form.discountPrice ? Number(form.discountPrice) : undefined,
      description: form.description,
      features: form.features ? form.features.split('\n').filter(f => f.trim()) : [],
      steps: form.steps ? form.steps.split('\n').filter(s => s.trim()) : []
    };

    if (!form.subCategoryId) {
      toast.error('Please select a subcategory');
      return;
    }

    // Find the categoryId for the selected subCategory
    const selectedSub = subCategories.find(s => String(s._id || s.id) === form.subCategoryId);
    const categoryId = selectedSub?.categoryId?._id || selectedSub?.categoryId;

    const result = serviceSchema.safeParse(data);
    if (!result.success) {
      toast.error(result.error.errors[0].message);
      return;
    }

    try {
      setLoading(true);
      if (editingId) {
        const response = await serviceService.update(editingId, {
          ...result.data,
          brandId: brand.id,
          subCategoryId: form.subCategoryId,
          categoryId
        });
        if (response.success) {
          toast.success('Service updated');
          loadServices();
          resetForm();
        }
      } else {
        const response = await serviceService.create({
          ...result.data,
          brandId: brand.id,
          subCategoryId: form.subCategoryId,
          categoryId
        });
        if (response.success) {
          toast.success('Service created');
          loadServices();
          resetForm();
        }
      }
    } catch (error) {
      console.error('Save service error:', error);
      toast.error(error.response?.data?.message || 'Failed to save service');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure?')) return;
    try {
      await serviceService.delete(id);
      toast.success('Service deleted');
      loadServices();
    } catch (error) {
      toast.error('Failed to delete service');
    }
  };

  const handleEdit = (service) => {
    setEditingId(service.id || service._id);
    setForm({
      title: service.title,
      basePrice: service.basePrice,
      gstPercentage: service.gstPercentage || 18,
      discountPrice: service.discountPrice || '',
      subCategoryId: service.subCategoryId?._id || service.subCategoryId || '',
      description: service.description || '',
      features: service.features ? service.features.join('\n') : '',
      steps: service.steps ? service.steps.join('\n') : ''
    });
  };

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Manage Services for ${brand?.title}`} size="xl">
      <div className="space-y-6">
        {/* Form */}
        {canEdit && (
          <div className="bg-gray-50 p-4 rounded-xl border border-gray-200">
            <h3 className="text-sm font-bold text-gray-700 mb-3 uppercase tracking-wide">
              {editingId ? 'Edit Service' : 'Add New Service'}
            </h3>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-gray-600 mb-1">SubCategory</label>
              <select
                value={form.subCategoryId}
                onChange={e => setForm(p => ({ ...p, subCategoryId: e.target.value }))}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                required
              >
                <option value="">Select SubCategory</option>
                {subCategories
                  .filter(sub => brand.subCategoryIds?.includes(String(sub._id || sub.id)))
                  .map(sub => (
                    <option key={sub._id || sub.id} value={sub._id || sub.id}>
                      {sub.title}
                    </option>
                  ))
                }
              </select>
            </div>
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-gray-600">Service Title</label>
                <span className={`text-[10px] ${form.title?.length >= 50 ? 'text-red-500 font-bold' : 'text-gray-400'}`}>
                  {form.title?.length || 0}/50
                </span>
              </div>
              <input
                maxLength={50}
                value={form.title}
                onChange={e => setForm(p => ({ ...p, title: e.target.value.replace(/[^a-zA-Z\s]/g, '').slice(0, 50) }))}
                placeholder="e.g. AC Filter Cleaning"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold text-gray-600 mb-1">Description</label>
              <textarea
                value={form.description}
                onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
                placeholder="Short description of the service"
                className="w-full px-3 py-2 border rounded-lg text-sm"
                rows="2"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-gray-600 mb-1">Features (One per line)</label>
              <textarea
                value={form.features}
                onChange={e => setForm(p => ({ ...p, features: e.target.value }))}
                placeholder="Eco-friendly supplies\nProfessional staff"
                className="w-full px-3 py-2 border rounded-lg text-sm"
                rows="3"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-gray-600 mb-1">Steps (One per line)</label>
              <textarea
                value={form.steps}
                onChange={e => setForm(p => ({ ...p, steps: e.target.value }))}
                placeholder="Book online\nExpert arrives\nService completed"
                className="w-full px-3 py-2 border rounded-lg text-sm"
                rows="3"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Base Price (₹)</label>
              <input
                type="number"
                value={form.basePrice}
                onChange={e => setForm(p => ({ ...p, basePrice: e.target.value }))}
                placeholder="0"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">GST %</label>
              <input
                type="number"
                value={form.gstPercentage}
                onChange={e => setForm(p => ({ ...p, gstPercentage: e.target.value }))}
                placeholder="18"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Rating (⭐)</label>
              <input
                type="number"
                step="0.1"
                min="1"
                max="5"
                value={form.rating || ''}
                onChange={e => setForm(p => ({ ...p, rating: e.target.value }))}
                placeholder="Leave blank until real ratings come in"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Reviews Count</label>
              <input
                type="text"
                value={form.reviewsCount || ''}
                onChange={e => setForm(p => ({ ...p, reviewsCount: e.target.value }))}
                placeholder="Leave blank until real reviews come in"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="sm:col-start-4">
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 bg-primary-600 text-white rounded-lg text-sm font-semibold hover:bg-primary-700 disabled:opacity-50"
              >
                {editingId ? 'Update' : 'Add'}
              </button>
            </div>
            {editingId && (
              <div className="sm:col-start-4">
                <button
                  type="button"
                  onClick={resetForm}
                  className="w-full py-2 bg-white border border-gray-300 text-gray-700 rounded-lg text-sm font-semibold hover:bg-gray-50"
                >
                  Cancel Edit
                </button>
              </div>
            )}
          </form>
        </div>
        )}

        {/* List */}
        <div className="border border-gray-200 rounded-xl overflow-hidden">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Service Title</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Base Price</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">GST %</th>
                {(canEdit || canDelete) && (
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {services.map(service => (
                <tr key={service.id || service._id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 text-sm font-medium text-gray-900">{service.title}</td>
                  <td className="px-4 py-3 text-sm text-gray-600">₹{service.basePrice}</td>
                  <td className="px-4 py-3 text-sm text-gray-600">{service.gstPercentage}%</td>
                  {(canEdit || canDelete) && (
                    <td className="px-4 py-3 text-right flex justify-end gap-2">
                      {canEdit && (
                        <button
                          onClick={() => handleEdit(service)}
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded"
                          title="Edit"
                        >
                          <FiEdit2 className="w-4 h-4" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => handleDelete(service.id || service._id)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                          title="Delete"
                        >
                          <FiTrash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {services.length === 0 && (
                <tr>
                  <td colSpan="4" className="px-4 py-8 text-center text-sm text-gray-500">
                    No services found for this brand. Add one above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};

export default BrandServicesModal;
