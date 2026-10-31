import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
  FiExternalLink, FiImage, FiChevronUp, FiChevronDown, FiEdit3, FiPackage, FiLayout, FiRefreshCw
} from 'react-icons/fi';
import api from '../../../../../services/api';
import { categoryService, categoryTemplateService, zoneService } from '../../../../../services/catalogService';
import { adminInteriorBannerService } from '../../../../../services/imageBoxService';
import InteriorBannerManager from './InteriorBannerManager';

// One simple place to run the customer-facing Interior pages:
//   /user/interior            - hero banners, room category tiles, "Inspired Spaces" products
//   /user/category/<slug>     - one room page: starting price, price details, products, consultation
// Everything here uses the same data the customer app reads, so a change shows up there as soon as
// it is saved. Detailed editing (page builder, product catalog) is one click away per room.

const STATUS_OPTIONS = [
  { value: 'active', label: 'Visible' },
  { value: 'coming_soon', label: 'Coming soon' },
  { value: 'inactive', label: 'Hidden' }
];

const HIGHLIGHT_ICONS = [
  { value: 'leaf', label: 'Leaf' },
  { value: 'drop', label: 'Water drop' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'home', label: 'Home' },
  { value: 'shield', label: 'Shield' },
  { value: 'truck', label: 'Delivery' },
  { value: 'tool', label: 'Tool' },
  { value: 'clock', label: 'Calendar' },
  { value: 'star', label: 'Star' }
];

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const InteriorStorefrontPage = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [rooms, setRooms] = useState([]); // [{ cat, page, productCount }]
  const [allZones, setAllZones] = useState([]);
  const [bannerCount, setBannerCount] = useState(0);
  const [templateCode] = useState('IMAGE_CONSULTANT');
  const [savingId, setSavingId] = useState(null);
  // Phone preview of a customer page (an iframe of the real customer app). '' = hidden.
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewKey, setPreviewKey] = useState(0);

  // Texts of the customer Interior page that are not part of a hero banner.
  const [cfg, setCfg] = useState(null);
  const [cfgSaving, setCfgSaving] = useState(false);
  const loadCfg = useCallback(async () => {
    try {
      const res = await api.get('/admin/interior-storefront-config');
      setCfg(res.data?.data || null);
    } catch {
      toast.error('Could not load the page texts');
    }
  }, []);
  useEffect(() => { loadCfg(); }, [loadCfg]);

  const setCfgField = (patch) => setCfg((c) => ({ ...c, ...patch }));
  const setHighlight = (i, patch) =>
    setCfg((c) => ({ ...c, highlights: c.highlights.map((h, idx) => (idx === i ? { ...h, ...patch } : h)) }));
  const saveCfg = async () => {
    try {
      setCfgSaving(true);
      await api.put('/admin/interior-storefront-config', cfg);
      toast.success('Page texts saved');
      setPreviewKey((k) => k + 1);
      loadCfg();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save');
    } finally {
      setCfgSaving(false);
    }
  };

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [tplRes, catRes, zoneRes, bannerRes] = await Promise.all([
        categoryTemplateService.getAll(),
        categoryService.getAll(),
        zoneService.getAll().catch(() => ({ zones: [] })),
        adminInteriorBannerService.getAll().catch(() => ({ data: [] }))
      ]);

      const templates = tplRes?.templates || tplRes?.data || [];
      const tpl = templates.find((t) => t.code === templateCode);
      const all = catRes?.categories || [];
      const cats = all
        .filter((c) => tpl && String(c.templateId) === String(tpl._id))
        .sort((a, b) => (a.homeOrder ?? 0) - (b.homeOrder ?? 0));

      setAllZones(zoneRes?.zones || zoneRes?.data || []);
      const banners = bannerRes?.data || bannerRes?.banners || [];
      setBannerCount(Array.isArray(banners) ? banners.length : 0);

      const rows = await Promise.all(cats.map(async (cat) => {
        const [pageRes, prodRes] = await Promise.all([
          api.get(`/admin/consultant-pages/${cat.id}`).catch(() => null),
          api.get('/admin/consultant-products', { params: { categoryId: cat.id, limit: 1 } }).catch(() => null)
        ]);
        return {
          cat,
          page: pageRes?.data?.data || {},
          productCount: Number(prodRes?.data?.total) || 0
        };
      }));
      setRooms(rows);
    } catch (err) {
      console.error('Interior storefront load error:', err);
      toast.error('Could not load the storefront');
    } finally {
      setLoading(false);
    }
  }, [templateCode]);

  useEffect(() => { load(); }, [load]);

  const patchRoom = (id, patch) =>
    setRooms((prev) => prev.map((r) => (String(r.cat.id) === String(id) ? { ...r, ...patch } : r)));

  const changeStatus = async (room, status) => {
    try {
      setSavingId(room.cat.id);
      await categoryService.update(room.cat.id, { status });
      patchRoom(room.cat.id, { cat: { ...room.cat, status } });
      toast.success(status === 'active' ? 'Shown on the storefront' : status === 'inactive' ? 'Hidden from the storefront' : 'Marked coming soon');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Could not change visibility');
    } finally {
      setSavingId(null);
    }
  };

  // Swap display order with the neighbour (homeOrder is what the customer app sorts the tiles by).
  const move = async (index, dir) => {
    const other = index + dir;
    if (other < 0 || other >= rooms.length) return;
    const a = rooms[index].cat;
    // Equal orders would make the swap a no-op, so renumber the whole list instead.
    const reordered = [...rooms];
    [reordered[index], reordered[other]] = [reordered[other], reordered[index]];
    try {
      setSavingId(a.id);
      await Promise.all(reordered.map((r, i) => categoryService.updateOrder(r.cat.id, i + 1)));
      setRooms(reordered.map((r, i) => ({ ...r, cat: { ...r.cat, homeOrder: i + 1 } })));
      toast.success('Order updated');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not change the order');
    } finally {
      setSavingId(null);
    }
  };

  const goManage = (room, tab) =>
    navigate(`/admin/user-categories/templates/${templateCode}/manage?tab=${tab}&category=${room.cat.id}`);

  return (
    <div className={previewUrl ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_390px] gap-6 items-start' : ''}>
    <div className="space-y-6 min-w-0">
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 to-indigo-950 p-6 rounded-3xl text-white shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 px-3 py-1 rounded-full">
            Customer app
          </span>
          <h1 className="text-2xl font-black mt-2 tracking-tight">Interior Storefront</h1>
          <p className="text-xs text-slate-300 mt-1 max-w-xl">
            Run what customers see on the Interior page and on each room page: banners, which rooms appear and in what order,
            and the starting price of every room.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => { setPreviewUrl('/user/interior'); setPreviewKey((k) => k + 1); }}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold flex items-center gap-2"
          >
            <FiExternalLink /> Preview customer page
          </button>
          <button
            type="button"
            onClick={load}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold flex items-center gap-2"
          >
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {/* 1. Top banner */}
      <InteriorBannerManager onChanged={() => setPreviewKey((k) => k + 1)} />

      {/* 2. Page texts: highlights strip, headings and the consultation card */}
      <div className="bg-white rounded-3xl border border-gray-150 shadow-sm p-5 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
          <div>
            <h2 className="text-sm font-black text-gray-900">2. Highlights &amp; page texts</h2>
            <p className="text-xs text-gray-500 mt-0.5 max-w-2xl">
              The strip under the banner (up to 4 items), the two section headings and the consultation card at the bottom of the Interior page.
              The banner text, button and badges are set per banner in Manage banners.
            </p>
          </div>
          <button type="button" onClick={saveCfg} disabled={!cfg || cfgSaving} className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0 disabled:opacity-50">
            {cfgSaving ? 'Saving…' : 'Save texts'}
          </button>
        </div>

        {!cfg ? (
          <p className="text-xs text-gray-400 py-4 text-center">Loading…</p>
        ) : (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-semibold text-gray-700 mb-2">Highlights strip</p>
              <div className="space-y-2">
                {cfg.highlights.map((h, i) => (
                  <div key={i} className="grid grid-cols-12 gap-2 items-center">
                    <select value={h.icon} onChange={(e) => setHighlight(i, { icon: e.target.value })} className="col-span-4 sm:col-span-3 px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white">
                      {HIGHLIGHT_ICONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    <input value={h.title} maxLength={40} onChange={(e) => setHighlight(i, { title: e.target.value })} placeholder="e.g. Premium Materials" className="col-span-6 sm:col-span-8 px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
                    <button type="button" onClick={() => setCfgField({ highlights: cfg.highlights.filter((_, idx) => idx !== i) })} className="col-span-2 sm:col-span-1 py-2.5 rounded-xl bg-red-50 text-red-600 text-sm font-bold">✕</button>
                  </div>
                ))}
              </div>
              {cfg.highlights.length < 4 && (
                <button type="button" onClick={() => setCfgField({ highlights: [...cfg.highlights, { icon: 'leaf', title: '' }] })} className="mt-2 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold">
                  + Add item
                </button>
              )}
              <p className="text-[11px] text-gray-500 mt-2">Leave the list empty to hide the strip.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Rooms heading</label>
                <input value={cfg.roomsTitle} maxLength={60} onChange={(e) => setCfgField({ roomsTitle: e.target.value })} className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Inspired spaces heading</label>
                <input value={cfg.inspiredTitle} maxLength={60} onChange={(e) => setCfgField({ inspiredTitle: e.target.value })} className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
              </div>
            </div>

            <div className="rounded-xl bg-gray-50 border border-gray-100 p-4 space-y-3">
              <p className="text-xs font-semibold text-gray-700">Consultation card (bottom of the page)</p>
              <input value={cfg.offerTitle} maxLength={80} onChange={(e) => setCfgField({ offerTitle: e.target.value })} placeholder="Title" className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white" />
              <input value={cfg.offerSubtitle} maxLength={160} onChange={(e) => setCfgField({ offerSubtitle: e.target.value })} placeholder="Short text" className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white" />
              <input value={cfg.offerCta} maxLength={40} onChange={(e) => setCfgField({ offerCta: e.target.value })} placeholder="Button text" className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white" />
            </div>
          </div>
        )}
      </div>

      {/* 3. Rooms */}
      <div className="bg-white rounded-3xl border border-gray-150 shadow-sm p-5 space-y-4">
        <div className="border-b border-gray-100 pb-3">
          <h2 className="text-sm font-black text-gray-900">3. Rooms on the storefront</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Each room is one tile on the Interior page and opens its own room page. Use the arrows to reorder, the dropdown to show or hide a room,
            and see the starting price customers get (prices are set in Services → Pricing).
          </p>
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600" />
          </div>
        ) : rooms.length === 0 ? (
          <div className="p-8 text-center rounded-2xl border border-dashed border-gray-300 space-y-2">
            <p className="text-sm font-bold text-gray-700">No rooms yet</p>
            <p className="text-xs text-gray-400">Create a category under the Image based template first, then it appears here.</p>
            <button
              type="button"
              onClick={() => navigate(`/admin/user-categories/templates/${templateCode}/manage`)}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
            >
              Go to Image based setup
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {rooms.map((room, i) => {
              const { cat } = room;
              const img = cat.bannerImage || cat.homeIconUrl || cat.imageUrl;
              const busy = String(savingId) === String(cat.id);
              return (
                <div key={cat.id} className="rounded-2xl border border-gray-200 p-4 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                  <div className="flex items-center gap-3 min-w-0 lg:w-72">
                    <div className="flex flex-col">
                      <button type="button" disabled={i === 0 || busy} onClick={() => move(i, -1)} className="p-1 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30" title="Move up"><FiChevronUp /></button>
                      <button type="button" disabled={i === rooms.length - 1 || busy} onClick={() => move(i, 1)} className="p-1 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30" title="Move down"><FiChevronDown /></button>
                    </div>
                    <div className="w-16 h-16 rounded-xl bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center">
                      {img ? <img src={img} alt="" className="w-full h-full object-cover" /> : <FiImage className="text-gray-300 w-6 h-6" />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900 truncate">{cat.title}</p>
                      <p className="text-[11px] text-gray-400 truncate">/user/category/{cat.slug}</p>
                    </div>
                  </div>

                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1">On the storefront</label>
                      <select
                        value={cat.status}
                        disabled={busy}
                        onChange={(e) => changeStatus(room, e.target.value)}
                        className="w-full px-3 py-2 text-xs font-semibold border border-gray-200 rounded-xl bg-white"
                      >
                        {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap lg:flex-col gap-2 lg:w-44">
                    <button type="button" onClick={() => goManage(room, 'page_builder')} className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1.5">
                      <FiLayout /> Design room page
                    </button>
                    <button type="button" onClick={() => goManage(room, 'products')} className="px-3 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 text-xs font-bold flex items-center gap-1.5">
                      <FiPackage /> Products ({room.productCount})
                    </button>
                    <button type="button" onClick={() => { setPreviewUrl(`/user/category/${cat.slug}`); setPreviewKey((k) => k + 1); }} className="px-3 py-2 rounded-xl bg-gray-50 hover:bg-gray-100 text-gray-600 text-xs font-bold flex items-center gap-1.5">
                      <FiEdit3 /> Preview room
                    </button>
                  </div>
                  </div>

                  {/* Prices are NOT edited here - one place only: Services -> Pricing configuration. */}
                  <div className="rounded-xl bg-gray-50 border border-gray-100 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <p className="text-xs text-gray-600">
                      <span className="font-bold text-gray-800">Starting price: </span>
                      {(room.page?.setZonePrices || []).length > 0
                        ? room.page.setZonePrices.map((r) => `${(allZones.find((z) => String(z._id) === String(r.zoneId)) || {}).name || 'Zone'}: ${inr(r.price)}`).join(' · ')
                        : (room.page?.setPrice > 0 ? `${inr(room.page.setPrice)} (all zones)` : 'not set')}
                    </p>
                    <button type="button" onClick={() => goManage(room, 'consultation_fee')} className="text-xs font-bold text-indigo-600 hover:underline text-left">
                      Change fee in Consultation Fee
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <p className="text-[11px] text-gray-400 text-center">
        Photos, hero banners, titles and product prices are edited in their own steps linked above. This page controls what is shown and in which order.
      </p>
    </div>

    {previewUrl && (
      <div className="xl:sticky xl:top-6 bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="text-sm font-bold text-gray-900">Customer preview</p>
            <p className="text-[11px] text-gray-500 truncate max-w-[220px]">{previewUrl}</p>
          </div>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setPreviewKey((k) => k + 1)} className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 flex items-center gap-1"><FiRefreshCw className="w-3 h-3" /> Reload</button>
            <a href={previewUrl} target="_blank" rel="noreferrer" className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 flex items-center gap-1"><FiExternalLink className="w-3 h-3" /> Open</a>
            <button type="button" onClick={() => setPreviewUrl('')} className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-xs font-bold text-red-600">Close</button>
          </div>
        </div>
        <div className="mx-auto w-[340px] rounded-[2.2rem] border-[9px] border-gray-900 bg-gray-900 shadow-xl overflow-hidden">
          <iframe key={previewKey} title="Customer preview" src={previewUrl} className="w-full h-[640px] bg-white block" />
        </div>
        <p className="text-[11px] text-gray-500 text-center mt-3">This is the live customer app. Press Reload after saving a change.</p>
      </div>
    )}
    </div>
  );
};

export default InteriorStorefrontPage;
