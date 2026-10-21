// Phone camera photos routed through work-done/arrival-photo uploads are often 3-8MB each at full
// resolution, and get sent as base64 (inflating size ~33% further) inline in the JSON request body
// — with up to 5 photos that's tens of MB over the vendor's mobile connection, which is what makes
// those uploads feel stuck. Downscaling to a reasonable max dimension and re-encoding as JPEG at a
// still-clearly-readable quality cuts that payload by roughly 10-20x with no visible loss for the
// purpose (proof-of-work photos), before it ever leaves the device.
// Any file -> data URL; images are downscaled first (documents like PDF are read as they are).
export const fileToDataUrl = (file, options = { maxDimension: 1600, quality: 0.8 }) => {
  if (file && file.type && file.type.startsWith('image/') && file.type !== 'image/gif' && file.type !== 'image/svg+xml') {
    return compressImageToDataUrl(file, options);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
};

export const compressImageToDataUrl = (file, { maxDimension = 1280, quality = 0.72 } = {}) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(reader.result); // Fall back to the raw data URL rather than fail the upload
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            if (width >= height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch (e) {
          resolve(reader.result); // Same fallback — an oversized upload beats a failed one
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
};
