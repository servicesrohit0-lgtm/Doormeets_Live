import React, { useState, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import {
  FiVideo, FiHelpCircle, FiUsers, FiBarChart2, FiPlus, FiEdit2,
  FiTrash2, FiCheck, FiX, FiRefreshCw, FiZap, FiAlertTriangle,
  FiChevronDown, FiChevronUp, FiStar, FiActivity, FiUpload
} from 'react-icons/fi';
import {
  getTrainingStats, listVideos, createVideo, updateVideo, deleteVideo,
  listQuestions, createQuestion, updateQuestion, deleteQuestion,
  listAttempts, assignRetraining, assignRetrainingToZone, freezeVendor, unfreezeVendor
} from '../../../../services/adminTrainingService';
import { getSettings, updateSettings } from '../../services/settingsService';
import { uploadToCloudinaryFull } from '../../../../utils/cloudinaryUpload';
import { zoneService, professionService } from '../../../../services/catalogService';
import useAdminRole from '../../hooks/useAdminRole';

// ────────────────────── CONSTANTS ──────────────────────
const TABS = [
  { id: 'stats', label: 'Overview', icon: FiBarChart2 },
  { id: 'videos', label: 'Training Videos', icon: FiVideo },
  { id: 'questions', label: 'MCQ Questions', icon: FiHelpCircle },
  { id: 'attempts', label: 'Vendor Attempts', icon: FiUsers }
];

const LEVEL_COLORS = {
  L1: { bg: 'bg-yellow-50', text: 'text-yellow-700', border: 'border-yellow-200' },
  L2: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  L3: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-200' }
};

// ────────────────────── MODAL COMPONENT ──────────────────────
const Modal = ({ title, onClose, children }) => {
  useEffect(() => {
    const mainEl = document.querySelector('main');
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    if (mainEl) mainEl.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
      if (mainEl) mainEl.style.overflow = "";
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/60 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white border border-gray-200 rounded-3xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-gray-900 font-bold text-lg">{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><FiX size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
};

// ────────────────────── STATS TAB ──────────────────────
const StatsTab = ({ stats }) => {
  if (!stats) return <div className="text-gray-500 text-center py-12">Loading stats...</div>;

  const levels = ['L1', 'L2', 'L3'];
  const total = stats.totalVendorsTrained || 0;

  return (
    <div className="space-y-6">
      {/* Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Attempts', value: stats.totalAttempts || 0, icon: FiActivity, color: 'text-blue-600', bg: 'bg-blue-50' },
          { label: 'Vendors Trained', value: total, icon: FiUsers, color: 'text-purple-600', bg: 'bg-purple-50' },
          { label: 'Pass Rate', value: `${stats.passRate || 0}%`, icon: FiCheck, color: 'text-green-600', bg: 'bg-green-50' },
          { label: 'Avg Score', value: `${stats.averageScore || 0}%`, icon: FiStar, color: 'text-yellow-600', bg: 'bg-yellow-50' }
        ].map((item, i) => (
          <div key={i} className="bg-white border border-gray-100 shadow-sm rounded-2xl p-4 flex flex-col items-center text-center">
            <div className={`p-3 rounded-full ${item.bg} mb-3`}>
              <item.icon className={item.color} size={20} />
            </div>
            <p className="text-2xl font-bold text-gray-900">{item.value}</p>
            <p className="text-gray-500 text-xs mt-1 font-medium uppercase tracking-wide">{item.label}</p>
          </div>
        ))}
      </div>

      {/* Level Distribution */}
      <div className="bg-white border border-gray-100 shadow-sm rounded-2xl p-6">
        <h4 className="text-gray-900 font-bold mb-6">Level Distribution</h4>
        {levels.map(level => {
          const entry = stats.levelDistribution?.find(l => l._id === level);
          const count = entry?.count || 0;
          const pct = total > 0 ? Math.round((count / total) * 100) : 0;
          const colors = LEVEL_COLORS[level];
          return (
            <div key={level} className="mb-4 last:mb-0">
              <div className="flex justify-between mb-2">
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${colors.bg} ${colors.text}`}>{level}</span>
                <span className="text-gray-600 text-sm font-medium">{count} vendors ({pct}%)</span>
              </div>
              <div className="w-full bg-gray-100 rounded-full h-2.5">
                <div
                  className={`h-2.5 rounded-full transition-all duration-700 ${level === 'L1' ? 'bg-yellow-400' : level === 'L2' ? 'bg-blue-500' : 'bg-red-500'
                    }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ────────────────────── VIDEOS TAB ──────────────────────
const VideosTab = ({ canCreate = true, canEdit = true, canDelete = true }) => {
  const [videos, setVideos] = useState([]);
  const [zones, setZones] = useState([]);
  const [professions, setProfessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingVideo, setEditingVideo] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [form, setForm] = useState({ title: '', description: '', videoUrl: '', videoSource: 'youtube', durationSeconds: 300, minWatchMinutes: '', isRequired: true, order: 0, allProfessions: true, professionIds: [], allZones: true, zoneIds: [] });

  useEffect(() => { loadVideos(); loadZones(); loadProfessions(); }, []);

  const loadVideos = async () => {
    try {
      setLoading(true);
      const res = await listVideos();
      setVideos(res.data || []);
    } catch { toast.error('Failed to load videos'); }
    finally { setLoading(false); }
  };

  const loadZones = async () => {
    try {
      const res = await zoneService.getAll();
      setZones(res.zones || res.data || []);
    } catch { /* zones optional here — video still saves as global */ }
  };

  const loadProfessions = async () => {
    try {
      const res = await professionService.getAll();
      const list = res.data || res.professions || [];
      setProfessions(list.filter((p) => p.status !== 'deleted' && p.status !== 'inactive'));
    } catch { /* professions optional here — video still saves as global */ }
  };

  const openCreate = () => {
    setEditingVideo(null);
    setForm({ title: '', description: '', videoUrl: '', videoSource: 'youtube', durationSeconds: 300, minWatchMinutes: '', isRequired: true, order: videos.length, allProfessions: true, professionIds: [], allZones: true, zoneIds: [] });
    setShowModal(true);
  };

  const openEdit = (video) => {
    setEditingVideo(video);
    const existingZoneIds = (video.zoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)));
    const existingProfessionIds = (video.professionIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)));
    setForm({
      title: video.title, description: video.description, videoUrl: video.videoUrl, videoSource: video.videoSource,
      durationSeconds: video.durationSeconds,
      minWatchMinutes: video.minWatchSeconds != null ? Math.round(video.minWatchSeconds / 60 * 10) / 10 : '',
      isRequired: video.isRequired, order: video.order,
      allProfessions: existingProfessionIds.length === 0, professionIds: existingProfessionIds,
      allZones: existingZoneIds.length === 0, zoneIds: existingZoneIds
    });
    setShowModal(true);
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      return toast.error('Please select a valid video file (MP4, WEBM, MOV, etc.)');
    }

    setUploading(true);
    setUploadProgress(0);
    try {
      const result = await uploadToCloudinaryFull(file, 'training_videos', (progress) => {
        setUploadProgress(progress);
      });
      // Cloudinary reports the real duration of the file it just received — using that instead
      // of leaving whatever was typed (or the stale 300s default) means "Minimum Watch Time"
      // below is validated against the ACTUAL video length, not a guess. Previously this field
      // was never touched by an upload at all, so pasting/uploading a shorter video than the
      // admin had typed a duration for let them set a minimum watch time the video could never
      // actually reach — a vendor could never satisfy it no matter how long they watched.
      const realDurationSeconds = Math.round(Number(result.duration) || 0);
      setForm(f => ({
        ...f,
        videoUrl: result.secure_url,
        videoSource: 'cloudinary',
        ...(realDurationSeconds > 0 ? { durationSeconds: realDurationSeconds } : {})
      }));
      toast.success(
        realDurationSeconds > 0
          ? `Video uploaded successfully! Duration auto-filled: ${Math.round(realDurationSeconds / 60 * 10) / 10} min.`
          : 'Video uploaded successfully!'
      );
    } catch (err) {
      console.error('Video upload failed', err);
      toast.error(err?.message || 'Failed to upload video file');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    if (!form.title || !form.videoUrl) return toast.error('Title and Video URL are required');
    const { allZones, allProfessions, minWatchMinutes, ...rest } = form;
    const durationSeconds = form.durationSeconds === '' ? 0 : form.durationSeconds;
    const order = form.order === '' ? 0 : form.order;
    const minWatchSeconds = minWatchMinutes === '' || minWatchMinutes == null ? null : Math.round(Number(minWatchMinutes) * 60);
    if (minWatchSeconds != null && minWatchSeconds > (durationSeconds || 0)) {
      return toast.error('Minimum watch time can\'t exceed the video duration');
    }
    const payload = {
      ...rest,
      durationSeconds,
      order,
      minWatchSeconds,
      professionIds: allProfessions ? [] : (form.professionIds || []),
      zoneIds: allZones ? [] : (form.zoneIds || [])
    };
    try {
      if (editingVideo) {
        await updateVideo(editingVideo._id, payload);
        toast.success('Video updated');
      } else {
        await createVideo(payload);
        toast.success('Video created');
      }
      setShowModal(false);
      loadVideos();
    } catch { toast.error('Save failed'); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this video permanently?')) return;
    try {
      await deleteVideo(id);
      toast.success('Video deleted');
      loadVideos();
    } catch { toast.error('Failed'); }
  };

  if (loading) return <div className="text-gray-500 text-center py-12">Loading...</div>;

  return (
    <div>
      <div className="flex justify-between items-center mb-2">
        <p className="text-gray-500 text-sm">{videos.length} training videos</p>
        {canCreate && (
          <button onClick={openCreate} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-white font-semibold text-sm transition-transform hover:scale-105 active:scale-95 shadow-md" style={{ backgroundColor: '#347989' }}>
            <FiPlus size={16} /> Add Video
          </button>
        )}
      </div>
      <p className="text-gray-400 text-xs mb-6">
        Vendors watch these in strict order (by Sequence position) — a video stays locked until the one before it is finished and its checkpoint quiz, if any, is submitted. Add checkpoint questions from the MCQ Questions tab and link them to a video.
      </p>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {videos.map(video => (
          <div key={video._id} className="bg-white border border-gray-100 shadow-sm rounded-2xl p-5 flex items-start gap-4 transition-all hover:shadow-md">
            <div className="w-12 h-12 rounded-xl bg-[#347989]/10 border border-[#347989]/20 flex items-center justify-center flex-shrink-0">
              <FiVideo className="text-[#347989]" size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <h4 className="text-gray-900 font-bold text-base">{video.title}</h4>
                <div className="flex gap-2">
                  {video.isRequired && <span className="text-xs bg-red-50 text-red-600 font-semibold border border-red-200 rounded-full px-2.5 py-0.5">Required</span>}
                  {!video.isActive && <span className="text-xs bg-red-100 text-red-700 font-semibold border border-red-200 rounded-full px-2.5 py-0.5">Inactive</span>}
                </div>
              </div>
              <p className="text-gray-500 text-sm mt-1 font-medium">Duration: {Math.floor(video.durationSeconds / 60)}m · Min. watch: {video.minWatchSeconds != null ? `${Math.round(video.minWatchSeconds / 60 * 10) / 10}m` : 'Full video'} · Views: {video.totalViews} · Sequence position: {video.order}</p>
              <p className="text-gray-400 text-xs mt-1 truncate max-w-md">{video.videoUrl}</p>
              <span className={`inline-block mt-2 text-xs font-semibold px-2.5 py-0.5 rounded-full border ${video.checkpointQuestionCount > 0 ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-gray-50 text-gray-400 border-gray-200'}`}>
                {video.checkpointQuestionCount > 0 ? `${video.checkpointQuestionCount} checkpoint question${video.checkpointQuestionCount === 1 ? '' : 's'}` : 'No checkpoint quiz'}
              </span>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {(!video.professionIds || video.professionIds.length === 0) ? (
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full border bg-amber-50 text-amber-700 border-amber-200">🛠️ All Professions</span>
                ) : (
                  video.professionIds.map((p, i) => (
                    <span key={i} className="text-xs font-semibold px-2.5 py-0.5 rounded-full border bg-amber-50 text-amber-700 border-amber-200">
                      🛠️ {p.name || p}
                    </span>
                  ))
                )}
                {(!video.zoneIds || video.zoneIds.length === 0) ? (
                  <span className="inline-block text-xs font-semibold px-2.5 py-0.5 rounded-full border bg-gray-50 text-gray-500 border-gray-200">All Zones</span>
                ) : (
                  video.zoneIds.map((z, i) => (
                    <span key={i} className="text-xs font-semibold px-2.5 py-0.5 rounded-full border bg-indigo-50 text-indigo-700 border-indigo-200">
                      {z.name || z}
                    </span>
                  ))
                )}
              </div>
            </div>
            {(canEdit || canDelete) && (
              <div className="flex gap-2 flex-shrink-0">
                {canEdit && (
                  <button onClick={() => openEdit(video)} className="p-2 bg-blue-50 hover:bg-blue-100 border border-blue-100 text-blue-600 rounded-lg transition-colors" title="Edit Video">
                    <FiEdit2 size={16} />
                  </button>
                )}
                {canDelete && (
                  <button onClick={() => handleDelete(video._id)} className="p-2 bg-red-50 hover:bg-red-100 border border-red-100 text-red-600 rounded-lg transition-colors" title="Delete Video">
                    <FiTrash2 size={16} />
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
        {videos.length === 0 && <div className="bg-gray-50 border border-dashed border-gray-300 rounded-2xl text-gray-500 text-center py-12">No videos yet. Add your first training video.</div>}
      </div>

      {showModal && (
        <Modal title={editingVideo ? 'Edit Video' : 'Add Training Video'} onClose={() => setShowModal(false)}>
          <div className="space-y-4">
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-1.5">Title *</label>
              <input
                type="text"
                value={form.title}
                onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Customer Service Excellence"
                className="w-full bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none transition-all"
              />
            </div>

            <div>
              <label className="block text-gray-700 text-sm font-bold mb-1.5">Description</label>
              <textarea
                value={form.description}
                onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                placeholder="Brief description..."
                rows={3}
                className="w-full bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none resize-none transition-all"
              />
            </div>

            <div>
              <label className="block text-gray-700 text-sm font-bold mb-1.5">Upload Video File or Enter URL *</label>
              
              {/* File Upload Box */}
              <div className="mb-3 p-4 border-2 border-dashed border-gray-300 hover:border-[#347989] rounded-2xl bg-gray-50/70 flex flex-col items-center justify-center transition-colors">
                <input
                  type="file"
                  accept="video/*"
                  id="training-video-file-input"
                  className="hidden"
                  onChange={handleFileUpload}
                  disabled={uploading}
                />
                <label htmlFor="training-video-file-input" className="cursor-pointer flex flex-col items-center w-full">
                  <div className="w-10 h-10 rounded-full bg-[#347989]/10 text-[#347989] flex items-center justify-center mb-2">
                    <FiUpload size={20} />
                  </div>
                  <span className="text-xs font-bold text-gray-700">
                    {uploading ? `Uploading Video... ${uploadProgress}%` : '📁 Click to Upload Video File'}
                  </span>
                  <span className="text-[10px] text-gray-400 mt-0.5">Supports MP4, WEBM, MOV (Direct Cloudinary Upload)</span>
                </label>

                {uploading && (
                  <div className="w-full bg-gray-200 rounded-full h-2 mt-3 overflow-hidden">
                    <div
                      className="bg-[#347989] h-2 rounded-full transition-all duration-300"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
              </div>

              <div className="relative flex items-center mb-3">
                <div className="flex-grow border-t border-gray-200"></div>
                <span className="flex-shrink mx-3 text-[10px] text-gray-400 font-bold uppercase tracking-wider">OR ENTER YOUTUBE / VIDEO URL</span>
                <div className="flex-grow border-t border-gray-200"></div>
              </div>

              <input
                type="text"
                value={form.videoUrl}
                onChange={e => setForm(f => ({ ...f, videoUrl: e.target.value }))}
                placeholder="https://... or dQw4w9WgXcQ"
                className="w-full bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none transition-all"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-gray-700 text-sm font-bold mb-1.5">Duration (seconds)</label>
                <input
                  type="number"
                  value={form.durationSeconds === 0 ? '' : form.durationSeconds}
                  onFocus={e => { if (e.target.value === '0') setForm(f => ({ ...f, durationSeconds: '' })); }}
                  onBlur={e => { if (e.target.value === '') setForm(f => ({ ...f, durationSeconds: 0 })); }}
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '') setForm(f => ({ ...f, durationSeconds: '' }));
                    else setForm(f => ({ ...f, durationSeconds: parseInt(val, 10) || 0 }));
                  }}
                  placeholder="300"
                  className="w-full bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none transition-all"
                />
                {/* Uploaded files auto-fill this from Cloudinary's own reported duration (see
                    handleFileUpload), so it's always accurate there. A YouTube/pasted URL has no
                    such check — this number is only ever what's typed here, and "Minimum Watch
                    Time" below is validated against THIS number, not the video's real length. If
                    it doesn't match the actual video, a vendor can be required to watch longer
                    than the video even runs, and can never pass. */}
                {form.videoSource !== 'cloudinary' && (
                  <p className="text-amber-600 text-[11px] font-semibold mt-1">
                    ⚠️ Not auto-detected for a YouTube/URL link — type the video's REAL length here. Minimum Watch Time is checked against this number, so a wrong value here can make the video impossible to pass.
                  </p>
                )}
              </div>
              <div>
                <label className="block text-gray-700 text-sm font-bold mb-1.5">Display Order</label>
                <input
                  type="number"
                  value={form.order === 0 ? '' : form.order}
                  onFocus={e => { if (e.target.value === '0') setForm(f => ({ ...f, order: '' })); }}
                  onBlur={e => { if (e.target.value === '') setForm(f => ({ ...f, order: 0 })); }}
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '') setForm(f => ({ ...f, order: '' }));
                    else setForm(f => ({ ...f, order: parseInt(val, 10) || 0 }));
                  }}
                  placeholder="1"
                  className="w-full bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-gray-700 text-sm font-bold mb-1.5">Minimum Watch Time (minutes)</label>
              <p className="text-gray-400 text-xs mb-2">Vendor must actually watch at least this long — seeking/fast-forwarding is blocked, so they can't skip ahead to fake it. Leave blank to require the full video.</p>
              <input
                type="number"
                step="0.5"
                min="0"
                value={form.minWatchMinutes}
                onChange={e => {
                  const val = e.target.value;
                  const durationMinutes = (form.durationSeconds || 0) / 60;
                  // Live feedback as they type, not just at Save — a value typed here can never
                  // exceed the video's own Duration (above), since a vendor can't watch longer
                  // than the video actually runs.
                  if (val !== '' && Number(val) > durationMinutes) {
                    toast.error(`Duration is only ${Math.round(durationMinutes * 10) / 10} min — set Minimum Watch Time to that or less.`);
                  }
                  setForm(f => ({ ...f, minWatchMinutes: val }));
                }}
                placeholder={`Full video (${Math.round((form.durationSeconds || 0) / 60 * 10) / 10} min)`}
                className="w-full bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none transition-all"
              />
            </div>

            <div className="flex items-center gap-3 mt-2">
              <button
                type="button"
                onClick={() => setForm(f => ({ ...f, isRequired: !f.isRequired }))}
                className={`px-4 py-2 rounded-xl text-sm font-bold border transition-all ${form.isRequired ? 'bg-red-50 border-red-200 text-red-600 hover:bg-red-100' : 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100'}`}
              >
                {form.isRequired ? '✓ Required Video' : 'Optional Video'}
              </button>
            </div>

            {/* Profession Targeting */}
            <div className="border border-amber-200 rounded-xl p-4 bg-amber-50/50">
              <label className="block text-sm font-bold text-gray-900 mb-3">🛠️ Profession Availability</label>
              <div className="flex items-center gap-3 mb-3">
                <input
                  id="videoAllProfessionsToggle"
                  type="checkbox"
                  checked={form.allProfessions}
                  onChange={(e) => {
                    const isChecked = e.target.checked;
                    setForm(f => ({ ...f, allProfessions: isChecked, professionIds: isChecked ? [] : f.professionIds }));
                  }}
                  className="h-4 w-4 accent-amber-600"
                />
                <label htmlFor="videoAllProfessionsToggle" className="text-sm font-semibold text-gray-800">
                  All Professions (visible to every vendor)
                </label>
              </div>
              {!form.allProfessions && (
                <div className="space-y-2">
                  <p className="text-xs text-gray-500 mb-2">Only vendors registered under one of these professions will see this video — e.g. a Carpenter + Electrician selection reaches both, but never a Plumber. Managed under Manage Professions.</p>
                  {professions.length === 0 ? (
                    <p className="text-xs text-gray-400 font-medium">No professions configured yet in Manage Professions.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {professions.map(prof => {
                        const pid = String(prof._id || prof.id);
                        const isSelected = (form.professionIds || []).some(id => String(id) === pid);
                        return (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => {
                              setForm(f => {
                                const newProfessionIds = isSelected
                                  ? (f.professionIds || []).filter(id => String(id) !== pid)
                                  : [...(f.professionIds || []), pid];
                                return { ...f, professionIds: newProfessionIds };
                              });
                            }}
                            className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-all ${
                              isSelected
                                ? 'bg-amber-600 text-white border-amber-600 shadow-md'
                                : 'bg-white text-gray-600 border-gray-300 hover:border-amber-400'
                            }`}
                          >
                            {isSelected ? '✓ ' : ''}{prof.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Zone Availability */}
            <div className="border border-indigo-200 rounded-xl p-4 bg-indigo-50/50">
              <label className="block text-sm font-bold text-gray-900 mb-3">📍 Zone Availability</label>
              <div className="flex items-center gap-3 mb-3">
                <input
                  id="videoAllZonesToggle"
                  type="checkbox"
                  checked={form.allZones}
                  onChange={(e) => {
                    const isChecked = e.target.checked;
                    setForm(f => ({ ...f, allZones: isChecked, zoneIds: isChecked ? [] : f.zoneIds }));
                  }}
                  className="h-4 w-4 accent-indigo-600"
                />
                <label htmlFor="videoAllZonesToggle" className="text-sm font-semibold text-gray-800">
                  Global / All Zones (visible to every vendor)
                </label>
              </div>
              {!form.allZones && (
                <div className="space-y-2">
                  <p className="text-xs text-gray-500 mb-2">Only vendors assigned to these zones will see this video:</p>
                  {zones.length === 0 ? (
                    <p className="text-xs text-gray-400 font-medium">No zones configured yet in Vendors Zone manager.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {zones.map(zone => {
                        const zid = String(zone._id || zone.id);
                        const isSelected = (form.zoneIds || []).some(id => String(id) === zid);
                        return (
                          <button
                            key={zid}
                            type="button"
                            onClick={() => {
                              setForm(f => {
                                const newZoneIds = isSelected
                                  ? (f.zoneIds || []).filter(id => String(id) !== zid)
                                  : [...(f.zoneIds || []), zid];
                                return { ...f, zoneIds: newZoneIds };
                              });
                            }}
                            className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-all ${
                              isSelected
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                : 'bg-white text-gray-600 border-gray-300 hover:border-indigo-400'
                            }`}
                          >
                            {isSelected ? '✓ ' : ''}{zone.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              onClick={handleSave}
              disabled={uploading}
              className="w-full py-3.5 mt-4 rounded-xl text-white font-bold transition-transform hover:-translate-y-0.5 shadow-md disabled:opacity-50"
              style={{ backgroundColor: '#347989' }}
            >
              {editingVideo ? 'Update Video' : 'Create Video'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
};

// ────────────────────── QUESTIONS TAB ──────────────────────
const QuestionsTab = ({ canCreate = true, canEdit = true, canDelete = true }) => {
  const [questions, setQuestions] = useState([]);
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingQ, setEditingQ] = useState(null);
  const [expandedQ, setExpandedQ] = useState(null);
  const emptyForm = () => ({
    question: '',
    explanation: '',
    difficulty: 'medium',
    videoId: '',
    options: [
      { text: '', isCorrect: true },
      { text: '', isCorrect: false },
      { text: '', isCorrect: false },
      { text: '', isCorrect: false }
    ]
  });
  const [form, setForm] = useState(emptyForm());
  const [fieldErrors, setFieldErrors] = useState({ question: '', options: ['', '', '', ''] });

  useEffect(() => {
    loadQuestions();
    listVideos().then(res => setVideos(res.data || [])).catch(() => {});
  }, []);

  const loadQuestions = async () => {
    try {
      setLoading(true);
      const res = await listQuestions();
      setQuestions(res.data || []);
    } catch { toast.error('Failed to load questions'); }
    finally { setLoading(false); }
  };

  const openCreate = (presetVideoId = '') => { setEditingQ(null); setForm({ ...emptyForm(), videoId: presetVideoId }); setFieldErrors({ question: '', options: ['', '', '', ''] }); setShowModal(true); };
  const openEdit = (q) => {
    setEditingQ(q);
    setForm({ question: q.question, explanation: q.explanation, difficulty: q.difficulty, videoId: q.videoId?._id || q.videoId || '', options: q.options.map(o => ({ text: o.text, isCorrect: o.isCorrect })) });
    setFieldErrors({ question: '', options: q.options.map(() => '') });
    setShowModal(true);
  };

  const setCorrect = (idx) => {
    setForm(f => ({ ...f, options: f.options.map((o, i) => ({ ...o, isCorrect: i === idx })) }));
  };

  const validateForm = () => {
    const errors = { question: '', options: form.options.map(() => '') };
    let isValid = true;

    const question = form.question.trim();
    if (!question) { errors.question = 'Question text is required'; isValid = false; }
    else if (question.length < 5) { errors.question = 'Question must be at least 5 characters'; isValid = false; }

    const seenTexts = new Set();
    form.options.forEach((opt, idx) => {
      const text = opt.text.trim();
      if (!text) { errors.options[idx] = 'Option text is required'; isValid = false; }
      else {
        const normalized = text.toLowerCase();
        if (seenTexts.has(normalized)) { errors.options[idx] = 'Duplicate option text'; isValid = false; }
        seenTexts.add(normalized);
      }
    });

    if (!form.options.some(o => o.isCorrect)) { toast.error('Mark one option as the correct answer'); isValid = false; }

    setFieldErrors(errors);
    return isValid;
  };

  const handleSave = async () => {
    if (!validateForm()) return toast.error('Please fix the highlighted fields');
    const payload = { ...form, question: form.question.trim(), explanation: form.explanation.trim(), options: form.options.map(o => ({ ...o, text: o.text.trim() })), videoId: form.videoId || null };
    try {
      if (editingQ) { await updateQuestion(editingQ._id, payload); toast.success('Question updated'); }
      else { await createQuestion(payload); toast.success('Question created'); }
      setShowModal(false);
      loadQuestions();
    } catch (e) { toast.error(e.response?.data?.message || 'Save failed'); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to permanently delete this question?')) return;
    try { await deleteQuestion(id); toast.success('Question deleted successfully'); loadQuestions(); }
    catch { toast.error('Failed to delete question'); }
  };

  const DIFF_COLORS = { easy: 'text-green-600 bg-green-50 border-green-200', medium: 'text-yellow-600 bg-yellow-50 border-yellow-200', hard: 'text-red-600 bg-red-50 border-red-200' };

  if (loading) return <div className="text-gray-500 text-center py-12">Loading...</div>;

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <p className="text-gray-500 text-sm font-medium">{questions.length} questions total</p>
        {canCreate && (
          <button onClick={openCreate} className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-white font-semibold text-sm transition-transform hover:scale-105 active:scale-95 shadow-md" style={{ backgroundColor: '#347989' }}>
            <FiPlus size={16} /> Add Question
          </button>
        )}
      </div>

      <div className="space-y-4">
        {questions.map((q, idx) => (
          <div key={q._id} className="bg-white border border-gray-100 shadow-sm rounded-2xl overflow-hidden transition-all hover:shadow-md">
            <div
              className="w-full p-5 text-left flex items-start gap-4 cursor-pointer"
              onClick={() => setExpandedQ(expandedQ === q._id ? null : q._id)}
            >
              <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0 text-gray-500 font-bold text-sm">
                {idx + 1}
              </div>
              <div className="flex-1 min-w-0 pt-1">
                <p className="text-gray-900 text-base font-bold text-left leading-snug">{q.question}</p>
                <div className="flex items-center gap-2 flex-wrap mt-2">
                  <span className={`inline-block text-xs font-bold px-2.5 py-0.5 rounded-full border capitalize ${DIFF_COLORS[q.difficulty]}`}>{q.difficulty}</span>
                  {q.videoId ? (
                    <span className="inline-block text-xs font-semibold px-2.5 py-0.5 rounded-full border bg-purple-50 text-purple-700 border-purple-200">
                      Checkpoint for: {q.videoId.title || 'video'}
                    </span>
                  ) : (
                    <span className="inline-block text-xs font-semibold px-2.5 py-0.5 rounded-full border bg-gray-50 text-gray-500 border-gray-200">
                      Final certification test
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                {canEdit && (
                  <button type="button" onClick={e => { e.stopPropagation(); openEdit(q); }} className="p-2 bg-blue-50 hover:bg-blue-100 border border-blue-100 text-blue-600 rounded-lg transition-colors cursor-pointer" title="Edit Question">
                    <FiEdit2 size={14} />
                  </button>
                )}
                {canDelete && (
                  <button type="button" onClick={e => { e.stopPropagation(); handleDelete(q._id); }} className="p-2 bg-red-50 hover:bg-red-100 border border-red-100 text-red-600 rounded-lg transition-colors cursor-pointer" title="Delete Question">
                    <FiTrash2 size={14} />
                  </button>
                )}
                <div className="ml-2 w-8 h-8 flex items-center justify-center rounded-full bg-gray-50 text-gray-400">
                  {expandedQ === q._id ? <FiChevronUp size={20} /> : <FiChevronDown size={20} />}
                </div>
              </div>
            </div>

            {expandedQ === q._id && (
              <div className="px-5 pb-5 border-t border-gray-100 bg-gray-50">
                <div className="space-y-2 mt-4">
                  {q.options.map((opt, oIdx) => (
                    <div key={oIdx} className={`flex items-center gap-3 p-3 rounded-xl text-sm font-medium border ${opt.isCorrect ? 'bg-green-100/50 border-green-200 text-green-800' : 'bg-white border-gray-200 text-gray-600'}`}>
                      <div className={`w-5 h-5 rounded-full border flex items-center justify-center flex-shrink-0 ${opt.isCorrect ? 'bg-green-500 border-green-500' : 'border-gray-300'}`}>
                        {opt.isCorrect && <FiCheck size={12} className="text-white" />}
                      </div>
                      {opt.text}
                    </div>
                  ))}
                </div>
                {q.explanation && (
                  <div className="mt-4 p-3 bg-blue-50 border border-blue-100 rounded-xl flex items-start gap-2">
                    <span className="text-blue-500 flex-shrink-0 mt-0.5">💡</span>
                    <p className="text-blue-800 text-sm">{q.explanation}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {questions.length === 0 && <div className="bg-gray-50 border border-dashed border-gray-300 rounded-2xl text-gray-500 text-center py-12">No questions yet. Add your first MCQ.</div>}
      </div>

      {showModal && (
        <Modal title={editingQ ? 'Edit Question' : 'Add MCQ Question'} onClose={() => setShowModal(false)}>
          <div className="space-y-5">
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-1.5">Question *</label>
              <textarea
                value={form.question}
                onChange={e => { setForm(f => ({ ...f, question: e.target.value })); setFieldErrors(fe => ({ ...fe, question: '' })); }}
                placeholder="What is...?"
                rows={3}
                className={`w-full bg-white border focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none resize-none transition-all ${fieldErrors.question ? 'border-red-400 focus:border-red-400' : 'border-gray-300 focus:border-[#347989]'}`}
              />
              {fieldErrors.question && <p className="text-red-500 text-xs mt-1 font-medium">{fieldErrors.question}</p>}
            </div>

            <div>
              <label className="block text-gray-700 text-sm font-bold mb-2">Options (click circle to mark correct) *</label>
              <div className="space-y-3">
                {form.options.map((opt, idx) => (
                  <div key={idx}>
                    <div className={`flex items-center gap-3 p-2 rounded-xl border transition-all ${fieldErrors.options[idx] ? 'border-red-400 bg-red-50' : opt.isCorrect ? 'border-green-400 bg-green-50 shadow-sm' : 'border-gray-200 bg-gray-50 hover:bg-white'}`}>
                      <button
                        onClick={() => setCorrect(idx)}
                        className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-all ${opt.isCorrect ? 'border-green-500 bg-green-500' : 'border-gray-300 hover:border-gray-400 bg-white'}`}
                      >
                        {opt.isCorrect && <FiCheck size={14} className="text-white" />}
                      </button>
                      <input
                        type="text"
                        value={opt.text}
                        onChange={e => {
                          const val = e.target.value;
                          setForm(f => ({ ...f, options: f.options.map((o, i) => i === idx ? { ...o, text: val } : o) }));
                          setFieldErrors(fe => ({ ...fe, options: fe.options.map((err, i) => i === idx ? '' : err) }));
                        }}
                        placeholder={`Option ${idx + 1}`}
                        className="flex-1 bg-transparent text-gray-900 font-medium text-sm outline-none placeholder-gray-400"
                      />
                    </div>
                    {fieldErrors.options[idx] && <p className="text-red-500 text-xs mt-1 ml-1 font-medium">{fieldErrors.options[idx]}</p>}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-gray-700 text-sm font-bold mb-1.5">Explanation (shown after test)</label>
              <textarea
                value={form.explanation}
                onChange={e => setForm(f => ({ ...f, explanation: e.target.value }))}
                placeholder="Why is this the correct answer..."
                rows={2}
                className="w-full bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none resize-none transition-all"
              />
            </div>

            <div>
              <label className="block text-gray-700 text-sm font-bold mb-1.5">Link to video (optional)</label>
              <p className="text-gray-400 text-xs mb-2">Leave blank to keep this in the final certification test pool. Link it to a video to make it a checkpoint quiz question shown right after that video.</p>
              <select
                value={form.videoId}
                onChange={e => setForm(f => ({ ...f, videoId: e.target.value }))}
                className="w-full bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none transition-all"
              >
                <option value="">— Final certification test (default) —</option>
                {videos.map(v => (
                  <option key={v._id} value={v._id}>Checkpoint for: {v.title}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-gray-700 text-sm font-bold mb-2">Difficulty</label>
              <div className="flex gap-3">
                {['easy', 'medium', 'hard'].map(d => (
                  <button
                    key={d}
                    onClick={() => setForm(f => ({ ...f, difficulty: d }))}
                    className={`flex-1 py-2.5 rounded-xl text-sm font-bold border capitalize transition-all ${form.difficulty === d ? 'border-[#347989] bg-[#347989] text-white shadow-md' : 'border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100'}`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <button onClick={handleSave} className="w-full py-3.5 mt-2 rounded-xl text-white font-bold transition-transform hover:-translate-y-0.5 shadow-md" style={{ backgroundColor: '#347989' }}>
              {editingQ ? 'Update Question' : 'Create Question'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
};

// ────────────────────── ATTEMPTS TAB ──────────────────────
const AttemptsTab = ({ canAssign = true, canSuspend = true }) => {
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [freezeModal, setFreezeModal] = useState(null);
  const [freezeReason, setFreezeReason] = useState('');
  const [zones, setZones] = useState([]);
  const [zoneRetrainId, setZoneRetrainId] = useState('');
  const [zoneRetrainReason, setZoneRetrainReason] = useState('');
  const [zoneRetraining, setZoneRetraining] = useState(false);

  useEffect(() => {
    loadAttempts();
    zoneService.getAll().then(res => setZones(res.zones || res.data || [])).catch(() => {});
  }, []);

  const loadAttempts = async () => {
    try {
      setLoading(true);
      const res = await listAttempts({ limit: 50 });
      setAttempts(res.data || []);
    } catch { toast.error('Failed to load attempts'); }
    finally { setLoading(false); }
  };

  const handleRetraining = async (vendorId) => {
    const reason = window.prompt('Reason for retraining (optional):');
    if (reason === null) return; // Cancelled
    try {
      await assignRetraining(vendorId, reason);
      toast.success('Retraining assigned');
      loadAttempts();
    } catch { toast.error('Failed'); }
  };

  const handleFreeze = async () => {
    if (!freezeReason.trim()) return toast.error('Reason is required');
    try {
      await freezeVendor(freezeModal._id, freezeReason);
      toast.success('Vendor frozen');
      setFreezeModal(null);
      setFreezeReason('');
      loadAttempts();
    } catch { toast.error('Failed'); }
  };

  const handleUnfreeze = async (vendorId) => {
    try {
      await unfreezeVendor(vendorId);
      toast.success('Vendor unfrozen');
      loadAttempts();
    } catch { toast.error('Failed'); }
  };

  const handleZoneRetraining = async () => {
    if (!zoneRetrainId) return toast.error('Select a zone first');
    const zoneName = zones.find(z => z._id === zoneRetrainId)?.name || 'this zone';
    if (!window.confirm(`Reset training for every vendor in ${zoneName}? They'll need to re-watch videos and re-take the test before receiving new bookings.`)) return;
    try {
      setZoneRetraining(true);
      const res = await assignRetrainingToZone(zoneRetrainId, zoneRetrainReason);
      toast.success(res.message || 'Retraining assigned to zone');
      setZoneRetrainReason('');
      loadAttempts();
    } catch { toast.error('Failed to assign zone retraining'); }
    finally { setZoneRetraining(false); }
  };

  if (loading) return <div className="text-gray-500 text-center py-12">Loading...</div>;

  return (
    <div>
      <div className="bg-white border border-gray-100 shadow-sm rounded-2xl p-5 mb-6">
        <h4 className="text-gray-900 font-bold text-base mb-1 flex items-center gap-2">
          <FiRefreshCw size={16} /> Zone Retraining
        </h4>
        <p className="text-gray-500 text-sm mb-4">
          Push retraining to every vendor in a zone at once — use this after adding a new required training video so everyone who already passed sees it.
        </p>
        <div className="flex flex-col sm:flex-row gap-3">
          <select
            value={zoneRetrainId}
            onChange={e => setZoneRetrainId(e.target.value)}
            className="flex-1 bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none transition-all"
          >
            <option value="">Select zone…</option>
            {zones.map(z => (
              <option key={z._id} value={z._id}>{z.name}</option>
            ))}
          </select>
          <input
            type="text"
            value={zoneRetrainReason}
            onChange={e => setZoneRetrainReason(e.target.value)}
            placeholder="Reason (optional)"
            className="flex-1 bg-white border border-gray-300 focus:border-[#347989] focus:ring-2 focus:ring-[#347989]/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none transition-all"
          />
          {canAssign && (
            <button
              onClick={handleZoneRetraining}
              disabled={zoneRetraining || !zoneRetrainId}
              className="px-5 py-2.5 rounded-xl text-white font-bold text-sm transition-transform hover:-translate-y-0.5 shadow-md disabled:opacity-50 disabled:hover:translate-y-0 whitespace-nowrap"
              style={{ backgroundColor: '#347989' }}
            >
              {zoneRetraining ? 'Assigning…' : 'Retrain Zone'}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-4">
        {attempts.map(attempt => {
          const vendor = attempt.vendorId;
          if (!vendor) return null;
          const level = attempt.levelAssigned;
          const lc = LEVEL_COLORS[level] || LEVEL_COLORS.L3;

          return (
            <div key={attempt._id} className="bg-white border border-gray-100 shadow-sm rounded-2xl p-5 hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 flex-wrap mb-1">
                    <h4 className="text-gray-900 font-bold text-lg">{vendor.name}</h4>
                    <span className={`text-xs px-3 py-0.5 rounded-full border font-bold uppercase tracking-wide ${lc.bg} ${lc.text} ${lc.border}`}>
                      {level}
                    </span>
                    {vendor.isFrozen && (
                      <span className="text-xs bg-red-100 text-red-700 border border-red-200 rounded-full px-3 py-0.5 font-bold uppercase tracking-wide flex items-center gap-1">
                        <FiAlertTriangle size={12} /> Frozen
                      </span>
                    )}
                  </div>
                  <p className="text-gray-500 text-sm font-medium">{vendor.email} · {vendor.phone}</p>

                  <div className="flex items-center gap-4 mt-4 p-3 bg-gray-50 rounded-xl text-sm text-gray-600 font-medium border border-gray-100">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-white border border-gray-200 flex items-center justify-center font-bold text-gray-900 shadow-sm">
                        {attempt.score}
                      </div>
                      <span className="text-xs text-gray-500 uppercase tracking-wide">Score</span>
                    </div>
                    <div className="w-px h-6 bg-gray-200"></div>
                    <div>Attempt #{attempt.attemptNumber}</div>
                    <div className="w-px h-6 bg-gray-200"></div>
                    <div>{new Date(attempt.completedAt).toLocaleDateString()}</div>
                  </div>

                  {/* Score bar */}
                  <div className="mt-4 w-full bg-gray-100 rounded-full h-2">
                    <div
                      className={`h-2 rounded-full ${attempt.score >= 80 ? 'bg-yellow-400' : attempt.score >= 50 ? 'bg-blue-500' : 'bg-red-500'}`}
                      style={{ width: `${attempt.score}%` }}
                    />
                  </div>
                </div>

                {/* Actions */}
                {(canAssign || canSuspend) && (
                  <div className="flex flex-row sm:flex-col gap-2">
                    {canAssign && <button
                      onClick={() => handleRetraining(vendor._id)}
                      className="flex items-center justify-center gap-1.5 px-4 py-2 bg-white border border-gray-200 text-gray-700 rounded-xl text-sm font-bold hover:bg-gray-50 hover:text-[#347989] hover:border-[#347989]/30 transition-colors shadow-sm"
                    >
                      <FiRefreshCw size={14} /> Retrain
                    </button>}
                    {!canSuspend ? null : vendor.isFrozen ? (
                      <button
                        onClick={() => handleUnfreeze(vendor._id)}
                        className="flex items-center justify-center gap-1.5 px-4 py-2 bg-green-50 border border-green-200 text-green-700 rounded-xl text-sm font-bold hover:bg-green-100 transition-colors shadow-sm"
                      >
                        <FiZap size={14} /> Unfreeze
                      </button>
                    ) : (
                      <button
                        onClick={() => setFreezeModal(vendor)}
                        className="flex items-center justify-center gap-1.5 px-4 py-2 bg-red-50 border border-red-200 text-red-700 rounded-xl text-sm font-bold hover:bg-red-100 transition-colors shadow-sm"
                      >
                        <FiAlertTriangle size={14} /> Freeze
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {attempts.length === 0 && <div className="bg-gray-50 border border-dashed border-gray-300 rounded-2xl text-gray-500 text-center py-12">No vendor attempts yet.</div>}
      </div>

      {/* Freeze Modal */}
      {freezeModal && (
        <Modal title={`Freeze ${freezeModal.name}`} onClose={() => setFreezeModal(null)}>
          <div className="space-y-4">
            <div className="p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-3">
              <FiAlertTriangle className="text-red-500 mt-0.5" size={18} />
              <p className="text-red-800 text-sm font-medium leading-relaxed">This will block all activity for this vendor immediately. They will not be able to log in or access the app.</p>
            </div>
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-1.5">Freeze Reason *</label>
              <textarea
                value={freezeReason}
                onChange={e => setFreezeReason(e.target.value)}
                placeholder="Explain why this account is being frozen..."
                rows={3}
                className="w-full bg-white border border-gray-300 focus:border-red-400 focus:ring-2 focus:ring-red-400/20 rounded-xl px-4 py-2.5 text-gray-900 text-sm outline-none resize-none transition-all"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setFreezeModal(null)} className="flex-1 py-3 rounded-xl bg-white border border-gray-300 text-gray-700 font-bold hover:bg-gray-50 shadow-sm transition-colors">Cancel</button>
              <button onClick={handleFreeze} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 shadow-md transition-transform hover:-translate-y-0.5">Freeze Account</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

// ────────────────────── MAIN PAGE ──────────────────────
const AdminTrainingPage = () => {
  const { can } = useAdminRole();
  const canCreate = can('training', 'create');
  const canEdit = can('training', 'edit');
  const canDelete = can('training', 'delete');
  const canAssign = can('training', 'assign');
  const canSuspend = can('training', 'suspend');
  const canConfigure = can('training', 'configure');
  const [activeTab, setActiveTab] = useState('stats');
  const [stats, setStats] = useState(null);
  const [timeLimit, setTimeLimit] = useState(30);
  const [minL1Score, setMinL1Score] = useState(80);
  const [minL2Score, setMinL2Score] = useState(50);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    getTrainingStats()
      .then(res => setStats(res.data))
      .catch(() => { });

    const fetchMcqSettings = async () => {
      try {
        const res = await getSettings();
        if (res.success && res.settings) {
          if (res.settings.mcqTimeLimitMinutes !== undefined) setTimeLimit(res.settings.mcqTimeLimitMinutes);
          if (res.settings.mcqMinScoreL1 !== undefined) setMinL1Score(res.settings.mcqMinScoreL1);
          if (res.settings.mcqMinScoreL2 !== undefined) setMinL2Score(res.settings.mcqMinScoreL2);
        }
      } catch (err) {
        console.error("Failed to load MCQ settings", err);
      }
    };
    fetchMcqSettings();
  }, []);

  const saveMcqSettings = async () => {
    setSavingSettings(true);
    try {
      await updateSettings({
        mcqTimeLimitMinutes: timeLimit,
        mcqMinScoreL1: minL1Score,
        mcqMinScoreL2: minL2Score
      });
      toast.success('MCQ Test Settings updated successfully!');
    } catch {
      toast.error('Failed to update settings');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="w-full max-w-[1800px] space-y-5">
      {/* Header + tabs */}
      <div className="bg-white border border-gray-100 shadow-sm rounded-2xl">
        <div className="px-6 pt-6 pb-4">
          <h1 className="text-xl font-extrabold text-gray-900">Training &amp; Certification</h1>
          <p className="text-gray-500 text-sm mt-1 font-medium">Manage training videos, MCQ questions, and vendor certifications</p>
        </div>
        <div className="px-4 border-t border-gray-100">
          <div className="flex gap-1 overflow-x-auto hide-scrollbar">
            {TABS.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-3.5 text-sm font-bold whitespace-nowrap border-b-[3px] transition-all ${activeTab === tab.id
                    ? 'text-[#347989] border-[#347989]'
                    : 'text-gray-500 border-transparent hover:text-gray-800 hover:border-gray-300'
                  }`}
              >
                <tab.icon size={16} />
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="space-y-6">
        {/* MCQ Test Settings Card */}
        {(activeTab === 'stats' || activeTab === 'questions') && (
        <div className="bg-white border border-gray-100 shadow-sm rounded-2xl p-6">
          <h3 className="text-gray-900 font-extrabold text-base mb-4 flex items-center gap-2">
            ⚙️ MCQ Test & Level Configuration
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-4">
            {/* Time Limit */}
            <div>
              <label className="block text-gray-700 text-xs font-bold uppercase tracking-wider mb-2">⏱️ Test Time Limit</label>
              <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 w-full">
                <input
                  type="number"
                  value={timeLimit === '' || timeLimit === 0 ? (timeLimit === '' ? '' : '0') : timeLimit}
                  onFocus={e => { if (e.target.value === '0') setTimeLimit(''); }}
                  onBlur={e => { if (e.target.value === '') setTimeLimit(0); }}
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '') setTimeLimit('');
                    else setTimeLimit(parseInt(val, 10) || 0);
                  }}
                  min="1"
                  className="bg-transparent text-gray-900 font-bold text-sm outline-none w-full text-center"
                />
                <span className="text-gray-400 text-xs font-bold whitespace-nowrap">Mins</span>
              </div>
            </div>

            {/* Level 1 Min Score */}
            <div>
              <label className="block text-gray-700 text-xs font-bold uppercase tracking-wider mb-2">🏆 L1 Premium Min Score</label>
              <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 w-full">
                <input
                  type="number"
                  value={minL1Score === '' || minL1Score === 0 ? (minL1Score === '' ? '' : '0') : minL1Score}
                  onFocus={e => { if (e.target.value === '0') setMinL1Score(''); }}
                  onBlur={e => { if (e.target.value === '') setMinL1Score(0); }}
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '') setMinL1Score('');
                    else setMinL1Score(parseInt(val, 10) || 0);
                  }}
                  min="0"
                  max="100"
                  className="bg-transparent text-gray-900 font-bold text-sm outline-none w-full text-center"
                />
                <span className="text-gray-400 text-xs font-bold whitespace-nowrap">%</span>
              </div>
            </div>

            {/* Level 2 Min Score */}
            <div>
              <label className="block text-gray-700 text-xs font-bold uppercase tracking-wider mb-2">🥈 L2 Standard Min Score (Pass)</label>
              <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 w-full">
                <input
                  type="number"
                  value={minL2Score === '' || minL2Score === 0 ? (minL2Score === '' ? '' : '0') : minL2Score}
                  onFocus={e => { if (e.target.value === '0') setMinL2Score(''); }}
                  onBlur={e => { if (e.target.value === '') setMinL2Score(0); }}
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '') setMinL2Score('');
                    else setMinL2Score(parseInt(val, 10) || 0);
                  }}
                  min="0"
                  max="100"
                  className="bg-transparent text-gray-900 font-bold text-sm outline-none w-full text-center"
                />
                <span className="text-gray-400 text-xs font-bold whitespace-nowrap">%</span>
              </div>
            </div>
          </div>

          <div className="flex justify-between items-center pt-2 border-t border-gray-100">
            <p className="text-gray-400 text-[10px] font-medium">
              * Vendors scoring below L2 Min Score will be assigned L3 (Basic) and must retake after 24 hrs.
            </p>
            {canConfigure && (
              <button
                onClick={saveMcqSettings}
                disabled={savingSettings}
                className="px-6 py-2.5 rounded-xl text-white font-bold text-sm transition-all hover:opacity-90 disabled:opacity-50 shadow-md"
                style={{ backgroundColor: '#347989' }}
              >
                {savingSettings ? 'Saving...' : 'Save Configuration'}
              </button>
            )}
          </div>
        </div>
        )}

        {activeTab === 'stats' && <StatsTab stats={stats} />}
        {activeTab === 'videos' && <VideosTab canCreate={canCreate} canEdit={canEdit} canDelete={canDelete} />}
        {activeTab === 'questions' && <QuestionsTab canCreate={canCreate} canEdit={canEdit} canDelete={canDelete} />}
        {activeTab === 'attempts' && <AttemptsTab canAssign={canAssign} canSuspend={canSuspend} />}
      </div>
    </div>
  );
};

export default AdminTrainingPage;
