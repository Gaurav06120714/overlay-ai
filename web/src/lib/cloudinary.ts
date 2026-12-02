// Direct-to-Cloudinary unsigned upload (no API secret in the browser).
// Config comes from build-time env: NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME / _UPLOAD_PRESET.

const CLOUD = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
const PRESET = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

export function cloudinaryConfigured(): boolean {
  return !!(CLOUD && PRESET);
}

/** Only render a chat message as media if its URL is a real Cloudinary https URL. */
export function isCloudinaryUrl(url: string): boolean {
  return /^https:\/\/res\.cloudinary\.com\//.test(url);
}

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB — keep in sync with the Cloudinary preset limit

/** Upload a file to Cloudinary; returns the secure URL + whether it's image or video. */
export async function uploadToCloudinary(file: File): Promise<{ url: string; kind: 'image' | 'video' }> {
  if (!CLOUD || !PRESET) throw new Error('Uploads are not configured');
  if (file.size > MAX_BYTES) throw new Error('File too large (max 25 MB)');
  if (!/^(image|video)\//.test(file.type)) throw new Error('Only images and videos can be shared');

  const form = new FormData();
  form.append('file', file);
  form.append('upload_preset', PRESET);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/auto/upload`, { method: 'POST', body: form });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error?.message || 'Upload failed');
  }
  const data = (await res.json()) as { secure_url: string; resource_type: string };
  return { url: data.secure_url, kind: data.resource_type === 'video' ? 'video' : 'image' };
}
