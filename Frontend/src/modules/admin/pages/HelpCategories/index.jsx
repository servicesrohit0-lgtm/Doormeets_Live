import React, { useState, useEffect } from 'react';
import { FiPlus, FiEdit2, FiTrash2, FiHelpCircle, FiX, FiBook, FiClock, FiAlertCircle, FiCreditCard, FiUser, FiShield, FiTool, FiPackage, FiSettings, FiChevronUp, FiChevronDown } from 'react-icons/fi';
import api from '../../../../services/api';
import { toast } from 'react-hot-toast';
import useAdminRole from '../../hooks/useAdminRole';

const ICON_OPTIONS = [
  { name: 'FiBook', Icon: FiBook },
  { name: 'FiClock', Icon: FiClock },
  { name: 'FiAlertCircle', Icon: FiAlertCircle },
  { name: 'FiHelpCircle', Icon: FiHelpCircle },
  { name: 'FiCreditCard', Icon: FiCreditCard },
  { name: 'FiUser', Icon: FiUser },
  { name: 'FiShield', Icon: FiShield },
  { name: 'FiTool', Icon: FiTool },
  { name: 'FiPackage', Icon: FiPackage },
  { name: 'FiSettings', Icon: FiSettings },
];
const ICON_MAP = Object.fromEntries(ICON_OPTIONS.map(o => [o.name, o.Icon]));

const emptyForm = { title: '', icon: 'FiHelpCircle', color: '#3B82F6', isActive: true, questions: [{ q: '', a: '' }] };

