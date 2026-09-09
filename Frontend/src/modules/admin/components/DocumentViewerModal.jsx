import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  FiX,
  FiDownload,
  FiExternalLink,
  FiZoomIn,
  FiZoomOut,
  FiRotateCcw,
  FiRotateCw,
  FiFileText,
  FiImage
} from 'react-icons/fi';

/**
 * Utility to detect if a given URL or data-URI is a PDF file.
 */
export const isPdfDocument = (url) => {
  if (!url || typeof url !== 'string') return false;
  const cleanUrl = url.split('?')[0].split('#')[0].toLowerCase();
  return (
    cleanUrl.endsWith('.pdf') ||
    url.startsWith('data:application/pdf') ||
    cleanUrl.includes('.pdf') ||
    cleanUrl.includes('/pdf/') ||
    cleanUrl.includes('format=pdf') ||
    cleanUrl.includes('/raw/upload/')
  );
};

const DocumentViewerModal = ({ isOpen, onClose, doc }) => {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [forcePdfMode, setForcePdfMode] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  // Reset zoom & rotation when doc changes
  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setForcePdfMode(false);
    setImgFailed(false);
  }, [doc?.url]);

  // Lock body scroll and handle Escape key
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(+(z + 0.25).toFixed(2), 3));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(+(z - 0.25).toFixed(2), 0.5));
      } else if (e.key === '0') {
        setZoom(1);
        setRotation(0);
      }
    };

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !doc || !doc.url) return null;

  const url = doc.url;
  const title = doc.title || 'Document Preview';
  const filename = doc.filename || 'document';
  const detectedPdf = isPdfDocument(url);
  const isPdf = forcePdfMode || imgFailed || detectedPdf;

  const handleDownload = async (e) => {
    if (e) e.preventDefault();
    try {
      let finalName = filename;
      if (!finalName.includes('.')) {
        finalName += isPdf ? '.pdf' : '.jpg';
      }
      const res = await fetch(url);
      if (!res.ok) throw new Error('Fetch failed');
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = finalName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      window.open(url, '_blank');
    }
  };

  const handleOpenNewTab = () => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleZoomIn = () => setZoom((z) => Math.min(+(z + 0.25).toFixed(2), 3));
  const handleZoomOut = () => setZoom((z) => Math.max(+(z - 0.25).toFixed(2), 0.5));
  const handleResetZoom = () => {
    setZoom(1);
    setRotation(0);
  };
  const handleRotate = () => setRotation((r) => (r + 90) % 360);

  return createPortal(
    <div
      className="fixed inset-0 z-[100000] flex flex-col bg-black/90 backdrop-blur-md select-none animate-fadeIn"
      role="dialog"
      aria-modal="true"
    >
      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 bg-gray-900/90 border-b border-gray-800 text-white z-20 shrink-0">
        <div className="flex items-center gap-3 min-w-0 pr-4">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${
              isPdf ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
            }`}
          >
            {isPdf ? <FiFileText className="w-5 h-5" /> : <FiImage className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-white truncate max-w-xs sm:max-w-md md:max-w-lg">
              {title}
            </h3>
            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-gray-400">
              <span
                className={`px-1.5 py-0.2 rounded font-extrabold uppercase text-[10px] tracking-wider ${
                  isPdf ? 'bg-red-900/60 text-red-300 border border-red-700/50' : 'bg-blue-900/60 text-blue-300 border border-blue-700/50'
                }`}
              >
                {isPdf ? 'PDF' : 'IMAGE'}
              </span>
              <span className="hidden sm:inline text-gray-500">•</span>
              <span className="hidden sm:inline text-gray-400 truncate max-w-[200px]">{filename}</span>
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* View Switcher if user wants to toggle between Image and PDF view */}
          <button
            type="button"
            onClick={() => setForcePdfMode(!isPdf)}
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 transition"
            title="Toggle between PDF viewer and Image viewer"
          >
            {isPdf ? <FiImage className="w-3.5 h-3.5" /> : <FiFileText className="w-3.5 h-3.5" />}
            <span>{isPdf ? 'View as Image' : 'View as PDF'}</span>
          </button>

          {/* Open in New Tab */}
          <button
            type="button"
            onClick={handleOpenNewTab}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 transition cursor-pointer"
            title="Open in new browser tab"
          >
            <FiExternalLink className="w-4 h-4" />
            <span className="hidden sm:inline">Open in Tab</span>
          </button>

          {/* Download */}
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-red-600 hover:bg-red-700 text-white shadow transition cursor-pointer"
            title="Download document"
          >
            <FiDownload className="w-4 h-4" />
            <span className="hidden sm:inline">Download</span>
          </button>

          {/* Close */}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 transition cursor-pointer ml-1"
            title="Close (Esc)"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 relative overflow-hidden flex items-center justify-center p-2 sm:p-4 md:p-6 bg-gray-950">
        {isPdf ? (
          /* PDF Viewer */
          <div className="w-full h-full max-w-6xl max-h-full bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col border border-gray-800">
            <div className="bg-gray-100 px-4 py-2 text-xs text-gray-600 flex items-center justify-between border-b border-gray-200">
              <span className="font-semibold flex items-center gap-1.5">
                <FiFileText className="text-red-600" /> Embedded PDF Viewer
              </span>
              <button
                type="button"
                onClick={handleOpenNewTab}
                className="text-blue-600 hover:underline flex items-center gap-1 font-semibold"
              >
                Having trouble viewing? Open directly in new tab <FiExternalLink className="w-3 h-3" />
              </button>
            </div>
            <iframe
              src={url}
              title={title}
              className="w-full flex-1 border-0 bg-gray-50"
            />
          </div>
        ) : (
          /* Image Viewer */
          <div
            className="w-full h-full flex items-center justify-center overflow-auto p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) onClose?.();
            }}
          >
            <img
              src={url}
              alt={title}
              onError={() => {
                setImgFailed(true);
              }}
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transition: 'transform 0.2s cubic-bezier(0.2, 0, 0.2, 1)'
              }}
              className="max-w-full max-h-[82vh] object-contain rounded-lg shadow-2xl transition-all"
            />

            {/* Bottom floating toolbar for Image controls */}
            <div
              className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 bg-gray-900/90 backdrop-blur-md text-white px-4 py-2 rounded-full flex items-center gap-3 shadow-2xl border border-gray-700 text-xs font-semibold"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= 0.5}
                title="Zoom Out (-)"
                className="p-1.5 hover:bg-gray-800 disabled:opacity-40 rounded-full transition"
              >
                <FiZoomOut className="w-4 h-4" />
              </button>

              <span className="min-w-[45px] text-center font-mono text-gray-200 font-bold">
                {Math.round(zoom * 100)}%
              </span>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= 3}
                title="Zoom In (+)"
                className="p-1.5 hover:bg-gray-800 disabled:opacity-40 rounded-full transition"
              >
                <FiZoomIn className="w-4 h-4" />
              </button>

              <div className="w-[1px] h-4 bg-gray-700 my-auto" />

              <button
                type="button"
                onClick={handleRotate}
                title="Rotate 90°"
                className="p-1.5 hover:bg-gray-800 rounded-full transition flex items-center gap-1"
              >
                <FiRotateCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleResetZoom}
                title="Reset Zoom & Rotation (0)"
                className="p-1.5 hover:bg-gray-800 rounded-full transition flex items-center gap-1 text-gray-400 hover:text-white"
              >
                <FiRotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline text-[10px]">Reset</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default DocumentViewerModal;
