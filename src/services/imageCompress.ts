export interface CompressedReceiptImage {
  dataUrl: string;
  previewUrl: string;
  width: number;
  height: number;
  revokePreview: () => void;
}

export interface CompressReceiptOptions {
  /** Max pixel length of the longest side (defaults to 1024px) */
  maxDimension?: number;
  /** JPEG quality from 0 to 1 (defaults to 0.8) */
  quality?: number;
}

const DEFAULT_MAX_DIMENSION = 1024;
const DEFAULT_JPEG_QUALITY = 0.8;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('无法读取该图片，请重新选择有效的账单截图'));
    img.src = src;
  });
}

/**
 * Compress a user-selected receipt image purely in-browser using native Canvas.
 * Proportionally scales the longest side to <= 1024px and encodes as JPEG (0.8),
 * returning both the Base64 Data URL and a preview Object URL with cleanup hook.
 */
export async function compressReceiptImage(
  file: File,
  options: CompressReceiptOptions = {},
): Promise<CompressedReceiptImage> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('请选择图片格式的账单截图或小票照片');
  }

  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = options.quality ?? DEFAULT_JPEG_QUALITY;
  const previewUrl = URL.createObjectURL(file);

  let revoked = false;
  const revokePreview = () => {
    if (revoked) return;
    revoked = true;
    URL.revokeObjectURL(previewUrl);
  };

  try {
    const img = await loadImageElement(previewUrl);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;

    if (naturalWidth <= 0 || naturalHeight <= 0) {
      throw new Error('图片尺寸无效，请重新选择');
    }

    const longestSide = Math.max(naturalWidth, naturalHeight);
    const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('当前浏览器不支持图片压缩处理');
    }

    // Fill white background so transparent PNGs encode cleanly into JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      throw new Error('图片压缩失败，请重试');
    }

    return {
      dataUrl,
      previewUrl,
      width,
      height,
      revokePreview,
    };
  } catch (err) {
    revokePreview();
    throw err;
  }
}
