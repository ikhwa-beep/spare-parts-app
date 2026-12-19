'use client';

import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Download, ExternalLink, Printer, X } from 'lucide-react';
import { Asset, Line, Plant, getAppBaseUrl } from '@/lib/types';

interface AssetQrModalProps {
  asset: Asset;
  line?: Line;
  plant?: Plant;
  onClose: () => void;
}

export default function AssetQrModal({ asset, line, plant, onClose }: AssetQrModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const targetUrl = useMemo(() => `${getAppBaseUrl()}/asset/${asset.id}`, [asset.id]);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(targetUrl, {
      width: 420,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [targetUrl]);

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `QR-${asset.asset_no.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
    link.click();
  };

  const handlePrint = () => {
    const win = window.open('', '_blank', 'width=480,height=600');
    if (!win) return;
    win.document.write(`<!doctype html>
<html>
<head>
  <title>QR Label - ${asset.asset_no}</title>
  <style>
    body { font-family: Arial, sans-serif; display: flex; justify-content: center; padding: 24px; }
    .card { border: 2px solid #0f172a; border-radius: 12px; padding: 20px; width: 320px; text-align: center; }
    .code { font-family: monospace; font-size: 16px; font-weight: bold; margin-bottom: 4px; }
    .name { font-size: 18px; font-weight: bold; margin-bottom: 6px; }
    .meta { font-size: 12px; color: #475569; margin-bottom: 12px; }
    img { width: 220px; height: 220px; }
    .hint { font-size: 11px; color: #334155; margin-top: 10px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="code">${asset.asset_no}</div>
    <div class="name">${asset.name}</div>
    <div class="meta">${plant?.name || ''} ${line?.name ? '→ ' + line.name : ''}${asset.serial_number ? '<br/>S/N: ' + asset.serial_number : ''}</div>
    <img src="${qrDataUrl}" alt="QR Code" />
    <div class="hint">Scan to view specs & submit Maintenance Request<br/>(No login required)</div>
  </div>
  <script>window.onload = () => { window.print(); }</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-xs font-mono text-slate-500">{asset.asset_no}</div>
            <h3 className="font-bold text-lg text-slate-900">{asset.name}</h3>
            <p className="text-xs text-slate-500">
              {plant?.name || '—'} → {line?.name || '—'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="border-2 border-slate-900 rounded-xl p-4 text-center space-y-2 bg-white">
          {qrDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qrDataUrl} alt={`QR Code for ${asset.asset_no}`} className="w-56 h-56 mx-auto" />
          ) : (
            <div className="w-56 h-56 mx-auto bg-slate-100 rounded-lg animate-pulse" />
          )}
          <div className="text-[11px] font-medium text-slate-700">
            Scan to view machine info & submit maintenance request (No Login)
          </div>
          <div className="text-[10px] font-mono text-slate-400 break-all">{targetUrl}</div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleDownload}
            disabled={!qrDataUrl}
            className="px-3 py-2 border rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Download PNG
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={!qrDataUrl}
            className="px-3 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-800 disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" /> Print Label
          </button>
        </div>

        <a
          href={`/asset/${asset.id}`}
          target="_blank"
          rel="noreferrer"
          className="w-full py-2 text-xs text-blue-700 hover:underline flex items-center justify-center gap-1"
        >
          Open Public QR Page <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
}
