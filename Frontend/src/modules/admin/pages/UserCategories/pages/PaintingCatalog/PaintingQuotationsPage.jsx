import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { FiPlus, FiEdit, FiTrash2, FiSearch, FiFileText, FiX, FiCheckCircle } from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import QuotationReview from './QuotationReview';

const PaintingQuotationsPage = () => {
  const [loading, setLoading] = useState(false);
  const [quotations, setQuotations] = useState([]);
  const [brands, setBrands] = useState([]);
  const [products, setProducts] = useState([]);
  const [rates, setRates] = useState([]);
  
  const [selectedQuotationId, setSelectedQuotationId] = useState(() => new URLSearchParams(window.location.search).get('quotation'));

  // Filters & Search
  const [quoteSearch, setQuoteSearch] = useState('');
  const [quoteStatus, setQuoteStatus] = useState('all');
  const [quoteVendor, setQuoteVendor] = useState('all');
  const [quoteCustomer, setQuoteCustomer] = useState('all');
  const [quotePropType, setQuotePropType] = useState('all');
  const [quoteSort, setQuoteSort] = useState('newest');
  const [quoteStartDate, setQuoteStartDate] = useState('');
  const [quoteEndDate, setQuoteEndDate] = useState('');

  // Modals state
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [quoteForm, setQuoteForm] = useState({
    customerName: '', customerPhone: '', interiorArea: '', exteriorArea: '',
    interiorPaintId: '', exteriorPaintId: '', labourId: '', discount: '', gstPercentage: 18
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const qRes = await paintingService.getQuotations({
        search: quoteSearch.trim() || undefined,
        status: quoteStatus === 'all' ? undefined : quoteStatus,
        vendorId: quoteVendor === 'all' ? undefined : quoteVendor,
        customerId: quoteCustomer === 'all' ? undefined : quoteCustomer,
        propertyType: quotePropType === 'all' ? undefined : quotePropType,
        sort: quoteSort,
        startDate: quoteStartDate || undefined,
        endDate: quoteEndDate || undefined
      });
      if (qRes.success) setQuotations(qRes.data || []);

      // Load products, brands, and rates for manual quote creation
      const [bRes, pRes, rRes] = await Promise.all([
        paintingService.getBrands(),
        paintingService.getProducts(),
        paintingService.getLabourRates()
      ]);
      if (bRes.success) setBrands(bRes.data || []);
      if (pRes.success) setProducts(pRes.data || []);
      if (rRes.success) setRates(rRes.data || []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load quotations list');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [quoteSearch, quoteStatus, quoteVendor, quoteCustomer, quotePropType, quoteSort, quoteStartDate, quoteEndDate]);

  const handleQuoteSubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...quoteForm,
        interiorArea: Number(quoteForm.interiorArea || 0),
        exteriorArea: Number(quoteForm.exteriorArea || 0),
        discount: Number(quoteForm.discount || 0),
        gstPercentage: Number(quoteForm.gstPercentage || 18)
      };

      if (editingId) {
        const res = await paintingService.updateQuotation(editingId, payload);
        if (res.success) toast.success('Quotation updated successfully!');
      } else {
        const res = await paintingService.createQuotation(payload);
        if (res.success) toast.success('Quotation generated successfully!');
      }
      setShowModal(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Operation failed');
    }
  };

  const handleEditQuotation = (quote) => {
    setQuoteForm({
      customerName: quote.customerName || '',
      customerPhone: quote.customerPhone || '',
      interiorArea: quote.interiorArea || '',
      exteriorArea: quote.exteriorArea || '',
      interiorPaintId: quote.interiorPaintId?._id || quote.interiorPaintId || '',
      exteriorPaintId: quote.exteriorPaintId?._id || quote.exteriorPaintId || '',
      labourId: quote.labourId?._id || quote.labourId || '',
      discount: quote.calculation?.discount || '',
      gstPercentage: quote.gstPercentage || 18
    });
    setEditingId(quote._id);
    setShowModal(true);
  };

  const handleDeleteQuotation = async (id) => {
    if (!window.confirm('Delete this quotation record?')) return;
    try {
      await paintingService.deleteQuotation(id);
      toast.success('Quotation deleted');
      loadData();
    } catch (err) {
      toast.error('Failed to delete quotation');
    }
  };

  const openAddModal = () => {
    setEditingId(null);
    setQuoteForm({
      customerName: '', customerPhone: '', interiorArea: '', exteriorArea: '',
      interiorPaintId: '', exteriorPaintId: '', labourId: '', discount: '', gstPercentage: 18
    });
    setShowModal(true);
  };

  if (selectedQuotationId) {
    return (
      <QuotationReview 
        quotationId={selectedQuotationId} 
        onBack={() => {
          setSelectedQuotationId(null);
          loadData();
        }} 
      />
    );
  }

  const hasActiveFilters =
    Boolean(quoteSearch.trim()) ||
    quoteStatus !== 'all' ||
    quoteVendor !== 'all' ||
    quoteCustomer !== 'all' ||
    quotePropType !== 'all' ||
    quoteSort !== 'newest' ||
    Boolean(quoteStartDate) ||
    Boolean(quoteEndDate);

  const resetFilters = () => {
    setQuoteSearch('');
    setQuoteStatus('all');
    setQuoteVendor('all');
    setQuoteCustomer('all');
    setQuotePropType('all');
    setQuoteSort('newest');
    setQuoteStartDate('');
    setQuoteEndDate('');
  };

  const getStatusBadge = (status = '') => {
    switch (status) {
      case 'ADMIN_APPROVED':
      case 'CUSTOMER_ACCEPTED':
      case 'CONVERTED_TO_ORDER':
        return {
          wrap: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
          dot: 'bg-emerald-500'
        };
      case 'SUBMITTED_TO_ADMIN':
      case 'UNDER_REVIEW':
      case 'SENT_TO_CUSTOMER':
        return {
          wrap: 'bg-sky-50 text-sky-700 border-sky-200/80',
          dot: 'bg-sky-500'
        };
      case 'REVISION_REQUESTED':
        return {
          wrap: 'bg-amber-50 text-amber-700 border-amber-200/80',
          dot: 'bg-amber-500'
        };
      case 'ADMIN_REJECTED':
      case 'CUSTOMER_REJECTED':
        return {
          wrap: 'bg-rose-50 text-rose-700 border-rose-200/80',
          dot: 'bg-rose-500'
        };
      default:
        return {
          wrap: 'bg-slate-100 text-slate-600 border-slate-200/80',
          dot: 'bg-slate-400'
        };
    }
  };

  return (
    <div className="space-y-5">
      {/* Title & Add button */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">Painting Quotations</h2>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200/80 tabular-nums">
              {quotations.length}
            </span>
          </div>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Manage custom vendor estimates and review billing breakdown.
          </p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-semibold rounded-xl transition-all shadow-xs hover:shadow-sm cursor-pointer shrink-0"
        >
          <FiPlus className="w-4 h-4" />
          Add Custom Quote
        </button>
      </div>

      {/* Filters Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Search */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
              Search
            </label>
            <div className="relative">
              <FiSearch className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="ID, Customer, Phone..."
                value={quoteSearch}
                onChange={e => setQuoteSearch(e.target.value)}
                className="w-full pl-9 pr-8 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 transition-colors"
              />
              {quoteSearch && (
                <button
                  type="button"
                  onClick={() => setQuoteSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <FiX className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Status */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
              Status
            </label>
            <select
              value={quoteStatus}
              onChange={e => setQuoteStatus(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-700 outline-none focus:border-slate-400 transition-colors"
            >
              <option value="all">All Statuses</option>
              <option value="SUBMITTED_TO_ADMIN">Submitted to Admin</option>
              <option value="UNDER_REVIEW">Under Review</option>
              <option value="REVISION_REQUESTED">Revision Requested</option>
              <option value="ADMIN_APPROVED">Admin Approved</option>
              <option value="ADMIN_REJECTED">Admin Rejected</option>
              <option value="SENT_TO_CUSTOMER">Sent to Customer</option>
              <option value="CUSTOMER_ACCEPTED">Customer Accepted</option>
              <option value="CUSTOMER_REJECTED">Customer Rejected</option>
              <option value="CONVERTED_TO_ORDER">Converted to Order</option>
            </select>
          </div>

          {/* Vendor */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
              Vendor
            </label>
            <select
              value={quoteVendor}
              onChange={e => setQuoteVendor(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-700 outline-none focus:border-slate-400 transition-colors"
            >
              <option value="all">All Vendors</option>
              {Array.from(new Map(
                quotations
                  .filter(q => q.vendorId)
                  .map(q => [q.vendorId._id, q.vendorId.name])
              ).entries()).map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </div>

          {/* Customer */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
              Customer
            </label>
            <select
              value={quoteCustomer}
              onChange={e => setQuoteCustomer(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-700 outline-none focus:border-slate-400 transition-colors"
            >
              <option value="all">All Customers</option>
              {Array.from(new Map(
                quotations
                  .filter(q => q.customerId || q.customerName)
                  .map(q => [q.customerId?._id || q.customerName, q.customerId?.name || q.customerName])
              ).entries()).map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end">
          {/* Date Range Start */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
              From Date
            </label>
            <input
              type="date"
              value={quoteStartDate}
              onChange={e => setQuoteStartDate(e.target.value)}
              className="w-full px-3.5 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-700 focus:outline-none focus:border-slate-400 transition-colors"
            />
          </div>

          {/* Date Range End */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
              To Date
            </label>
            <input
              type="date"
              value={quoteEndDate}
              onChange={e => setQuoteEndDate(e.target.value)}
              className="w-full px-3.5 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-700 focus:outline-none focus:border-slate-400 transition-colors"
            />
          </div>

          {/* Property Type */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
              Property Type
            </label>
            <select
              value={quotePropType}
              onChange={e => setQuotePropType(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-700 outline-none focus:border-slate-400 transition-colors"
            >
              <option value="all">All Types</option>
              <option value="1BHK">1 BHK</option>
              <option value="2BHK">2 BHK</option>
              <option value="3BHK">3 BHK</option>
              <option value="4BHK">4 BHK</option>
            </select>
          </div>

          {/* Sorting + Reset */}
          <div className="flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                Sort By
              </label>
              <select
                value={quoteSort}
                onChange={e => setQuoteSort(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-700 outline-none focus:border-slate-400 transition-colors"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="highest">Highest Amount</option>
                <option value="lowest">Lowest Amount</option>
              </select>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="Reset all filters"
                className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-600 transition-colors cursor-pointer shrink-0"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table Container */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-9 h-9 border-[3px] border-slate-300 border-t-slate-800 rounded-full animate-spin" />
          </div>
        ) : quotations.length === 0 ? (
          <div className="text-center py-16 px-4">
            <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <FiFileText className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-slate-700">No quotations found</p>
            <p className="text-xs text-slate-400 mt-1">
              {hasActiveFilters ? 'Try adjusting or resetting your active filters.' : 'Create a custom quote to get started.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80">
                  <th className="px-5 py-3.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Quote Details</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Customer</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Vendor</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Amount & Area</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {quotations.map(quote => {
                  const badge = getStatusBadge(quote.status);
                  const totalArea = Math.round(((quote.property?.interiorArea || 0) + (quote.property?.ceilingArea || 0) + (quote.property?.exteriorArea || 0)) * 100) / 100;
                  const vendorName = quote.vendorId?.name || 'N/A';
                  return (
                    <tr key={quote._id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5">
                        <span className="font-mono font-semibold text-slate-900 text-[13px]">
                          #{quote._id.slice(-8).toUpperCase()}
                        </span>
                        <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                          {quote.property?.propertyType || quote.consultationId?.propertyType || 'Custom Layout'}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{quote.customerId?.name || quote.customerName || 'N/A'}</p>
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">{quote.customerId?.phone || quote.customerPhone || 'N/A'}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-slate-100 border border-slate-200/80 text-[11px] font-semibold text-slate-600 flex items-center justify-center shrink-0">
                            {vendorName.charAt(0).toUpperCase()}
                          </span>
                          <span className="font-medium text-slate-700">{vendorName}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="text-slate-900 font-semibold tabular-nums">
                          ₹{(quote.summary?.grandTotal || quote.calculation?.grandTotal || 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-[11px] text-slate-500 font-medium mt-0.5 tabular-nums">
                          {quote.categoryBreakdown
                            ? `${totalArea.toLocaleString('en-IN')} sq ft`
                            : `Mat: ₹${(quote.summary?.materialCost || quote.calculation?.paintCost || 0).toFixed(0)} · Lab: ₹${(quote.summary?.labourCost || quote.calculation?.labourCost || 0).toFixed(0)}`}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.wrap}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                          {quote.status?.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setSelectedQuotationId(quote._id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-900 text-slate-700 hover:text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <FiFileText className="w-3.5 h-3.5" /> Review
                          </button>
                          <button
                            onClick={() => handleEditQuotation(quote)}
                            title="Edit quotation"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            <FiEdit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteQuotation(quote._id)}
                            title="Delete quotation"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <FiTrash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Manual Quotation Add/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl border border-gray-100 flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-gray-50 flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900 font-sans">
                {editingId ? 'Edit Quotation Estimate' : 'Generate New Custom Quotation'}
              </h3>
              <button 
                onClick={() => setShowModal(false)}
                className="p-1.5 hover:bg-gray-100 rounded-full transition-all cursor-pointer text-gray-400 hover:text-gray-700"
              >
                <FiX className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleQuoteSubmit} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-1.5">Customer Name</label>
                  <input
                    type="text"
                    required
                    value={quoteForm.customerName}
                    onChange={e => setQuoteForm({...quoteForm, customerName: e.target.value})}
                    placeholder="Enter name"
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-1.5">Customer Phone</label>
                  <input
                    type="tel"
                    required
                    value={quoteForm.customerPhone}
                    onChange={e => setQuoteForm({...quoteForm, customerPhone: e.target.value})}
                    placeholder="10 digit number"
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-1.5">Interior Area (sqft)</label>
                  <input
                    type="number"
                    value={quoteForm.interiorArea}
                    onChange={e => setQuoteForm({...quoteForm, interiorArea: e.target.value})}
                    placeholder="0"
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-1.5">Exterior Area (sqft)</label>
                  <input
                    type="number"
                    value={quoteForm.exteriorArea}
                    onChange={e => setQuoteForm({...quoteForm, exteriorArea: e.target.value})}
                    placeholder="0"
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-1.5">Interior Paint Product</label>
                <select
                  value={quoteForm.interiorPaintId}
                  onChange={e => setQuoteForm({...quoteForm, interiorPaintId: e.target.value})}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:border-blue-500 font-semibold text-gray-700"
                >
                  <option value="">None / Not Selected</option>
                  {products.map(p => (
                    <option key={p._id} value={p._id}>
                      {p.brandId?.name || 'Paint'} - {p.paintName} ({p.category}) - ₹{p.price}/L
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-1.5">Exterior Paint Product</label>
                <select
                  value={quoteForm.exteriorPaintId}
                  onChange={e => setQuoteForm({...quoteForm, exteriorPaintId: e.target.value})}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:border-blue-500 font-semibold text-gray-700"
                >
                  <option value="">None / Not Selected</option>
                  {products.map(p => (
                    <option key={p._id} value={p._id}>
                      {p.brandId?.name || 'Paint'} - {p.paintName} ({p.category}) - ₹{p.price}/L
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-1.5">Labour Cost Matrix Rate</label>
                <select
                  value={quoteForm.labourId}
                  onChange={e => setQuoteForm({...quoteForm, labourId: e.target.value})}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:border-blue-500 font-semibold text-gray-700"
                >
                  <option value="">Select Labour Rate Scheme</option>
                  {rates.map(r => (
                    <option key={r._id} value={r._id}>
                      {r.workType} ({r.application}) - ₹{r.pricePerSqft}/sqft
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-1.5">Discount Value (₹)</label>
                  <input
                    type="number"
                    value={quoteForm.discount}
                    onChange={e => setQuoteForm({...quoteForm, discount: e.target.value})}
                    placeholder="0"
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-1.5">GST Rate (%)</label>
                  <input
                    type="number"
                    value={quoteForm.gstPercentage}
                    onChange={e => setQuoteForm({...quoteForm, gstPercentage: e.target.value})}
                    placeholder="18"
                    className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-gray-50 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-xl text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold cursor-pointer"
                >
                  Generate Estimate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PaintingQuotationsPage;
