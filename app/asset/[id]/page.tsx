'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ClipboardPlus,
  Factory,
  FileText,
  Loader2,
  ShieldAlert,
  Wrench,
  Activity,
  Clock,
  CheckCircle2,
  LogIn,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { PublicAssetSummary, STATUS_BADGE_CLASSES } from '@/lib/types';
import { formatDuration, formatHours } from '@/lib/metrics';

function AssetPublicView() {
  const params = useParams<{ id: string }>();
  const assetId = params?.id;

  const [data, setData] = useState<PublicAssetSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!assetId) return;
    let active = true;

    async function load() {
      setLoading(true);
      setError('');
      try {
        // Safe public RPC (no private emails or signatures exposed)
        const { data: summary, error: rpcErr } = await supabase.rpc(
          'get_public_asset_summary',
          { p_asset_id: assetId }
        );

        if (!rpcErr && summary) {
          if (active) setData(summary as PublicAssetSummary);
          return;
        }

        // Fallback query if RPC hasn't been created yet
        const { data: asset, error: aErr } = await supabase
          .from('assets')
          .select('*')
          .eq('id', assetId)
          .single();

        if (aErr || !asset) {
          throw new Error('Asset not found. Please verify the QR code label.');
        }

        const [{ data: line }, { data: plantList }] = await Promise.all([
          supabase.from('lines').select('*').eq('id', asset.line_id).maybeSingle(),
          supabase.from('plants').select('*'),
        ]);
        const plant = plantList?.find((p) => p.id === line?.plant_id) || null;

        if (active) {
          setData({
            asset,
            line: line || null,
            plant,
            stats: {
              total_requests: 0,
              open_requests: 0,
              completed_requests: 0,
              failure_count: 0,
              avg_repair_time_minutes: null,
              avg_mttf_minutes: null,
            },
            recent_history: [],
          });
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load asset information.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [assetId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="flex items-center gap-2 text-slate-600 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading machine information...
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border max-w-md w-full p-6 text-center space-y-3 shadow-sm">
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="font-bold text-lg text-slate-900">Equipment Not Found</h1>
          <p className="text-sm text-slate-500">{error || 'This QR code did not match an active asset.'}</p>
          <div className="flex justify-center gap-2 pt-2">
            <Link
              href="/request"
              className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
            >
              Submit General Request
            </Link>
            <Link
              href="/"
              className="px-4 py-2 border rounded-lg text-xs font-medium hover:bg-slate-50"
            >
              Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { asset, line, plant, stats, recent_history } = data;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-12">
      {/* Compact Public Header */}
      <header className="bg-slate-900 text-white sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Factory className="w-5 h-5 shrink-0 text-amber-400" />
            <span className="font-bold text-sm truncate">Equipment Profile (Public View)</span>
          </div>
          <Link
            href="/"
            className="text-xs px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 inline-flex items-center gap-1 shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" /> Staff Login
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 space-y-4">
        {/* Hero Card + Direct Maintenance Request CTA */}
        <div className="bg-white rounded-2xl border shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-900 text-white">
                  {asset.asset_no}
                </span>
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  {asset.asset_type}
                </span>
              </div>
              <h1 className="text-2xl font-bold text-slate-900">{asset.name}</h1>
              <p className="text-sm text-slate-500">
                {plant?.name || '—'} → {line?.name || '—'}
              </p>
            </div>

            <Link
              href={`/request?assetId=${asset.id}`}
              className="w-full sm:w-auto px-5 py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition"
            >
              <ClipboardPlus className="w-5 h-5" />
              Submit Maintenance Request
            </Link>
          </div>

          <p className="text-xs text-slate-500">
            No login required. Click the button above to report a breakdown, attach fault photos, and draw your signature.
          </p>
        </div>

        {/* Reliability Snapshot */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white rounded-xl border p-3.5">
            <div className="text-[11px] text-slate-500 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Completed
            </div>
            <div className="text-xl font-bold mt-0.5">{stats.completed_requests}</div>
          </div>
          <div className="bg-white rounded-xl border p-3.5">
            <div className="text-[11px] text-slate-500 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-amber-600" /> Open WOs
            </div>
            <div className="text-xl font-bold mt-0.5">{stats.open_requests}</div>
          </div>
          <div className="bg-white rounded-xl border p-3.5">
            <div className="text-[11px] text-slate-500 flex items-center gap-1">
              <Wrench className="w-3.5 h-3.5 text-blue-600" /> Avg Repair
            </div>
            <div className="text-xl font-bold mt-0.5">
              {formatDuration(stats.avg_repair_time_minutes)}
            </div>
          </div>
          <div className="bg-white rounded-xl border p-3.5">
            <div className="text-[11px] text-slate-500 flex items-center gap-1">
              <Activity className="w-3.5 h-3.5 text-purple-600" /> MTTF
            </div>
            <div className="text-xl font-bold mt-0.5">
              {stats.avg_mttf_minutes !== null ? formatHours(stats.avg_mttf_minutes) : 'N/A'}
            </div>
          </div>
        </div>

        {/* Technical Specifications */}
        <div className="bg-white rounded-2xl border p-5 space-y-3">
          <h2 className="font-bold text-sm text-slate-900">Technical Specifications</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <SpecItem label="Asset No." value={asset.asset_no} mono />
            <SpecItem label="Serial Number" value={asset.serial_number} mono />
            <SpecItem label="Manufacture Year" value={asset.manufacture_year?.toString()} />
            <SpecItem label="Certification" value={asset.certification} />
            <SpecItem label="Capacity" value={asset.capacity} />
            <SpecItem label="Operating Pressure" value={asset.operating_pressure} />
            <SpecItem label="Design Pressure" value={asset.design_pressure} />
            <SpecItem label="Operating Temp" value={asset.operating_temperature} />
            <SpecItem label="Design Temp" value={asset.design_temperature} />
          </div>

          {(asset.oem_manual_url || asset.schematic_url) && (
            <div className="flex flex-wrap gap-2 pt-2 border-t">
              {asset.oem_manual_url && (
                <a
                  href={asset.oem_manual_url}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2 border rounded-lg text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <FileText className="w-4 h-4 text-blue-600" /> View OEM Manual
                </a>
              )}
              {asset.schematic_url && (
                <a
                  href={asset.schematic_url}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2 border rounded-lg text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <Wrench className="w-4 h-4 text-slate-700" /> View Electrical Schematic
                </a>
              )}
            </div>
          )}
        </div>

        {/* Recent Maintenance History */}
        <div className="bg-white rounded-2xl border p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-sm text-slate-900">Recent Maintenance History</h2>
            <span className="text-xs text-slate-500">{stats.total_requests} total records</span>
          </div>

          {recent_history.length === 0 ? (
            <p className="text-xs text-slate-400">No maintenance history recorded for this equipment yet.</p>
          ) : (
            <div className="space-y-2">
              {recent_history.map((h) => (
                <div
                  key={h.requisition_no}
                  className="border rounded-xl p-3 text-xs flex flex-wrap items-start justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-semibold text-slate-900">
                      <span className="font-mono text-slate-600">{h.requisition_no}</span> · {h.maintenance_type}
                    </div>
                    <p className="text-slate-600">{h.fault_description}</p>
                    <div className="text-[11px] text-slate-400">
                      Date: {h.req_date}
                      {h.repair_time_minutes !== null
                        ? ` · Repair Time: ${formatDuration(h.repair_time_minutes)}`
                        : ''}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold shrink-0 ${
                      STATUS_BADGE_CLASSES[h.status] || 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {h.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function SpecItem({ label, value, mono = false }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-100">
      <div className="text-[10px] uppercase font-semibold text-slate-400">{label}</div>
      <div className={`text-slate-900 font-medium mt-0.5 ${mono ? 'font-mono' : ''}`}>
        {value || '—'}
      </div>
    </div>
  );
}

export default function PublicAssetPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-100 flex items-center justify-center text-sm text-slate-500">
          Loading equipment profile...
        </div>
      }
    >
      <AssetPublicView />
    </Suspense>
  );
}