const HelpCategories = () => {
  const { canEdit, canDelete } = useAdminRole();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchCategories();
  }, []);

  const fetchCategories = async () => {
    try {
      setLoading(true);
      const res = await api.get('/admin/help-categories');
      setCategories(res.data?.categories || []);
    } catch (error) {
      console.error('Error fetching help categories:', error);
      toast.error('Failed to load help categories');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenModal = (category = null) => {
    if (category) {
      setEditingId(category._id);
      setFormData({
        title: category.title,
        icon: category.icon,
        color: category.color,
        isActive: category.isActive,
        questions: category.questions?.length ? category.questions.map(q => ({ q: q.q, a: q.a })) : [{ q: '', a: '' }]
      });
    } else {
      setEditingId(null);
      setFormData(emptyForm);
    }
    setIsModalOpen(true);
  };

  const handleQuestionChange = (idx, field, value) => {
    setFormData(prev => ({
      ...prev,
      questions: prev.questions.map((item, i) => i === idx ? { ...item, [field]: value } : item)
    }));
  };

  const addQuestionRow = () => {
    setFormData(prev => ({ ...prev, questions: [...prev.questions, { q: '', a: '' }] }));
  };

  const removeQuestionRow = (idx) => {
    setFormData(prev => ({ ...prev, questions: prev.questions.filter((_, i) => i !== idx) }));
  };

  const moveCategory = async (category, direction) => {
    const idx = categories.findIndex(c => c._id === category._id);
    const swapWith = categories[idx + direction];
    if (!swapWith) return;
    try {
      await Promise.all([
        api.put(`/admin/help-categories/${category._id}`, { order: swapWith.order }),
        api.put(`/admin/help-categories/${swapWith._id}`, { order: category.order })
      ]);
      fetchCategories();
    } catch (error) {
      toast.error('Failed to reorder categories');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      toast.error('Title is required');
      return;
    }
    const cleanedQuestions = formData.questions.filter(item => item.q.trim() && item.a.trim());

    try {
      setSaving(true);
      const payload = { ...formData, questions: cleanedQuestions };
      if (editingId) {
        await api.put(`/admin/help-categories/${editingId}`, payload);
        toast.success('Category updated');
      } else {
        await api.post('/admin/help-categories', { ...payload, order: categories.length });
        toast.success('Category created');
      }
      setIsModalOpen(false);
      fetchCategories();
    } catch (error) {
      console.error('Error saving help category:', error);
      toast.error(error.response?.data?.message || 'Failed to save category');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this help category? This cannot be undone.')) return;
    try {
      await api.delete(`/admin/help-categories/${id}`);
      toast.success('Category deleted');
      fetchCategories();
    } catch (error) {
      toast.error('Failed to delete category');
    }
  };

  return (
    <div className="p-6 bg-white rounded-xl shadow-sm space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
            <FiHelpCircle className="text-blue-600" /> Help & Support Categories
          </h2>
          <p className="text-sm text-gray-500">Manage the "Browse by Category" cards shown on the user app's Help &amp; Support page</p>
        </div>
        {canEdit && (
          <button
            onClick={() => handleOpenModal()}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg flex items-center gap-2 hover:bg-blue-700 transition-colors text-sm font-semibold"
          >
            <FiPlus /> Add Category
          </button>
        )}
      </div>

      {loading ? (
        <div className="text-center py-10 text-gray-500 text-sm">Loading help categories...</div>
      ) : categories.length === 0 ? (
        <div className="text-center py-10 text-gray-400 text-sm">No help categories yet. Click "Add Category" to create one.</div>
      ) : (
        <div className="space-y-2">
          {categories.map((category, idx) => {
            const Icon = ICON_MAP[category.icon] || FiHelpCircle;
            return (
              <div key={category._id} className="flex items-center gap-3 p-3 border border-gray-100 rounded-lg hover:bg-gray-50 transition-colors">
                <div className="flex flex-col">
                  <button disabled={!canEdit || idx === 0} onClick={() => moveCategory(category, -1)} className="text-gray-400 hover:text-gray-700 disabled:opacity-20 disabled:cursor-not-allowed">
                    <FiChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button disabled={!canEdit || idx === categories.length - 1} onClick={() => moveCategory(category, 1)} className="text-gray-400 hover:text-gray-700 disabled:opacity-20 disabled:cursor-not-allowed">
                    <FiChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: `${category.color}15` }}>
                  <Icon className="w-4.5 h-4.5" style={{ color: category.color }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm text-gray-800">{category.title}</p>
                  <p className="text-xs text-gray-400">{category.questions?.length || 0} question{category.questions?.length === 1 ? '' : 's'}</p>
                </div>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${category.isActive ? 'bg-green-50 text-green-700 border border-green-100' : 'bg-gray-100 text-gray-500 border border-gray-200'}`}>
                  {category.isActive ? 'Active' : 'Hidden'}
                </span>
                {canEdit && (
                  <button onClick={() => handleOpenModal(category)} className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Edit Category">
                    <FiEdit2 className="w-4 h-4" />
                  </button>
                )}
                {canDelete && (
                  <button onClick={() => handleDelete(category._id)} className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="Delete Category">
                    <FiTrash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add/Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <h3 className="font-bold text-gray-800">{editingId ? 'Edit Category' : 'Add Category'}</h3>
              <button onClick={() => setIsModalOpen(false)} className="p-1.5 text-gray-400 hover:bg-gray-100 rounded-full">
                <FiX className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Title</label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
                  placeholder="e.g. Booking & Services"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Icon</label>
                  <div className="grid grid-cols-5 gap-1.5">
                    {ICON_OPTIONS.map(({ name, Icon }) => (
                      <button
                        type="button"
                        key={name}
                        onClick={() => setFormData(prev => ({ ...prev, icon: name }))}
                        className={`p-2 rounded-lg border flex items-center justify-center transition-colors ${formData.icon === name ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'}`}
                      >
                        <Icon className={`w-4 h-4 ${formData.icon === name ? 'text-blue-600' : 'text-gray-500'}`} />
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Color</label>
                  <input
                    type="color"
                    value={formData.color}
                    onChange={(e) => setFormData(prev => ({ ...prev, color: e.target.value }))}
                    className="w-full h-9 rounded-lg border border-gray-200 cursor-pointer"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.isActive}
                  onChange={(e) => setFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                  className="w-4 h-4 rounded border-gray-300 accent-blue-600"
                />
                <span className="text-xs font-semibold text-gray-600">Visible to users</span>
              </label>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-gray-600">Questions & Answers</label>
                  <button type="button" onClick={addQuestionRow} className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1">
                    <FiPlus className="w-3 h-3" /> Add Question
                  </button>
                </div>
                <div className="space-y-3">
                  {formData.questions.map((item, idx) => (
                    <div key={idx} className="p-3 bg-gray-50 rounded-lg border border-gray-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-gray-400 uppercase">Question {idx + 1}</span>
                        {formData.questions.length > 1 && (
                          <button type="button" onClick={() => removeQuestionRow(idx)} className="text-red-500 hover:text-red-700">
                            <FiTrash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={item.q}
                        onChange={(e) => handleQuestionChange(idx, 'q', e.target.value)}
                        placeholder="Question"
                        className="w-full px-3 py-1.5 rounded-md border border-gray-200 text-xs focus:border-blue-500 outline-none"
                      />
                      <textarea
                        value={item.a}
                        onChange={(e) => handleQuestionChange(idx, 'a', e.target.value)}
                        placeholder="Answer"
                        rows={2}
                        className="w-full px-3 py-1.5 rounded-md border border-gray-200 text-xs focus:border-blue-500 outline-none resize-none"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full bg-blue-600 text-white rounded-lg py-2.5 text-sm font-bold hover:bg-blue-700 transition-colors disabled:opacity-60"
              >
                {saving ? 'Saving...' : (editingId ? 'Save Changes' : 'Create Category')}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default HelpCategories;
