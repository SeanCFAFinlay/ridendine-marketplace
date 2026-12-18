// ============================================================
// Proof-of-Delivery Photo Compression & Timestamp/GPS Watermark
// ============================================================

export interface ProofPhotoWatermarkMeta {
  orderNumber?: string | null;
  eventLabel?: string;
  lat?: number | null;
  lng?: number | null;
  timestampMs?: number;
}

/**
 * Reads an image File into a compressed JPEG Data URL (max 1280px wide) and
 * stamps a clean dark footer with RideNDine Proof, Order #, Timestamp (EST/EDT),
 * and GPS coordinates for dispute protection.
 * Falls back to raw FileReader Data URL in non-canvas environments (e.g. JSDOM tests).
 */
export async function processProofPhotoFile(
  file: File,
  meta: ProofPhotoWatermarkMeta = {}
): Promise<string> {
  const rawDataUrl = await readFileAsDataUrl(file);

  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    return rawDataUrl;
  }

  try {
    const img = await loadImage(rawDataUrl);
    if (!img.width || !img.height) return rawDataUrl;

    const maxWidth = 1280;
    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;

    ctx.drawImage(img, 0, 0, width, height);

    // Build crisp watermark text
    const ts = meta.timestampMs ?? Date.now();
    let timeStr: string;
    try {
      timeStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Toronto',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(new Date(ts));
    } catch {
      timeStr = new Date(ts).toLocaleString();
    }

    const parts: string[] = [meta.eventLabel || 'RideNDine Proof'];
    if (meta.orderNumber) parts.push(`#${meta.orderNumber}`);
    parts.push(timeStr);
    if (
      typeof meta.lat === 'number' &&
      typeof meta.lng === 'number' &&
      Number.isFinite(meta.lat) &&
      Number.isFinite(meta.lng)
    ) {
      parts.push(`GPS ${meta.lat.toFixed(4)}, ${meta.lng.toFixed(4)}`);
    }

    const barHeight = Math.max(30, Math.round(height * 0.065));
    const fontSize = Math.max(13, Math.round(barHeight * 0.48));
    ctx.fillStyle = 'rgba(10, 17, 30, 0.78)';
    ctx.fillRect(0, height - barHeight, width, barHeight);

    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(parts.join('  •  '), 14, height - barHeight / 2, width - 28);

    const out = canvas.toDataURL('image/jpeg', 0.84);
    return out && out.startsWith('data:image/') ? out : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read photo'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read photo'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(new Error('Photo decode timeout')), 3000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Failed to decode photo'));
    };
    img.src = src;
  });
}
