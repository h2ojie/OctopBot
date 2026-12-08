/**
 * Photo downscaling before upload — pure planning, no image I/O.
 *
 * A phone camera produces 12 MP+ images; uploading them as-is costs time,
 * data and model context for no visible gain in a chat. Photos whose longest
 * edge exceeds `MAX_IMAGE_EDGE` are re-encoded at that size; everything else
 * uploads untouched.
 */

/** Longest edge, in pixels, of an uploaded photo. */
export const MAX_IMAGE_EDGE = 2048;
/** JPEG quality of a downscaled photo (matches the picker's own setting). */
export const RESIZED_JPEG_QUALITY = 0.85;

export interface ImageToPlan {
  width?: number;
  height?: number;
  mimeType: string;
  filename: string;
}

export interface ResizePlan {
  /** PNG keeps transparency; every other still image becomes JPEG. */
  format: 'jpeg' | 'png';
  /** Expected output size (the platform bounds by `MAX_IMAGE_EDGE` itself). */
  width: number;
  height: number;
  mimeType: 'image/jpeg' | 'image/png';
  filename: string;
}

/** Formats that may be animated: re-encoding would keep only the first frame. */
const KEEP_AS_IS = new Set(['image/gif', 'image/webp']);

function withExtension(filename: string, ext: string): string {
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  return `${stem}.${ext}`;
}

/**
 * Returns how to shrink a picked image, or `null` to upload it unchanged:
 * unknown dimensions, already small enough, or a possibly animated format.
 */
export function planImageResize(image: ImageToPlan): ResizePlan | null {
  const { width, height } = image;
  if (!width || !height || width <= 0 || height <= 0) {
    return null;
  }
  const mimeType = image.mimeType.toLowerCase();
  if (KEEP_AS_IS.has(mimeType)) {
    return null;
  }
  const longest = Math.max(width, height);
  if (longest <= MAX_IMAGE_EDGE) {
    return null;
  }
  const scale = MAX_IMAGE_EDGE / longest;
  const png = mimeType === 'image/png';
  return {
    format: png ? 'png' : 'jpeg',
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    mimeType: png ? 'image/png' : 'image/jpeg',
    filename: withExtension(image.filename, png ? 'png' : 'jpg'),
  };
}
