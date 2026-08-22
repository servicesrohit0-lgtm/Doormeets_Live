import React, { useRef, useState } from 'react';
import { FiUploadCloud, FiX } from 'react-icons/fi';
import toast from 'react-hot-toast';
import api from '../../../services/api';

/**
 * Admin image field: drag-and-drop or click to upload to Cloudinary, with pasting a URL as a
 * fallback for images already hosted elsewhere. Either way the value handed back is a plain URL,
 * so callers just persist a string.
 *
 * Extracted from the Notifications page so every admin image field behaves the same and there is
 * one place to fix upload handling.
 *
 * @param {string}   value      current image URL ('' when unset)
 * @param {Function} onChange   receives the new URL, or '' when cleared
 * @param {string}   accent     tailwind colour name used for the drag/spinner accents
 * @param {string}   objectFit  'cover' fills the preview box, 'contain' shows the whole image —
 *                              use 'contain' for logos, which must not be cropped
 * @param {number}   maxSizeMb  rejected above this, before the request is made
 */
const ImageUploader = ({
  value,
  onChange,
  accent = 'purple',
  objectFit = 'cover',
  previewHeight = 'h-44',
  hint = 'Drag & drop or click to upload • JPG, PNG, WebP • max 5MB',
  maxSizeMb = 5
}) => {
  const fileRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [urlMode, setUrlMode] = useState(false);

  // Tailwind cannot build class names from interpolated values, so the accent variants are
  // written out rather than assembled at runtime.
  const accents = {
    purple: { border: 'border-purple-400', bg: 'bg-purple-50', hoverBorder: 'hover:border-purple-300', hoverBg: 'hover:bg-purple-50/50', icon: 'text-purple-500', iconBg: 'bg-purple-100', text: 'text-purple-600', spinner: 'border-purple-500', ring: 'focus:ring-purple-400' },
    indigo: { border: 'border-indigo-400', bg: 'bg-indigo-50', hoverBorder: 'hover:border-indigo-300', hoverBg: 'hover:bg-indigo-50/50', icon: 'text-indigo-500', iconBg: 'bg-indigo-100', text: 'text-indigo-600', spinner: 'border-indigo-500', ring: 'focus:ring-indigo-400' }
  };
  const a = accents[accent] || accents.purple;

  const handleFile = async (file) => {
    if (!file || !file.type.startsWith('image/')) {
      toast.error('Please select an image file (JPG, PNG, WebP)');
      return;
    }
    if (file.size > maxSizeMb * 1024 * 1024) {
      toast.error(`Image size must be less than ${maxSizeMb}MB`);
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.post('/admin/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data.success && res.data.imageUrl) {
        onChange(res.data.imageUrl);
        toast.success('Image uploaded successfully!');
      } else {
        toast.error('Upload failed');
      }
    } catch (e) {
      console.error('Image upload error:', e);
      toast.error('Upload failed. Please paste an image URL instead.');
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  if (value && !urlMode) {
    return (
      <div className="relative rounded-xl overflow-hidden border border-gray-100 bg-gray-50 p-2">
        <div className={`relative ${previewHeight} rounded-lg overflow-hidden`}>
          <img
            src={value}
            alt="preview"
            className={`w-full h-full ${objectFit === 'contain' ? 'object-contain' : 'object-cover'}`}
            onError={(e) => { e.target.style.display = 'none'; }}
          />
          <button
            type="button"
            onClick={() => { onChange(''); setUrlMode(false); }}
            className="absolute top-2 right-2 w-8 h-8 rounded-full bg-red-600 text-white flex items-center justify-center shadow-lg hover:bg-red-700 transition-colors z-10"
            title="Remove image"
          >
            <FiX className="text-lg" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => !uploading && fileRef.current?.click()}
        className={`relative border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all ${
          dragging ? `${a.border} ${a.bg}` : `border-gray-200 ${a.hoverBorder} ${a.hoverBg} bg-gray-50`
        }`}
      >
        {uploading ? (
          <>
            <div className={`w-8 h-8 border-3 ${a.spinner} border-t-transparent rounded-full animate-spin`} />
            <p className={`text-sm ${a.text} font-semibold`}>Uploading...</p>
          </>
        ) : (
          <>
            <div className={`w-12 h-12 rounded-full flex items-center justify-center ${dragging ? a.iconBg : 'bg-gray-100'}`}>
              <FiUploadCloud className={`text-2xl ${dragging ? a.icon : 'text-gray-400'}`} />
            </div>
            <div className="text-center">
              <p className="text-sm font-semibold text-gray-700">{dragging ? 'Drop image here!' : 'Upload Image'}</p>
              <p className="text-xs text-gray-400 mt-0.5">{hint}</p>
            </div>
          </>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleFile(e.target.files[0])}
        />
      </div>

      <div className="flex items-center gap-2">
        <div className="flex-1 h-px bg-gray-100" />
        <span className="text-[10px] text-gray-400 font-medium">or paste image URL</span>
        <div className="flex-1 h-px bg-gray-100" />
      </div>
      <input
        type="url"
        value={urlMode || !value ? value : ''}
        onChange={(e) => { onChange(e.target.value); setUrlMode(true); }}
        onBlur={() => setUrlMode(false)}
        placeholder="https://example.com/image.jpg"
        className={`w-full px-3 py-2 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 ${a.ring} focus:border-transparent text-gray-600`}
      />
    </div>
  );
};

export default ImageUploader;
