'use client';

import { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool } from 'lucide-react';
import { isImageSignature } from '@/lib/types';

interface SignaturePadProps {
  label?: string;
  value: string;
  onChange: (dataUrl: string) => void;
  disabled?: boolean;
  required?: boolean;
  height?: number;
}

export default function SignaturePad({
  label = 'Signature (Draw using mouse or touchscreen)',
  value,
  onChange,
  disabled = false,
  required = false,
  height = 128,
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const [isDrawingNow, setIsDrawingNow] = useState(false);
  const hasStroke = Boolean(value) || isDrawingNow;

  // Initialize crisp HiDPI canvas size and render existing image signature if present
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || disabled) return;

    const width = Math.max(240, Math.floor(container.clientWidth));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;

    if (value && isImageSignature(value)) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, width, height);
      };
      img.src = value;
    }
    // Re-init only when disabled state or height changes (avoid wiping mid-stroke)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, height]);

  // Clear canvas if value gets reset externally
  useEffect(() => {
    if (!value && !disabled) {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width / dpr, canvas.height / dpr);
      }
    }
  }, [value, disabled]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pt = getPoint(e);
    drawingRef.current = true;
    lastPointRef.current = pt;
    setIsDrawingNow(true);

    // Draw dot for quick taps
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.1, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || disabled) return;
    e.preventDefault();
    const ctx = canvasRef.current?.getContext('2d');
    const prev = lastPointRef.current;
    if (!ctx || !prev) return;

    const pt = getPoint(e);
    ctx.beginPath();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || disabled) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    setIsDrawingNow(false);
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was already released
    }
    const canvas = canvasRef.current;
    if (canvas) {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const clearCanvas = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    }
    setIsDrawingNow(false);
    onChange('');
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
          <PenTool className="w-3.5 h-3.5 text-slate-500" />
          {label}
          {required && <span className="text-rose-600">*</span>}
        </label>
        {!disabled && (
          <button
            type="button"
            onClick={clearCanvas}
            className="text-[11px] font-medium text-slate-600 hover:text-rose-700 inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 hover:border-rose-200 bg-white"
          >
            <Eraser className="w-3 h-3" /> Clear
          </button>
        )}
      </div>

      {disabled ? (
        <div className="border rounded-xl bg-slate-50 min-h-[84px] flex items-center justify-center p-2">
          {value && isImageSignature(value) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={value}
              alt={label}
              className="max-h-24 w-auto object-contain bg-white rounded border border-slate-100 p-1"
            />
          ) : value ? (
            <span className="font-serif italic text-slate-700 text-base">{value}</span>
          ) : (
            <span className="text-xs text-slate-400">No signature recorded</span>
          )}
        </div>
      ) : (
        <div
          ref={containerRef}
          className="relative border-2 border-dashed border-slate-300 rounded-xl bg-white overflow-hidden focus-within:border-slate-600"
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            style={{ touchAction: 'none' }}
            className="block w-full cursor-crosshair select-none"
          />
          {!hasStroke && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
              Sign here with mouse or finger
            </div>
          )}
          <div className="pointer-events-none absolute bottom-3 left-4 right-4 border-b border-slate-200" />
        </div>
      )}
    </div>
  );
}
