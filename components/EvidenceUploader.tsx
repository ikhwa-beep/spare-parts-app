'use client';

import { useRef, useState } from 'react';
import { Camera, ImagePlus, Loader2, Trash2, X, ZoomIn } from 'lucide-react';
import { uploadEvidenceImage } from '@/lib/upload';

interface EvidenceUploaderProps {
  label: string;
  helperText?: string;
  folder: 'before' | 'after';
  images: string[];
  onChange: (urls: string[]) => void;
  disabled?: boolean;
  required?: boolean;
  maxImages?: number;
}

export default function EvidenceUploader({
  label,
  helperText,
  folder,
  images,
  onChange,
  disabled = false,
  required = false,
  maxImages = 5,
}: EvidenceUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || disabled) return;
    setError('');

    const remaining = maxImages - images.length;
    if (remaining <= 0) {
      setError(`Maximum ${maxImages} photos allowed.`);
      return;
    }

    const files = Array.from(fileList).slice(0, remaining);
    const invalid = files.find((f) => !f.type.startsWith('image/'));
    if (invalid) {
      setError('Only image files (JPG, PNG, WEBP, HEIC) are allowed.');
      return;
    }

    setUploading(true);
    try {
      const uploaded: string[] = [];
      for (const file of files) {
        const url = await uploadEvidenceImage(file, folder);
        uploaded.push(url);
      }
      onChange([...images, ...uploaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload image.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const removeImage = (url: string) => {
    if (disabled) return;
    onChange(images.filter((item) => item !== url));
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <label className="text-xs font-semibold text-slate-700">
            {label}
            {required && <span className="text-rose-600 ml-0.5">*</span>}
          </label>
          {helperText && <p className="text-[11px] text-slate-500">{helperText}</p>}
        </div>

        {!disabled && images.length < maxImages && (
          <div className="flex items-center gap-1.5">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => handleFiles(e.target.files)}
              className="hidden"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => handleFiles(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => cameraInputRef.current?.click()}
              className="px-2.5 py-1.5 bg-slate-900 text-white rounded-lg text-[11px] font-medium inline-flex items-center gap-1 hover:bg-slate-800 disabled:opacity-50"
            >
              <Camera className="w-3.5 h-3.5" /> Take Photo
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1.5 border border-slate-300 bg-white text-slate-700 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 hover:bg-slate-50 disabled:opacity-50"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
              {uploading ? 'Uploading...' : 'Upload Image'}
            </button>
          </div>
        )}
      </div>

      {error && (
        <p className="text-[11px] bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-1.5 rounded-lg">
          {error}
        </p>
      )}

      {images.length === 0 ? (
        <div className="border border-dashed border-slate-300 rounded-xl bg-white p-4 text-center text-xs text-slate-400">
          {disabled
            ? 'No photo evidence uploaded.'
            : `No photos uploaded yet (0/${maxImages}). Use "Take Photo" or "Upload Image".`}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {images.map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className="group relative aspect-square rounded-xl overflow-hidden border bg-slate-100"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt={`${label} ${idx + 1}`}
                onClick={() => setLightboxUrl(url)}
                className="w-full h-full object-cover cursor-pointer transition group-hover:scale-105"
              />
              <button
                type="button"
                onClick={() => setLightboxUrl(url)}
                className="absolute bottom-1.5 left-1.5 p-1 bg-black/60 text-white rounded-md opacity-90 hover:bg-black/80"
                title="Zoom"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => removeImage(url)}
                  className="absolute top-1.5 right-1.5 p-1 bg-rose-600 text-white rounded-md hover:bg-rose-700 shadow"
                  title="Remove image"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 bg-black/85 z-[100] flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 p-2 bg-white/10 hover:bg-white/20 text-white rounded-full"
          >
            <X className="w-6 h-6" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxUrl}
            alt="Evidence Preview"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[90vh] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
