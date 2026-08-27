import React from 'react';
import { FiAlertCircle, FiX } from 'react-icons/fi';
import { themeColors } from '../../theme';

const ConfirmDialog = ({
  isOpen,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  type = 'warning', // warning, danger, info
}) => {
  if (!isOpen) return null;

  const typeConfig = {
    warning: {
      iconColor: '#F59E0B',
      iconBg: 'rgba(245, 158, 11, 0.1)',
    },
    danger: {
      iconColor: '#EF4444',
      iconBg: 'rgba(239, 68, 68, 0.1)',
    },
    info: {
      iconColor: themeColors.button || '#00a6a6',
      iconBg: `${themeColors.button || '#00a6a6'}15`,
    },
  };

  const config = typeConfig[type] || typeConfig.warning;

  const hexToRgba = (hex, alpha) => {
    if (!hex || typeof hex !== 'string') return `rgba(0,0,0,${alpha})`;
    try {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    } catch (e) {
      return `rgba(0,0,0,${alpha})`;
    }
  };

  const handleConfirm = () => {
    if (onConfirm) onConfirm();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="rounded-2xl shadow-2xl max-w-md w-full p-6 relative animate-in fade-in zoom-in duration-200 border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1 rounded-lg transition-colors border"
          style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
        >
          <FiX className="w-5 h-5" />
        </button>

        {/* Icon */}
        <div
          className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4"
          style={{
            background: config.iconBg,
          }}
        >
          <FiAlertCircle className="w-8 h-8" style={{ color: config.iconColor }} />
        </div>

        {/* Content */}
        <h3 className="text-xl font-bold text-center mb-2" style={{ color: 'var(--text-primary)' }}>{title}</h3>
        <p className="text-sm text-center mb-6" style={{ color: 'var(--text-secondary)' }}>{message}</p>

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-3.5 rounded-xl font-bold border transition-all active:scale-95"
            style={{ backgroundColor: 'var(--background)', color: 'var(--text-primary)', borderColor: 'var(--border)' }}
          >
            {cancelLabel}
          </button>
          <button
            onClick={handleConfirm}
            className="flex-1 py-3.5 rounded-xl font-bold text-white transition-all active:scale-95 hover:brightness-105"
            style={{
              background: type === 'danger' ? '#EF4444' : (themeColors.button || '#00a6a6'),
              boxShadow: `0 8px 16px ${hexToRgba(type === 'danger' ? '#EF4444' : (themeColors.button || '#00a6a6'), 0.3)}`,
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmDialog;
