'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Loader2,
  LogIn,
  ShieldAlert,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  HAZARDS,
  MAINT_TYPES,
  PRIORITIES,
  PublicAssetOption,
  generateRequisitionNo,
} from '@/lib/types';
import SignaturePad from '@/components/SignaturePad';
import EvidenceUploader from '@/components/EvidenceUploader';

function PublicRequestForm() {
  const searchParams = useSearchParams();
  const initialAssetId = searchParams.get('assetId') || '';

  const [assets, setAssets] = useState<PublicAssetOption[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedRef, setSubmittedRef] = useState('');

  const [form, setForm] = useState({
    requisition_no: '',
    req_date: '',
    department_area: '',
    location: '',
    asset_id: initialAssetId,
    equipment_name: '',
    maintenance_type: 'Breakdown / Emergency',
    maintenance_type_other: '',
    priority_level: 'High',
    fault_description: '',
    hazards: ['None'] as string[],
    before_images: [] as string[],
    requested_by_name: '',
    requested_by_title: 'Operator',
    requested_by_signature: '',
  });

  useEffect(() => {
    let active = true;
    async function loadAssets() {
      setLoadingAssets(true);
      try {
        const { data: rpcList, error: rpcErr } = await supabase.rpc('get_public_asset_list');
        let list: PublicAssetOption[] = [];

        if (!rpcErr && rpcList) {
          list = rpcList as PublicAssetOption[];
        } else {
          // Fallback if RPC not yet deployed
          const [{ data: a }, { data: l }, { data: p }] = await Promise.all([
            supabase.from('assets').select('id, asset_no, name, asset_type, line_id').order('name'),
            supabase.from('lines').select('id, name, plant_id'),
            supabase.from('plants').select('id, name'),
          ]);
          const lineMap = new Map((l || []).map((x) => [x.id, x]));
          const plantMap = new Map((p || []).map((x) => [x.id, x]));
          list = (a || []).map((x) => {
            const line = lineMap.get(x.line_id);
            const plant = line ? plantMap.get(line.plant_id) : undefined;
            return {
              id: x.id,
              asset_no: x.asset_no,
              name: x.name,
              asset_type: x.asset_type,
              line_id: line?.id || null,
              line_name: line?.name || null,
              plant_id: plant?.id || null,
              plant_name: plant?.name || null,
            };
          });
        }

        if (!active) return;
        setAssets(list);

        const matched = initialAssetId ? list.find((item) => item.id === initialAssetId) : undefined;
        setForm((prev) => ({
          ...prev,
          requisition_no: prev.requisition_no || generateRequisitionNo(),
          req_date: prev.req_date || new Date().toISOString().slice(0, 10),
          asset_id: matched ? matched.id : prev.asset_id,
          equipment_name: matched ? matched.name : prev.equipment_name,
          department_area: matched?.plant_name || prev.department_area,
          location: matched?.line_name || prev.location,
        }));
      } finally {
        if (active) setLoadingAssets(false);
      }
    }
    loadAssets();
    return () => {
      active = false;
    };
  }, [initialAssetId]);

  const handleAssetSelect = (assetId: string) => {
    const matched = assets.find((a) => a.id === assetId);
    setForm((prev) => ({
      ...prev,
      asset_id: assetId,
      equipment_name: matched ? matched.name : prev.equipment_name,
      department_area: matched?.plant_name || prev.department_area,
      location: matched?.line_name || prev.location,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!form.equipment_name.trim() || !form.fault_description.trim()) {
      setError('Please enter Equipment Name and Fault Description.');
      return;
    }
    if (form.before_images.length === 0) {
      setError('Please upload at least 1 photo of the breakdown / problem as evidence.');
      return;
    }
    if (!form.requested_by_name.trim()) {
      setError('Please enter your name in Requested By.');
      return;
    }
    if (!form.requested_by_signature) {
      setError('Please draw your signature using mouse or touchscreen.');
      return;
    }

    setSubmitting(true);
    try {
      const reqNo = form.requisition_no || generateRequisitionNo();
      // Requestors may ONLY submit Section A fields. Maintenance Dept. fields are enforced empty by DB trigger.
      const { error: insErr } = await supabase.from('maintenance_requisitions').insert([
        {
          requisition_no: reqNo,
          req_date: form.req_date || new Date().toISOString().slice(0, 10),
          department_area: form.department_area,
          location: form.location,
          asset_id: form.asset_id || null,
          equipment_name: form.equipment_name,
          maintenance_type: form.maintenance_type,
          maintenance_type_other: form.maintenance_type_other,
          priority_level: form.priority_level,
          fault_description: form.fault_description,
          hazards: form.hazards,
          before_images: form.before_images,
          requested_by_name: form.requested_by_name,
          requested_by_title: form.requested_by_title,
          requested_by_signature: form.requested_by_signature,
          status: 'Open',
          opened_at: new Date().toISOString(),
        },
      ]);

      if (insErr) throw insErr;
      setSubmittedRef(reqNo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit maintenance request.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedRef) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border shadow-sm max-w-md w-full p-7 text-center space-y-4">
          <div className="w-14 h-14 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">Maintenance Request Submitted</h1>
          <p className="text-sm text-slate-600">
            Your request has been logged and routed to the Maintenance Department.
          </p>
          <div className="bg-slate-50 border rounded-xl p-3 font-mono text-sm font-bold text-slate-900">
            Reference No.: {submittedRef}
          </div>
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
            {initialAssetId && (
              <Link
                href={`/asset/${initialAssetId}`}
                className="px-4 py-2.5 border rounded-lg text-xs font-medium hover:bg-slate-50"
              >
                Back to Asset Info
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                setSubmittedRef('');
                setForm({
                  requisition_no: generateRequisitionNo(),
                  req_date: new Date().toISOString().slice(0, 10),
                  department_area: '',
                  location: '',
                  asset_id: initialAssetId,
                  equipment_name: '',
                  maintenance_type: 'Breakdown / Emergency',
                  maintenance_type_other: '',
                  priority_level: 'High',
                  fault_description: '',
                  hazards: ['None'],
                  before_images: [],
                  requested_by_name: '',
                  requested_by_title: 'Operator',
                  requested_by_signature: '',
                });
              }}
              className="px-4 py-2.5 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800"
            >
              Submit Another Request
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-12">
      <header className="bg-slate-900 text-white sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href={initialAssetId ? `/asset/${initialAssetId}` : '/'}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
              title="Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <ClipboardList className="w-5 h-5 text-amber-400 shrink-0" />
            <span className="font-bold text-sm truncate">Maintenance Requisition Form</span>
          </div>
          <Link
            href="/"
            className="text-xs px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 inline-flex items-center gap-1 shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" /> Staff Login
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6">
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl border shadow-sm p-5 sm:p-6 space-y-5"
        >
          <div className="border-b pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg font-bold text-slate-900">
                Submit Maintenance Request (No Login Required)
              </h1>
              <span className="text-[11px] font-mono bg-slate-100 px-2.5 py-0.5 rounded-full text-slate-600">
                TG-MAINT-F-011-1
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              For Operators, Supervisors, and Requestors. Maintenance Dept. action section is restricted to authorized maintenance staff.
            </p>
          </div>

          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3 text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. General & Asset Information */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div>
              <label className="text-xs font-semibold text-slate-600">Requisition No.</label>
              <input
                readOnly
                value={form.requisition_no}
                placeholder="Auto-generated"
                className="w-full mt-1 px-3 py-2 border rounded-lg font-mono text-xs bg-slate-50"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">Date *</label>
              <input
                type="date"
                required
                value={form.req_date}
                onChange={(e) => setForm({ ...form, req_date: e.target.value })}
                className="w-full mt-1 px-3 py-2 border rounded-lg text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-slate-600">
                Select Machine / Equipment (from Asset Register)
              </label>
              {loadingAssets ? (
                <div className="mt-1 px-3 py-2 border rounded-lg text-xs text-slate-400 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading assets...
                </div>
              ) : (
                <select
                  value={form.asset_id}
                  onChange={(e) => handleAssetSelect(e.target.value)}
                  className="w-full mt-1 px-3 py-2 border rounded-lg text-xs bg-white"
                >
                  <option value="">-- Select asset (or type equipment name below) --</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.asset_no} — {a.name}
                      {a.plant_name ? ` (${a.plant_name}${a.line_name ? ` → ${a.line_name}` : ''})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">Equipment Name *</label>
              <input
                required
                value={form.equipment_name}
                onChange={(e) => setForm({ ...form, equipment_name: e.target.value })}
                placeholder="e.g. Ribbon Mixer #1"
                className="w-full mt-1 px-3 py-2 border rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">Department / Plant</label>
              <input
                value={form.department_area}
                onChange={(e) => setForm({ ...form, department_area: e.target.value })}
                placeholder="e.g. Dry Mortar Plant"
                className="w-full mt-1 px-3 py-2 border rounded-lg text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-slate-600">Location / Production Line</label>
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="e.g. Mixing Line 1"
                className="w-full mt-1 px-3 py-2 border rounded-lg text-xs"
              />
            </div>
          </div>

          {/* 2. Request Details */}
          <div className="space-y-3 bg-slate-50 border rounded-xl p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-600">Maintenance Type *</label>
                <select
                  value={form.maintenance_type}
                  onChange={(e) => setForm({ ...form, maintenance_type: e.target.value })}
                  className="w-full mt-1 px-3 py-2 border rounded-lg text-xs bg-white"
                >
                  {MAINT_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Priority Level *</label>
                <select
                  value={form.priority_level}
                  onChange={(e) => setForm({ ...form, priority_level: e.target.value })}
                  className="w-full mt-1 px-3 py-2 border rounded-lg text-xs bg-white"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>

            {form.maintenance_type === 'Others' && (
              <input
                value={form.maintenance_type_other}
                onChange={(e) => setForm({ ...form, maintenance_type_other: e.target.value })}
                placeholder="Specify other maintenance type"
                className="w-full px-3 py-2 border rounded-lg text-xs bg-white"
              />
            )}

            <div>
              <label className="text-xs font-semibold text-slate-600">
                Description of Fault / Breakdown / Work Requested *
              </label>
              <textarea
                required
                rows={3}
                value={form.fault_description}
                onChange={(e) => setForm({ ...form, fault_description: e.target.value })}
                placeholder="Describe symptoms, error codes, abnormal noise, leak, etc."
                className="w-full mt-1 px-3 py-2 border rounded-lg text-xs bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">Safety Hazards Present</label>
              <div className="flex flex-wrap gap-2">
                {HAZARDS.map((h) => {
                  const active = form.hazards.includes(h);
                  return (
                    <button
                      type="button"
                      key={h}
                      onClick={() =>
                        setForm({
                          ...form,
                          hazards:
                            h === 'None'
                              ? ['None']
                              : active
                                ? form.hazards.filter((x) => x !== h)
                                : [...form.hazards.filter((x) => x !== 'None'), h],
                        })
                      }
                      className={`px-3 py-1 rounded-full text-xs border transition ${
                        active
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {h}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Breakdown Image Evidence (Required) */}
          <EvidenceUploader
            label="Breakdown / Problem Photo Evidence"
            helperText="Upload at least 1 clear photo of the breakdown or issue."
            folder="before"
            images={form.before_images}
            onChange={(urls) => setForm({ ...form, before_images: urls })}
            required
          />

          {/* 4. Requested By & Drawn Signature */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t">
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-600">Requested By (Full Name) *</label>
                <input
                  required
                  value={form.requested_by_name}
                  onChange={(e) => setForm({ ...form, requested_by_name: e.target.value })}
                  placeholder="Your full name"
                  className="w-full mt-1 px-3 py-2 border rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Job Title / Role</label>
                <input
                  value={form.requested_by_title}
                  onChange={(e) => setForm({ ...form, requested_by_title: e.target.value })}
                  placeholder="Operator / Supervisor"
                  className="w-full mt-1 px-3 py-2 border rounded-lg text-xs"
                />
              </div>
            </div>

            <SignaturePad
              label="Requestor Signature"
              value={form.requested_by_signature}
              onChange={(sig) => setForm({ ...form, requested_by_signature: sig })}
              required
              height={120}
            />
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t">
            <p className="text-[11px] text-slate-400">
              Note: Maintenance Dept. Use Only section is completed later by Maintenance staff.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit Maintenance Request'}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}

export default function PublicRequestPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-100 flex items-center justify-center text-sm text-slate-500">
          Loading request form...
        </div>
      }
    >
      <PublicRequestForm />
    </Suspense>
  );
}
