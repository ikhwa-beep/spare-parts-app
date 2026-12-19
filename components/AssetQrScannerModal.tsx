'use client';

import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/library';
import { X } from 'lucide-react';

interface AssetQrScannerModalProps {
  title?: string;
  onDetected: (text: string) => void;
  onClose: () => void;
}

export default function AssetQrScannerModal({
  title = 'Scan Asset QR Code',
  onDetected,
  onClose,
}: AssetQrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const reader = new BrowserMultiFormatReader();
    readerRef.current = reader;

    if (videoRef.current) {
      reader
        .decodeFromVideoDevice(null, videoRef.current, (result) => {
          if (result && active) {
            active = false;
            const text = result.getText();
            reader.reset();
            onDetected(text);
          }
        })
        .catch(() => {
          if (active) setError('Camera permission denied or no camera available.');
        });
    }

    return () => {
      active = false;
      reader.reset();
    };
  }, [onDetected]);

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <video
          ref={videoRef}
          className="w-full aspect-video bg-black rounded-lg object-cover"
        />
        <p className="text-xs text-slate-500 text-center">
          Point camera at the QR code label on the machine or equipment.
        </p>
        {error && <p className="text-xs text-rose-600 text-center">{error}</p>}
      </div>
    </div>
  );
}
