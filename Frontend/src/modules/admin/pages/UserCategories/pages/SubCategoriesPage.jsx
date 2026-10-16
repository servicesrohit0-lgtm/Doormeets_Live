import React, { useState, useEffect } from 'react';
import { FiPlus, FiEdit2, FiTrash2, FiFolder, FiSearch, FiLayers, FiX, FiArrowUp, FiArrowDown } from 'react-icons/fi';
import api from '../../../../../services/api';
import { serviceService } from '../../../../../services/catalogService';
import DynamicIcon from '../../../../../components/DynamicIcon';
import { toast } from 'react-hot-toast';
import useAdminRole from '../../../hooks/useAdminRole';

const SubCategoriesPage = ({ selectedCity, filterTemplateId, hideBrands = false }) => {
  const { canEdit, canDelete } = useAdminRole();
  const [subCategories, setSubCategories] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentSubCategory, setCurrentSubCategory] = useState(null);
  const [formData, setFormData] = useState({ categoryId: '', title: '', description: '', iconUrl: '', status: 'active', hasBrand: false });
  const [uploadingIcon, setUploadingIcon] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [subRes, catRes] = await Promise.all([
        api.get('/admin/subcategories'),
        api.get('/admin/categories')
      ]);
      setSubCategories(subRes.data.data || subRes.data.subCategories || []);
      setCategories(catRes.data.categories || catRes.data.data || []);
    } catch (error) {
      console.error('Error fetching data:', error);
    }
    setLoading(false);
  };

  const handleOpenModal = (subCat = null) => {
    setCurrentSubCategory(subCat);
    if (subCat) {
      setFormData({
        categoryId: subCat.categoryId?._id || '',
        title: subCat.title,
        description: subCat.description || '',
        iconUrl: subCat.iconUrl || '',
        status: subCat.status,
        hasBrand: subCat.hasBrand || false
      });
    } else {
      const firstFilteredCat = filterTemplateId
        ? (categories.find(c => String(c.templateId || c.template) === String(filterTemplateId))?._id || categories.find(c => String(c.templateId || c.template) === String(filterTemplateId))?.id || '')
        : '';
      setFormData({ categoryId: firstFilteredCat, title: '', description: '', iconUrl: '', status: 'active', hasBrand: false });
    }
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (currentSubCategory) {
        await api.put(`/admin/subcategories/${currentSubCategory._id}`, formData);
      } else {
        await api.post('/admin/subcategories', formData);
      }
      setIsModalOpen(false);
      fetchData();
    } catch (error) {
      alert(error.response?.data?.message || 'Error saving subcategory');
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm('Are you sure you want to delete this subcategory?')) {
      try {
        await api.delete(`/admin/subcategories/${id}`);
        fetchData();
      } catch {
        alert('Error deleting subcategory');
      }
    }
  };

  // Swaps a row with its neighbor and persists new positions for the whole visible list in one
  // call. Only meaningful — and only offered in the UI — while filtered to a single parent
  // category: subcategories from different categories are never shown together on the
  // user-facing page, so reordering across them would just tangle unrelated numbering.
  const handleMove = async (list, index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= list.length) return;

    const reordered = [...list];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
    const orderPayload = reordered.map((sub, i) => ({ id: sub._id, sortOrder: i }));

    // Optimistic local update so the row visibly moves immediately.
    setSubCategories(prev => {
      const posById = new Map(orderPayload.map(o => [o.id, o.sortOrder]));
      return prev.map(s => posById.has(s._id) ? { ...s, sortOrder: posById.get(s._id) } : s);
    });

    try {
      await api.put('/admin/subcategories/reorder', { order: orderPayload });
    } catch {
      toast.error('Failed to save new order');
      fetchData();
    }
  };

  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  let filteredSubCategories = subCategories;
  if (filterTemplateId) {
    filteredSubCategories = filteredSubCategories.filter(sub => {
      const parentCatId = sub.categoryId?._id || sub.categoryId;
      const parentCategory = categories.find(c => String(c._id) === String(parentCatId) || String(c.id) === String(parentCatId));
      return parentCategory && String(parentCategory.templateId || parentCategory.template) === String(filterTemplateId);
    });
  }
  if (selectedCity) {
    filteredSubCategories = filteredSubCategories.filter(sub => {
      const parentCatId = sub.categoryId?._id || sub.categoryId;
      const parentCategory = categories.find(c => String(c._id) === String(parentCatId) || String(c.id) === String(parentCatId));
      if (!parentCategory) return false;
      
      const catCityIds = parentCategory.cityIds || [];
      if (catCityIds.length === 0) return true;
      
      return catCityIds.some(id => String(id) === String(selectedCity) || (id._id && String(id._id) === String(selectedCity)));
    });
  }

  const filteredCategoriesForForm = categories.filter(c => {
    if (filterTemplateId) {
      const tId = c.templateId || c.template;
      if (!tId) return false;
      const catTemplateId = typeof tId === 'object'
        ? String(tId._id || tId.id || tId.toString())
        : String(tId);
      if (catTemplateId !== String(filterTemplateId)) return false;
    }
    if (selectedCity) {
      const catCityIds = c.cityIds || [];
      if (catCityIds.length > 0) {
        return catCityIds.some(id => String(id) === String(selectedCity) || (id._id && String(id._id) === String(selectedCity)));
      }
    }
    return true;
  });

  let displayedSubCategories = filteredSubCategories;
  if (selectedCategoryFilter !== 'all') {
    displayedSubCategories = displayedSubCategories.filter(sub => {
      const parentCatId = String(sub.categoryId?._id || sub.categoryId || '');
      return parentCatId === String(selectedCategoryFilter);
    });
  }
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    displayedSubCategories = displayedSubCategories.filter(sub => sub.title?.toLowerCase().includes(q));
  }
  // Reflects sortOrder immediately after a move — the API already returns rows sorted this way,
  // but the optimistic update in handleMove only touches the sortOrder field, not array position.
  displayedSubCategories = [...displayedSubCategories].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));

  // Reordering is only offered while scoped to one parent category — see handleMove's comment.
  const canReorder = canEdit && selectedCategoryFilter !== 'all' && !searchQuery.trim();

  return (
    <div className="p-6 bg-white rounded-2xl shadow-sm border border-slate-100 space-y-4">
      {/* HEADER BAR */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 shadow-xs">
            <FiLayers className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">SubCategories Management</h2>
            <p className="text-xs text-slate-500 font-medium">Filter subcategories by parent category or search by title</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200">
            <FiLayers className="w-3.5 h-3.5" />
            Showing {displayedSubCategories.length} of {filteredSubCategories.length}
          </span>
          {canEdit && (
            <button 
              onClick={() => handleOpenModal()} 
              className="px-4 py-2 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-xl flex items-center gap-2 hover:from-blue-700 hover:to-blue-800 font-bold text-xs shadow-md transition-all active:scale-95"
            >
              <FiPlus className="w-4 h-4" /> Add SubCategory
            </button>
          )}
        </div>
      </div>

      {/* FILTER AND SEARCH TOOLBAR */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50/80 p-3.5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          {/* Category Filter */}
          <div className="flex items-center gap-2 min-w-[260px]">
            <div className="p-1.5 rounded-lg bg-white border border-slate-200 shadow-xs text-blue-600">
              <FiFolder className="w-4 h-4" />
            </div>
            <select
              value={selectedCategoryFilter}
              onChange={(e) => setSelectedCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-xs cursor-pointer"
            >
              <option value="all">All Categories ({filteredSubCategories.length} subcategories)</option>
              {filteredCategoriesForForm.map(cat => {
                const catId = String(cat._id || cat.id);
                const subCount = subCategories.filter(s => String(s.categoryId?._id || s.categoryId || '') === catId).length;
                return (
                  <option key={catId} value={catId}>
                    {cat.title} ({subCount} subcategories)
                  </option>
                );
              })}
            </select>
          </div>

          {/* Search Box */}
          <div className="relative flex-1 min-w-[220px]">
            <FiSearch className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search subcategory title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-xs"
            />
          </div>
        </div>

        {/* Clear Filters Button */}
        {(selectedCategoryFilter !== 'all' || searchQuery.trim() !== '') && (
          <button
            type="button"
            onClick={() => { setSelectedCategoryFilter('all'); setSearchQuery(''); }}
            className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:text-red-800 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 transition-colors self-end sm:self-auto"
          >
            <FiX className="w-3.5 h-3.5" /> Clear Filters
          </button>
        )}
      </div>

      {loading ? (
        <div className="text-center py-10">Loading...</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100">
                <th className="p-4 font-semibold text-gray-600 w-20">Order</th>
                <th className="p-4 font-semibold text-gray-600">Title</th>
                <th className="p-4 font-semibold text-gray-600">Icon</th>
                <th className="p-4 font-semibold text-gray-600">Parent Category</th>
                <th className="p-4 font-semibold text-gray-600">Status</th>
                <th className="p-4 font-semibold text-gray-600 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {!canReorder && displayedSubCategories.length > 0 && (
                <tr>
                  <td colSpan="6" className="px-4 pt-3 pb-1 text-[11px] text-slate-500 font-medium">
                    Filter to a single category above to reorder how these subcategories appear to users.
                  </td>
                </tr>
              )}
              {displayedSubCategories.map((sub, index) => (
                <tr key={sub._id} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="p-4">
                    {canReorder ? (
                      <div className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMove(displayedSubCategories, index, -1)}
                          disabled={index === 0}
                          className="p-1 rounded text-slate-500 hover:bg-slate-100 hover:text-blue-600 disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-slate-500"
                          title="Move up"
                        >
                          <FiArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(displayedSubCategories, index, 1)}
                          disabled={index === displayedSubCategories.length - 1}
                          className="p-1 rounded text-slate-500 hover:bg-slate-100 hover:text-blue-600 disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-slate-500"
                          title="Move down"
                        >
                          <FiArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-gray-300 text-xs">—</span>
                    )}
                  </td>
                  <td className="p-4">{sub.title}</td>
                  <td className="p-4 text-gray-600">
                    {sub.iconUrl ? <DynamicIcon icon={sub.iconUrl} className="w-8 h-8 object-contain rounded bg-gray-50 p-1 border" /> : <div className="w-8 h-8 rounded bg-gray-100 flex items-center justify-center text-[10px] text-gray-400">No</div>}
                  </td>
                  <td className="p-4">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                      <FiFolder className="w-3.5 h-3.5 text-blue-600" />
                      {sub.categoryId?.title || 'Unknown'}
                    </span>
                  </td>
                  <td className="p-4">
                    <div className="flex flex-col gap-1">
                      <span className={`px-2 py-1 rounded-full text-xs w-fit ${sub.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                        {sub.status}
                      </span>
                      {sub.hasBrand && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 text-indigo-700 uppercase tracking-wider w-fit">
                          Brands Enabled
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-4 flex justify-end gap-2">
                    {canEdit && <button onClick={() => handleOpenModal(sub)} className="p-2 text-blue-600 hover:bg-blue-50 rounded" title="Edit SubCategory"><FiEdit2 /></button>}
                    {canDelete && <button onClick={() => handleDelete(sub._id)} className="p-2 text-red-600 hover:bg-red-50 rounded" title="Delete SubCategory"><FiTrash2 /></button>}
                  </td>
                </tr>
              ))}
              {filteredSubCategories.length === 0 && (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-gray-500">No subcategories found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-6 border-b border-gray-100">
              <h3 className="text-lg font-bold text-gray-800">{currentSubCategory ? 'Edit SubCategory' : 'Add SubCategory'}</h3>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Parent Category</label>
                <select 
                  className="w-full p-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  value={formData.categoryId}
                  onChange={(e) => setFormData({...formData, categoryId: e.target.value})}
                  required
                >
                  <option value="">Select a Category</option>
                  {filteredCategoriesForForm.map(cat => (
                    <option key={cat.id || cat._id} value={cat.id || cat._id}>{cat.title}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Title</label>
                <input 
                  type="text" 
                  className="w-full p-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  value={formData.title}
                  onChange={(e) => setFormData({...formData, title: e.target.value})}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <textarea 
                  className="w-full p-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  value={formData.description}
                  onChange={(e) => setFormData({...formData, description: e.target.value})}
                  rows="3"
                ></textarea>
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">Subcategory Photo / Icon</label>
                <div className="flex items-center gap-4 bg-gray-50 p-3.5 rounded-xl border border-gray-200">
                  {/* Preview */}
                  <div className="h-16 w-16 bg-white rounded-lg border border-gray-200 flex items-center justify-center overflow-hidden shrink-0">
                    {formData.iconUrl ? (
                      <DynamicIcon icon={formData.iconUrl} alt="Preview" className="w-full h-full object-contain p-1" />
                    ) : (
                      <div className="text-gray-400 text-xs font-semibold text-center px-1">No Image</div>
                    )}
                  </div>
                  {/* Upload */}
                  <div className="flex-1">
                    <input
                      type="file"
                      accept="image/*,.svg"
                      disabled={uploadingIcon}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setUploadingIcon(true);
                          try {
                            const slug = formData.title?.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') || 'subcategory';
                            const folder = `Doormeets/subcategories/${slug}/icons`;
                            const response = await serviceService.uploadImage(file, folder);
                            if (response.success && response.imageUrl) {
                              setFormData((p) => ({ ...p, iconUrl: response.imageUrl }));
                              toast.success("Icon uploaded successfully");
                            } else {
                              toast.error("Upload failed");
                            }
                          } catch {
                            toast.error("Failed to upload image");
                          } finally {
                            setUploadingIcon(false);
                          }
                        }
                      }}
                      className="w-full text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                    />
                    <p className="text-[10px] text-gray-400 mt-1">Interior services show this as the card photo (use about 800 × 600). Other services use it as a small icon (256 × 256). JPG, PNG, SVG up to 5MB.</p>
                    {uploadingIcon ? (
                      <div className="text-xs text-blue-500 mt-1.5 font-medium">Uploading...</div>
                    ) : formData.iconUrl ? (
                      <div className="flex items-center gap-1.5 mt-1.5">
                        <span className="text-xs text-green-600 font-medium">✓ Image uploaded</span>
                        <button
                          type="button"
                          onClick={() => setFormData((p) => ({ ...p, iconUrl: "" }))}
                          className="text-xs text-red-500 hover:text-red-700 ml-1"
                        >
                          Remove
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
              {!hideBrands && (
              <div className="flex items-center gap-2 py-2">
                <input 
                  type="checkbox" 
                  id="hasBrand"
                  className="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                  checked={formData.hasBrand}
                  onChange={(e) => setFormData({...formData, hasBrand: e.target.checked})}
                />
                <label htmlFor="hasBrand" className="text-sm font-medium text-gray-700 select-none cursor-pointer">
                  Has Brands
                </label>
              </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
                <select 
                  className="w-full p-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  value={formData.status}
                  onChange={(e) => setFormData({...formData, status: e.target.value})}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="flex gap-3 justify-end pt-4">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SubCategoriesPage;
