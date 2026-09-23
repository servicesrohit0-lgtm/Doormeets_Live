import React, { useState, useEffect, useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiArrowLeft, FiSend, FiUpload, FiCheck, FiCreditCard, FiSmartphone, FiX, FiAlertCircle, FiCamera } from 'react-icons/fi';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import vendorWalletService from '../../../../services/vendorWalletService';
import { uploadToCloudinary } from '../../../../utils/cloudinaryUpload';
import { toast } from 'react-hot-toast';
import flutterBridge from '../../../../utils/flutterBridge';

const SettlementRequest = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [refError, setRefError] = useState('');
  const [refTouched, setRefTouched] = useState(false);
  const [wallet, setWallet] = useState({ amountDue: 0, creditRate: 10 });
  const [formData, setFormData] = useState({
    amount: '',
    paymentMethod: 'upi',
    paymentReference: '',
    paymentProof: '',
    notes: ''
  });
  const [proofPreview, setProofPreview] = useState(null);

  const creditRate = wallet.creditRate || 10;
  const toCredits = (rupees, rate = creditRate) => {
    const c = (Number(rupees) || 0) / rate;
    return Number.isInteger(c) ? c : parseFloat(c.toFixed(2));
  };

  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById('root');
    const bgStyle = themeColors.backgroundGradient;

    if (html) html.style.background = bgStyle;
    if (body) body.style.background = bgStyle;
    if (root) root.style.background = bgStyle;

    return () => {
      if (html) html.style.background = '';
      if (body) body.style.background = '';
      if (root) root.style.background = '';
    };
  }, []);

  useEffect(() => {
    loadWallet();
  }, []);

  const loadWallet = async () => {
    try {
      setLoading(true);
      const res = await vendorWalletService.getWallet();
      if (res.success) {
        const rate = res.data.creditRate || 10;
        const dueRupees = res.data.amountDue !== undefined ? res.data.amountDue : (res.data.dues || 0);
        setWallet({
          amountDue: dueRupees,
          creditRate: rate
        });
        const dueCredits = toCredits(dueRupees, rate);
        setFormData(prev => ({ ...prev, amount: dueCredits > 0 ? dueCredits.toString() : '' }));
      }
    } catch (error) {
      toast.error('Failed to load wallet');
    } finally {
      setLoading(false);
    }
  };

  const validatePaymentReference = (ref, method = formData.paymentMethod) => {
    if (!ref || !ref.trim()) {
      return 'Payment reference / UTR is required';
    }
    const clean = ref.trim();
    if (clean.length < 8) {
      return 'Reference must be at least 8 characters long';
    }
    if (clean.length > 30) {
      return 'Reference cannot exceed 30 characters';
    }
    // Reject repeated characters like 111111111111 or 000000000000
    if (/^(.)\1+$/.test(clean)) {
      return 'Please enter a genuine reference number (repeated characters not allowed)';
    }
    // Only letters, digits, hyphens, and slashes
    if (!/^[a-zA-Z0-9\-_/]+$/.test(clean)) {
      return 'Reference can only contain letters, numbers, hyphens, and slashes';
    }
    // Method-specific validations
    if (method === 'upi') {
      if (/^\d+$/.test(clean) && clean.length !== 12) {
        return 'Numeric UPI UTR must be exactly 12 digits (e.g. 426812345678)';
      }
    }
    return '';
  };

  const handleReferenceChange = (e) => {
    const val = e.target.value.replace(/\s+/g, '').toUpperCase();
    setFormData(prev => ({ ...prev, paymentReference: val }));
    if (refTouched) {
      setRefError(validatePaymentReference(val, formData.paymentMethod));
    }
  };

  const handleReferenceBlur = () => {
    setRefTouched(true);
    setRefError(validatePaymentReference(formData.paymentReference, formData.paymentMethod));
  };

  const handleMethodChange = (newMethod) => {
    setFormData(prev => ({ ...prev, paymentMethod: newMethod }));
    if (formData.paymentReference) {
      const err = validatePaymentReference(formData.paymentReference, newMethod);
      setRefError(err);
    }
  };

  const compressImage = (file) => {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.src = url;
      img.onload = () => {
        URL.revokeObjectURL(url);
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const MAX_WIDTH = 1200;
        const MAX_HEIGHT = 1200;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob((blob) => {
          if (blob) {
            resolve(new File([blob], file.name.replace(/\.[^/.]+$/, ".jpg"), {
              type: 'image/jpeg',
              lastModified: Date.now()
            }));
          } else {
            resolve(file);
          }
        }, 'image/jpeg', 0.85);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
    });
  };

  const handleNativeCamera = async () => {
    try {
      const file = await flutterBridge.openCamera();
      if (file) {
        setProofPreview(URL.createObjectURL(file));
        setUploadingProof(true);
        setUploadProgress(0);
        const loadingToast = toast.loading('Uploading captured photo...');
        const secureUrl = await uploadToCloudinary(file, 'settlements', (pct) => {
          setUploadProgress(pct);
        });
        setFormData(prev => ({ ...prev, paymentProof: secureUrl }));
        toast.dismiss(loadingToast);
        toast.success('Proof captured & uploaded!');
        flutterBridge.hapticFeedback('success');
      }
    } catch (error) {
      console.error('Native capture failed:', error);
      toast.error(error.message || 'Failed to capture proof');
      setProofPreview(null);
      setFormData(prev => ({ ...prev, paymentProof: '' }));
    } finally {
      setUploadingProof(false);
      setUploadProgress(0);
    }
  };

  const handleProofUpload = async (e) => {
    const originalFile = e.target.files?.[0];
    if (!originalFile) return;

    // Reset file input value so selecting the same file triggers onChange
    e.target.value = '';

    if (originalFile.size > 20 * 1024 * 1024) {
      toast.error('File too large (max 20MB)');
      return;
    }

    const previewUrl = URL.createObjectURL(originalFile);
    setProofPreview(previewUrl);
    setUploadingProof(true);
    setUploadProgress(0);

    const loadingToast = toast.loading('Optimizing & Uploading proof...');
    try {
      // Compress client-side
      const file = await compressImage(originalFile);

      // Upload directly via Cloudinary utility
      const secureUrl = await uploadToCloudinary(file, 'settlements', (pct) => {
        setUploadProgress(pct);
      });

      setFormData(prev => ({ ...prev, paymentProof: secureUrl }));
      toast.dismiss(loadingToast);
      toast.success('Screenshot uploaded successfully!');
    } catch (error) {
      console.error('Upload failed:', error);
      toast.dismiss(loadingToast);
      toast.error(error.response?.data?.message || error.message || 'Failed to upload screenshot. Please try again.');
      setProofPreview(null);
      setFormData(prev => ({ ...prev, paymentProof: '' }));
    } finally {
      setUploadingProof(false);
      setUploadProgress(0);
    }
  };

  const handleSubmit = async () => {
    const enteredCredits = parseFloat(formData.amount);
    const maxCredits = toCredits(wallet.amountDue);

    if (!enteredCredits || enteredCredits <= 0) {
      toast.error('Please enter a valid credit amount');
      return;
    }

    if (enteredCredits > maxCredits) {
      toast.error(`Amount cannot exceed ${maxCredits} Credits`);
      return;
    }

    setRefTouched(true);
    const refValidation = validatePaymentReference(formData.paymentReference, formData.paymentMethod);
    if (refValidation) {
      setRefError(refValidation);
      toast.error(refValidation);
      return;
    }

    if (uploadingProof) {
      toast.error('Please wait for payment screenshot to finish uploading');
      return;
    }

    if (!formData.paymentProof) {
      toast.error('Payment screenshot is required');
      return;
    }

    try {
      setSubmitting(true);
      // If entered credits equals or exceeds maxCredits (due to rounding e.g. 55.17 vs 55.168),
      // send exact dues in rupees so backend comparison doesn't fail
      let amountInRupees = enteredCredits * creditRate;
      if (enteredCredits >= maxCredits || Math.abs(amountInRupees - wallet.amountDue) < 1) {
        amountInRupees = Number(wallet.amountDue);
      } else {
        amountInRupees = Math.min(amountInRupees, Number(wallet.amountDue));
      }

      const res = await vendorWalletService.requestSettlement({
        amount: amountInRupees,
        credits: enteredCredits,
        paymentMethod: formData.paymentMethod,
        paymentReference: formData.paymentReference.trim(),
        paymentProof: formData.paymentProof,
        notes: formData.notes
      });

      if (res.success) {
        toast.success('Settlement request submitted!');
        navigate('/vendor/wallet');
      } else {
        toast.error(res.message || 'Failed to submit request');
      }
    } catch (error) {
      console.error('Settlement submit error:', error.response?.data || error);
      const errMsg = error.response?.data?.message || error.message || 'Failed to submit request';
      toast.error(errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: themeColors.backgroundGradient }}>
        <div className="w-10 h-10 border-4 border-t-transparent rounded-full animate-spin" style={{ borderColor: `${themeColors.button} transparent ${themeColors.button} ${themeColors.button}` }}></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24" style={{ background: themeColors.backgroundGradient }}>
      <Header
        title="Settle COD Dues"
        showBack={true}
        onBack={() => navigate('/vendor/wallet')}
      />

      <main className="px-4 py-6">
        {/* Amount Due Banner */}
        <div
          className="rounded-2xl p-5 mb-6"
          style={{
            background: 'linear-gradient(135deg, #B33A35 0%, #8B2521 100%)',
            boxShadow: '0 8px 24px rgba(179, 58, 53, 0.3)'
          }}
        >
          <div className="flex items-center justify-between mb-1">
            <p className="text-white/80 text-xs font-bold uppercase tracking-wider">Total COD Dues</p>
            <span className="text-[11px] font-bold bg-white/20 px-2.5 py-0.5 rounded-full text-white">
              1 Credit = ₹{creditRate}
            </span>
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <p className="text-3xl font-extrabold text-white">
              {toCredits(wallet.amountDue).toLocaleString()}
            </p>
            <span className="text-sm font-bold text-white/90">Credits</span>
          </div>
          <p className="text-xs text-white/70 mt-1.5 font-medium">
            Equivalent Cash: ₹{(Number(wallet.amountDue) || 0).toLocaleString()}
          </p>
        </div>

        {/* Settlement Form */}
        <div className="bg-white rounded-2xl p-5 shadow-lg space-y-5">
          {/* Amount */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              Settlement Amount (Credits) *
            </label>
            <div className="relative">
              <input
                type="number"
                step="any"
                value={formData.amount}
                onChange={(e) => setFormData(prev => ({ ...prev, amount: e.target.value }))}
                className="w-full pl-4 pr-24 py-3 bg-gray-50 rounded-xl border-2 border-gray-100 focus:border-blue-400 focus:outline-none font-bold text-gray-900 text-lg"
                placeholder="Enter credits to settle"
                max={toCredits(wallet.amountDue)}
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold bg-gray-200 text-gray-700 px-2.5 py-1 rounded-md">
                Credits
              </span>
            </div>
            <div className="flex items-center justify-between mt-2 text-xs">
              <span className="text-gray-500 font-medium">
                Max: <strong className="text-gray-800">{toCredits(wallet.amountDue)} Credits</strong>
              </span>
              {parseFloat(formData.amount) > 0 && (
                <span className="text-blue-600 font-bold bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                  Payable: ₹{(parseFloat(formData.amount) * creditRate).toLocaleString()}
                </span>
              )}
            </div>
          </div>

          {/* Payment Method */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              Payment Method *
            </label>
            <div className="grid grid-cols-2 gap-3">
              {[
                { id: 'upi', label: 'UPI', icon: FiSmartphone },
                { id: 'bank_transfer', label: 'Bank Transfer', icon: FiCreditCard },
              ].map(method => (
                <button
                  key={method.id}
                  type="button"
                  onClick={() => handleMethodChange(method.id)}
                  className={`p-4 rounded-xl border-2 flex flex-col items-center gap-2 transition-all ${formData.paymentMethod === method.id
                    ? 'border-blue-500 bg-blue-50'
                    : 'border-gray-200 bg-gray-50'
                    }`}
                >
                  <method.icon className={`w-6 h-6 ${formData.paymentMethod === method.id ? 'text-blue-600' : 'text-gray-500'}`} />
                  <span className={`text-sm font-semibold ${formData.paymentMethod === method.id ? 'text-blue-700' : 'text-gray-600'}`}>
                    {method.label}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Payment Reference */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-sm font-semibold text-gray-700">
                {formData.paymentMethod === 'upi' ? 'UPI Reference / UTR Number *' : 'Bank Transaction / UTR Ref *'}
              </label>
              <span className={`text-[11px] font-mono font-semibold ${formData.paymentReference.length > 30 ? 'text-red-500' : 'text-gray-400'}`}>
                {formData.paymentReference.length}/30
              </span>
            </div>
            <div className="relative">
              <input
                type="text"
                maxLength={30}
                value={formData.paymentReference}
                onChange={handleReferenceChange}
                onBlur={handleReferenceBlur}
                className={`w-full px-4 py-3 bg-gray-50 rounded-xl border-2 transition-all font-mono tracking-wide uppercase text-sm ${
                  refError && refTouched
                    ? 'border-red-400 focus:border-red-500 bg-red-50/20'
                    : !refError && refTouched && formData.paymentReference
                    ? 'border-green-400 focus:border-green-500'
                    : 'border-gray-100 focus:border-blue-400'
                } focus:outline-none`}
                placeholder={
                  formData.paymentMethod === 'upi'
                    ? 'e.g. 12-digit UPI UTR (426812345678) or App Ref'
                    : 'e.g. IMPS / NEFT / UTR reference'
                }
              />
              {!refError && refTouched && formData.paymentReference && (
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-green-100 text-green-600 flex items-center justify-center">
                  <FiCheck className="w-3.5 h-3.5" />
                </span>
              )}
            </div>

            {refError && refTouched ? (
              <p className="text-xs text-red-600 font-semibold mt-1.5 flex items-center gap-1.5">
                <FiAlertCircle className="w-3.5 h-3.5 shrink-0" />
                {refError}
              </p>
            ) : (
              <p className="text-[11px] text-gray-400 mt-1.5">
                {formData.paymentMethod === 'upi'
                  ? 'Enter the 12-digit UTR from your PhonePe, Google Pay, or Paytm receipt'
                  : 'Enter the bank transaction reference / UTR number from your transfer receipt'}
              </p>
            )}
          </div>

          {/* Payment Proof */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-semibold text-gray-700">
                Payment Screenshot *
              </label>
              {formData.paymentProof && !uploadingProof && (
                <span className="text-[11px] font-bold text-green-600 bg-green-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-green-200">
                  <FiCheck className="w-3 h-3" /> Proof Attached
                </span>
              )}
            </div>

            {proofPreview ? (
              <div className="relative">
                <img
                  src={proofPreview}
                  alt="Payment Proof"
                  className="w-full h-56 object-contain bg-gray-50 rounded-xl border-2 border-gray-200"
                />

                {uploadingProof && (
                  <div className="absolute inset-0 bg-black/60 backdrop-blur-sm rounded-xl flex flex-col items-center justify-center text-white p-4">
                    <div className="w-8 h-8 border-3 border-white border-t-transparent rounded-full animate-spin mb-2"></div>
                    <p className="text-xs font-semibold">
                      Uploading Proof {uploadProgress > 0 ? `${uploadProgress}%` : '...'}
                    </p>
                    <div className="w-36 bg-white/30 rounded-full h-1.5 mt-2 overflow-hidden">
                      <div
                        className="bg-white h-full transition-all duration-300"
                        style={{ width: `${uploadProgress || 15}%` }}
                      ></div>
                    </div>
                  </div>
                )}

                {!uploadingProof && (
                  <button
                    type="button"
                    onClick={() => {
                      setProofPreview(null);
                      setFormData(prev => ({ ...prev, paymentProof: '' }));
                    }}
                    className="absolute top-2 right-2 w-8 h-8 bg-black/50 text-white rounded-full flex items-center justify-center backdrop-blur-sm hover:bg-black/70 transition-colors"
                  >
                    <FiX className="w-5 h-5" />
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {flutterBridge.isFlutter && (
                  <button
                    type="button"
                    onClick={handleNativeCamera}
                    disabled={uploadingProof}
                    className="w-full py-4 bg-gray-900 text-white rounded-xl flex items-center justify-center gap-2 active:scale-[0.98] transition-all font-bold shadow-lg shadow-gray-200 disabled:opacity-50"
                  >
                    <FiCamera className="w-5 h-5" />
                    Take a Photo
                  </button>
                )}
                
                <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer hover:bg-gray-50 transition-colors bg-white">
                  <FiUpload className="w-8 h-8 text-gray-400 mb-2" />
                  <span className="text-sm text-gray-700 font-semibold">
                    {flutterBridge.isFlutter ? 'Pick from Gallery' : 'Upload Screenshot / Proof'}
                  </span>
                  <span className="text-[10px] text-gray-400 mt-1 uppercase tracking-tight font-bold">Max 20MB Original</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingProof}
                    onChange={handleProofUpload}
                  />
                </label>
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              Notes (Optional)
            </label>
            <textarea
              value={formData.notes}
              onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))}
              className="w-full px-4 py-3 bg-gray-50 rounded-xl border-2 border-gray-100 focus:border-blue-400 focus:outline-none resize-none"
              rows={3}
              placeholder="Any additional notes..."
            />
          </div>
        </div>

        {/* Submit Button */}
        <button
          onClick={handleSubmit}
          disabled={submitting || uploadingProof || !formData.amount || !formData.paymentReference || !formData.paymentProof || (refTouched && !!refError)}
          className="w-full mt-6 py-4 rounded-xl font-bold text-white flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50"
          style={{
            background: themeColors.button,
            boxShadow: `0 4px 12px ${themeColors.button}40`,
          }}
        >
          {submitting ? (
            <>
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              Submitting...
            </>
          ) : uploadingProof ? (
            <>
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              Uploading Screenshot...
            </>
          ) : (
            <>
              <FiSend className="w-5 h-5" />
              Submit Settlement Request
            </>
          )}
        </button>

        {/* Info */}
        <p className="text-center text-xs text-gray-500 mt-4">
          Admin will verify your payment and update your balance within 24 hours.
        </p>
      </main>

      <BottomNav />
    </div>
  );
};

export default SettlementRequest;
