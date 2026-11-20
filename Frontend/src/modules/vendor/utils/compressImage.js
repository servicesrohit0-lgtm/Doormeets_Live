/**
 * Shrinks a photo taken on a phone before it is uploaded: longest side 1600 px, JPEG ~80%. A 6-12 MB camera photo becomes
 * a few hundred KB, which uploads fast on mobile data and stays under the server's size limits (a plain nginx accepts
 * only 1 MB per request). If anything goes wrong the original file is returned unchanged.
 */
export const compressImage = (file, { maxSide = 1600, quality = 0.8 } = {}) => new Promise((resolve) => {
  try {
    if (!file || !file.type || !file.type.startsWith('image/') || file.type === 'image/gif') return resolve(file);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          if (!blob || blob.size >= file.size) return resolve(file); // already small
          resolve(new File([blob], `${(file.name || 'photo').replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' }));
        }, 'image/jpeg', quality);
      } catch { URL.revokeObjectURL(url); resolve(file); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  } catch { resolve(file); }
});

export default compressImage;
