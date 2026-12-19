import { supabase } from './supabase';

/**
 * Compress large camera photos in the browser before uploading to Supabase Storage.
 * Falls back cleanly to the original file if canvas isn't supported or file is small.
 */
async function compressImage(file: File, maxDimension = 1600, quality = 0.82): Promise<File> {
  if (!file.type.startsWith('image/') || file.size < 450 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width <= maxDimension && height <= maxDimension) {
        resolve(file);
        return;
      }

      if (width > height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const safeName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
          resolve(new File([blob], safeName, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}

export async function uploadEvidenceImage(
  file: File,
  folder: 'before' | 'after'
): Promise<string> {
  const prepared = await compressImage(file);
  const safeName = prepared.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `${folder}/${unique}-${safeName}`;

  const { error } = await supabase.storage
    .from('maintenance-evidence')
    .upload(path, prepared, {
      cacheControl: '3600',
      upsert: false,
      contentType: prepared.type || 'image/jpeg',
    });

  if (error) {
    throw new Error(`Image upload failed: ${error.message}`);
  }

  const { data } = supabase.storage
    .from('maintenance-evidence')
    .getPublicUrl(path);

  return data.publicUrl;
}

export async function uploadAssetDoc(file: File, folder: 'manuals' | 'schematics'): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${folder}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from('asset-files').upload(path, file);
  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from('asset-files').getPublicUrl(path);
  return data.publicUrl;
}
