'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Lock,
  PlayCircle,
  PauseCircle,
  ShieldAlert,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  Asset,
  HAZARDS,
  MAINT_TYPES,
  MaintenanceRequisition,
  PRIORITIES,
  Part,
  Profile,
  StatusLog,
  UserRole,
  WO_STATUSES,
  WorkOrderPartItem,
  canManageSystem,
  generateRequisitionNo,
  generateWorkOrderNo,
} from '@/lib/types';
import SignaturePad from './SignaturePad';
import EvidenceUploader from './EvidenceUploader';
import PartsUsedPicker from './PartsUsedPicker';
import DurationTimeline from './DurationTimeline';

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface RequisitionFormModalProps {
  userRole: UserRole;
  userName: string;
  editingReq: MaintenanceRequisition | null;
  assets: Asset[];
  inventoryParts: Part[];
  technicianOptions: Pick<Profile, 'id' | 'full_name' | 'email' | 'job_title'>[];
  onSaved: () => void;
  onClose: () => void;
}

export default function RequisitionFormModal({
  userRole,
  userName,
  editingReq,
  assets,
  inventoryParts,
  technicianOptions,
  onSaved,
  onClose,
}: RequisitionFormModalProps) {
  const isNew = !editingReq;
  const isMgr = canManageSystem(userRole);
  const isTech = userRole === 'technician';
  const isCompletedLocked = Boolean(editingReq && editingReq.status === 'Completed' && isTech);

  // Strict section-level edit permissions (Requirement 6 & 7)
  const canEditRequestorSection = isMgr || (isNew && userRole === 'requestor');
  const canEditMaintSection = (isMgr || isTech) && !isCompletedLocked && !isNew;
  const canEditMaintOnNew = isMgr && isNew;
  const maintEditable = canEditMaintSection || canEditMaintOnNew;
  const canEditVerification = isMgr;

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [customTechName, setCustomTechName] = useState('');

  const [woParts, setWoParts] = useState<WorkOrderPartItem[]>([]);
  const [originalWoParts, setOriginalWoParts] = useState<WorkOrderPartItem[]>([]);
  const [statusLogs, setStatusLogs] = useState<StatusLog[]>([]);

  const [form, setForm] = useState({
    requisition_no: editingReq?.requisition_no || generateRequisitionNo(),
    req_date: editingReq?.req_date || new Date().toISOString().slice(0, 10),
    department_area: editingReq?.department_area || '',
    location: editingReq?.location || '',
    asset_id: editingReq?.asset_id || '',
    equipment_name: editingReq?.equipment_name || '',
    maintenance_type: (editingReq?.maintenance_type || 'Corrective') as string,
    maintenance_type_other: editingReq?.maintenance_type_other || '',
    priority_level: (editingReq?.priority_level || 'Medium') as string,
    fault_description: editingReq?.fault_description || '',
    hazards: editingReq?.hazards?.length ? editingReq.hazards : ['None'],
    before_images: editingReq?.before_images || [],
    requested_by_name: editingReq?.requested_by_name || (isNew ? userName : ''),
    requested_by_title: editingReq?.requested_by_title || 'Operator',
    requested_by_signature: editingReq?.requested_by_signature || '',
    work_order_no: editingReq?.work_order_no || generateWorkOrderNo(),
    assigned_technicians: editingReq?.assigned_technicians || [],
    action_taken: editingReq?.action_taken || '',
    status: (editingReq?.status || 'Open') as string,
    after_images: editingReq?.after_images || [],
    completed_by_name: editingReq?.completed_by_name || '',
    completed_by_signature: editingReq?.completed_by_signature || '',
    verified_by_name: editingReq?.verified_by_name || '',
    verified_by_signature: editingReq?.verified_by_signature || '',
    opened_at: editingReq?.opened_at || editingReq?.created_at || '',
    in_progress_at: editingReq?.in_progress_at || '',
    completed_at: editingReq?.completed_at || '',
  });

  // Load linked work_order_parts and status timeline logs for existing WOs
  useEffect(() => {
    if (!editingReq?.id) return;
    let active = true;

    Promise.all([
      supabase
        .from('work_order_parts')
        .select('id, part_id, part_number, part_name, quantity, unit')
        .eq('requisition_id', editingReq.id)
        .order('created_at'),
      supabase
        .from('work_order_status_logs')
        .select('*')
        .eq('requisition_id', editingReq.id)
        .order('changed_at', { ascending: true }),
    ]).then(([partsRes, logsRes]) => {
      if (!active) return;
      if (partsRes.data) {
        setWoParts(partsRes.data);
        setOriginalWoParts(partsRes.data);
      }
      if (logsRes.data) {
        setStatusLogs(logsRes.data);
      }
    });

    return () => {
      active = false;
    };
  }, [editingReq?.id]);

  const toggleTechnician = (label: string) => {
    if (!maintEditable) return;
    setForm((prev) => {
      const exists = prev.assigned_technicians.includes(label);
      return {
        ...prev,
        assigned_technicians: exists
          ? prev.assigned_technicians.filter((t) => t !== label)
          : [...prev.assigned_technicians, label],
      };
    });
  };

  const addCustomTech = () => {
    const clean = customTechName.trim();
    if (!clean) return;
    if (!form.assigned_technicians.includes(clean)) {
      setForm((prev) => ({
        ...prev,
        assigned_technicians: [...prev.assigned_technicians, clean],
      }));
    }
    setCustomTechName('');
  };

  const applyQuickStatus = (nextStatus: string) => {
    if (!maintEditable) return;
    const nowIso = new Date().toISOString();
    setForm((prev) => ({
      ...prev,
      status: nextStatus,
      in_progress_at:
        nextStatus === 'In Progress' && !prev.in_progress_at ? nowIso : prev.in_progress_at,
      completed_at: nextStatus === 'Completed' && !prev.completed_at ? nowIso : prev.completed_at,
      completed_by_name:
        nextStatus === 'Completed' && !prev.completed_by_name ? userName : prev.completed_by_name,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (isCompletedLocked) {
      setFormError('This Work Order is Completed and locked. Only an Engineer or Administrator can edit it.');
      return;
    }

    // Validate Requestor fields when creating new or editing as Engineer/Admin
    if (canEditRequestorSection) {
      if (!form.equipment_name.trim() || !form.fault_description.trim()) {
        setFormError('Equipment name and fault description are required.');
        return;
      }
      if (isNew && form.before_images.length === 0) {
        setFormError('Please upload at least 1 breakdown/problem photo evidence.');
        return;
      }
      if (!form.requested_by_signature) {
        setFormError('Requestor must draw their signature before submitting.');
        return;
      }
    }

    // Validate Completion requirements
    if (maintEditable && form.status === 'Completed') {
      if (form.after_images.length === 0) {
        setFormError('Please upload at least 1 photo evidence AFTER maintenance is done before setting status to Completed.');
        return;
      }
      if (!form.completed_by_name.trim()) {
        setFormError('Please enter "Completed By (Name)" before marking as Completed.');
        return;
      }
      if (!form.completed_by_signature) {
        setFormError('Please draw the "Completed By" signature before marking as Completed.');
        return;
      }
      if (isTech) {
        const confirmed = window.confirm(
          'Once saved as Completed, this Work Order will be LOCKED and only an Engineer or Administrator can edit it. Proceed?'
        );
        if (!confirmed) return;
      }
    }

    setSaving(true);
    try {
      let targetId = editingReq?.id || '';

      if (isNew) {
        const insertPayload: Record<string, unknown> = {
          requisition_no: form.requisition_no,
          req_date: form.req_date,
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
          opened_at: new Date().toISOString(),
        };

        if (canEditMaintOnNew) {
          insertPayload.work_order_no = form.work_order_no;
          insertPayload.assigned_technicians = form.assigned_technicians;
          insertPayload.action_taken = form.action_taken;
          insertPayload.status = form.status;
          insertPayload.after_images = form.after_images;
          insertPayload.completed_by_name = form.completed_by_name || null;
          insertPayload.completed_by_signature = form.completed_by_signature || null;
          insertPayload.completed_at = form.status === 'Completed' ? new Date().toISOString() : null;
          insertPayload.verified_by_name = form.verified_by_name || null;
          insertPayload.verified_by_signature = form.verified_by_signature || null;
        }

        const { data, error } = await supabase
          .from('maintenance_requisitions')
          .insert([insertPayload])
          .select('id')
          .single();

        if (error) throw error;
        targetId = data.id;
      } else if (isTech) {
        // Technicians send ONLY Maintenance Dept. Use Only columns
        const techPayload: Record<string, unknown> = {
          work_order_no: form.work_order_no,
          assigned_technicians: form.assigned_technicians,
          action_taken: form.action_taken,
          status: form.status,
          after_images: form.after_images,
          completed_by_name: form.completed_by_name || null,
          completed_by_signature: form.completed_by_signature || null,
        };
        if (form.status === 'In Progress' && !editingReq.in_progress_at) {
          techPayload.in_progress_at = new Date().toISOString();
        }
        if (form.status === 'Completed') {
          techPayload.completed_at = editingReq.completed_at || new Date().toISOString();
        }

        const { error } = await supabase
          .from('maintenance_requisitions')
          .update(techPayload)
          .eq('id', targetId);

        if (error) throw error;
      } else {
        // Engineer / Administrator can update all sections including Completed WOs
        const mgrPayload: Record<string, unknown> = {
          requisition_no: form.requisition_no,
          req_date: form.req_date,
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
          work_order_no: form.work_order_no,
          assigned_technicians: form.assigned_technicians,
          action_taken: form.action_taken,
          status: form.status,
          after_images: form.after_images,
          completed_by_name: form.completed_by_name || null,
          completed_by_signature: form.completed_by_signature || null,
          verified_by_name: form.verified_by_name || null,
          verified_by_signature: form.verified_by_signature || null,
          opened_at: form.opened_at ? new Date(form.opened_at).toISOString() : editingReq.opened_at,
          in_progress_at: form.in_progress_at ? new Date(form.in_progress_at).toISOString() : null,
          completed_at:
            form.status === 'Completed'
              ? form.completed_at
                ? new Date(form.completed_at).toISOString()
                : new Date().toISOString()
              : null,
        };

        const { error } = await supabase
          .from('maintenance_requisitions')
          .update(mgrPayload)
          .eq('id', targetId);

        if (error) throw error;
      }

      // Sync Spare Parts Used atomically with inventory if changed (or if items exist)
      const partsChanged =
        JSON.stringify(woParts.map((i) => ({ p: i.part_id, q: i.quantity }))) !==
        JSON.stringify(originalWoParts.map((i) => ({ p: i.part_id, q: i.quantity })));

      if (maintEditable && partsChanged && targetId) {
        const rpcPayload = woParts.map((i) => ({
          part_id: i.part_id,
          quantity: i.quantity,
        }));
        const { error: rpcErr } = await supabase.rpc('sync_work_order_parts', {
          p_requisition_id: targetId,
          p_items: rpcPayload,
          p_user_name: userName,
        });
        if (rpcErr) throw rpcErr;
      }

      onSaved();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save work order.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/55 flex items-center justify-center p-3 sm:p-4 z-50">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl max-w-4xl w-full p-5 sm:p-6 space-y-4 max-h-[94vh] overflow-y-auto shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b pb-3">
          <div>
            <h3 className="font-bold text-lg text-slate-900">
              {isNew ? 'New Maintenance Requisition' : `Work Order: ${editingReq.requisition_no}`}
            </h3>
            <p className="text-xs text-slate-500 font-mono">
              TG-MAINT-F-011-1 · Work Request &amp; Repair Authorization
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status / Lock Banners */}
        {isCompletedLocked && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-3 text-xs flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>
              <b>Completed &amp; Locked:</b> Technicians cannot edit this form after completion. Only an{' '}
              <b>Engineer</b> or <b>Administrator</b> can make changes.
            </span>
          </div>
        )}

        {editingReq?.status === 'Completed' && isMgr && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700" />
            <span>
              This Work Order is <b>Completed</b>. You have edit access as{' '}
              <b>{userRole === 'admin' ? 'Administrator' : 'Engineer'}</b>.
            </span>
          </div>
        )}

        {isTech && !isCompletedLocked && (
          <div className="bg-blue-50 border border-blue-200 text-blue-900 rounded-xl p-3 text-xs flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0 text-blue-700" />
            <span>
              <b>Technician Mode:</b> The Requestor section is read-only. You can edit the{' '}
              <b>Maintenance Dept. Use Only</b> section below.
            </span>
          </div>
        )}

        {formError && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3 text-xs flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Duration Timeline (for existing WOs) */}
        {!isNew && (
          <DurationTimeline
            status={form.status}
            openedAt={form.opened_at || editingReq.created_at}
            inProgressAt={form.in_progress_at || null}
            completedAt={form.completed_at || null}
            logs={statusLogs}
          />
        )}

        {/* ================= SECTION 1–3: REQUESTOR SECTION ================= */}
        <section
          className={`space-y-3 border rounded-2xl p-4 ${
            canEditRequestorSection ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between border-b pb-2">
            <h4 className="font-bold text-xs uppercase tracking-wide text-slate-700">
              Section A — Requestor Details
            </h4>
            {!canEditRequestorSection && (
              <span className="text-[11px] font-medium text-slate-500 inline-flex items-center gap-1">
                <Lock className="w-3 h-3" /> Read-only
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-sm">
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Requisition No.</label>
              <input
                required
                disabled={!canEditRequestorSection}
                value={form.requisition_no}
                onChange={(e) => setForm({ ...form, requisition_no: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg font-mono text-xs disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Date</label>
              <input
                type="date"
                required
                disabled={!canEditRequestorSection}
                value={form.req_date}
                onChange={(e) => setForm({ ...form, req_date: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Department / Area</label>
              <input
                disabled={!canEditRequestorSection}
                value={form.department_area}
                onChange={(e) => setForm({ ...form, department_area: e.target.value })}
                placeholder="e.g. Dry Mortar Plant"
                className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Location / Line</label>
              <input
                disabled={!canEditRequestorSection}
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="e.g. Mixing Line 1"
                className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Asset (Optional)</label>
              <select
                disabled={!canEditRequestorSection}
                value={form.asset_id}
                onChange={(e) => {
                  const a = assets.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    asset_id: e.target.value,
                    equipment_name: a ? a.name : form.equipment_name,
                  });
                }}
                className="w-full px-3 py-2 border rounded-lg text-xs bg-white disabled:bg-slate-100"
              >
                <option value="">Select Asset</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.asset_no} — {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Equipment Name *</label>
              <input
                required
                disabled={!canEditRequestorSection}
                value={form.equipment_name}
                onChange={(e) => setForm({ ...form, equipment_name: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Maintenance Type</label>
              <select
                disabled={!canEditRequestorSection}
                value={form.maintenance_type}
                onChange={(e) => setForm({ ...form, maintenance_type: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-xs bg-white disabled:bg-slate-100"
              >
                {MAINT_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-500">Priority Level</label>
              <select
                disabled={!canEditRequestorSection}
                value={form.priority_level}
                onChange={(e) => setForm({ ...form, priority_level: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-xs bg-white disabled:bg-slate-100"
              >
                {PRIORITIES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>

          {form.maintenance_type === 'Others' && (
            <input
              disabled={!canEditRequestorSection}
              value={form.maintenance_type_other}
              onChange={(e) => setForm({ ...form, maintenance_type_other: e.target.value })}
              placeholder="Specify other maintenance type"
              className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
            />
          )}

          <div>
            <label className="text-[11px] font-semibold text-slate-500">
              Description of Fault / Work Requested *
            </label>
            <textarea
              required
              rows={2}
              disabled={!canEditRequestorSection}
              value={form.fault_description}
              onChange={(e) => setForm({ ...form, fault_description: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500">Safety Hazards</label>
            <div className="flex flex-wrap gap-1.5">
              {HAZARDS.map((h) => {
                const active = form.hazards.includes(h);
                return (
                  <button
                    type="button"
                    key={h}
                    disabled={!canEditRequestorSection}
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
                    className={`px-2.5 py-1 rounded-full text-xs border transition ${
                      active
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white text-slate-700 border-slate-300'
                    } disabled:opacity-70`}
                  >
                    {h}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Breakdown Evidence Photos (Requestor) */}
          <EvidenceUploader
            label="Breakdown / Problem Photo Evidence (Before Maintenance)"
            helperText="Photos uploaded by the requestor showing the fault/breakdown."
            folder="before"
            images={form.before_images}
            onChange={(urls) => setForm({ ...form, before_images: urls })}
            disabled={!canEditRequestorSection}
            required={isNew}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Requested By (Name) *</label>
                <input
                  required
                  disabled={!canEditRequestorSection}
                  value={form.requested_by_name}
                  onChange={(e) => setForm({ ...form, requested_by_name: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Job Title</label>
                <input
                  disabled={!canEditRequestorSection}
                  value={form.requested_by_title}
                  onChange={(e) => setForm({ ...form, requested_by_title: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
                />
              </div>
            </div>
            <SignaturePad
              label="Requestor Signature"
              value={form.requested_by_signature}
              onChange={(sig) => setForm({ ...form, requested_by_signature: sig })}
              disabled={!canEditRequestorSection}
              required={isNew}
              height={108}
            />
          </div>
        </section>

        {/* ================= SECTION 4–5: MAINTENANCE DEPT USE ONLY ================= */}
        {(isMgr || isTech) && (
          <section className="space-y-3 border-2 border-slate-900/15 rounded-2xl p-4 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
              <h4 className="font-bold text-xs uppercase tracking-wide text-slate-900">
                Section B — Maintenance Dept. Use Only (Work Order Execution)
              </h4>
              {maintEditable ? (
                <div className="flex flex-wrap gap-1.5">
                  {form.status !== 'In Progress' && form.status !== 'Completed' && (
                    <button
                      type="button"
                      onClick={() => applyQuickStatus('In Progress')}
                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <PlayCircle className="w-3.5 h-3.5" /> Start Work
                    </button>
                  )}
                  {form.status !== 'Pending Parts' && form.status !== 'Completed' && (
                    <button
                      type="button"
                      onClick={() => applyQuickStatus('Pending Parts')}
                      className="px-2.5 py-1 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <PauseCircle className="w-3.5 h-3.5" /> Pending Parts
                    </button>
                  )}
                  {form.status !== 'Completed' && (
                    <button
                      type="button"
                      onClick={() => applyQuickStatus('Completed')}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Completed
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-[11px] font-medium text-slate-500 inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Locked
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Work Order No.</label>
                <input
                  disabled={!maintEditable}
                  value={form.work_order_no}
                  onChange={(e) => setForm({ ...form, work_order_no: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg font-mono text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500">Work Order Status</label>
                <select
                  disabled={!maintEditable}
                  value={form.status}
                  onChange={(e) => applyQuickStatus(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg text-xs font-semibold bg-white disabled:bg-slate-100"
                >
                  {WO_STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Assigned Technicians Picker */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-500">Assigned Technicians</label>
              <div className="flex flex-wrap gap-1.5">
                {technicianOptions.map((tech) => {
                  const label = tech.full_name || tech.email;
                  const active = form.assigned_technicians.includes(label);
                  return (
                    <button
                      type="button"
                      key={tech.id}
                      disabled={!maintEditable}
                      onClick={() => toggleTechnician(label)}
                      className={`px-2.5 py-1 rounded-full text-xs border transition ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      } disabled:opacity-60`}
                    >
                      {label}
                    </button>
                  );
                })}
                {form.assigned_technicians
                  .filter((name) => !technicianOptions.some((t) => (t.full_name || t.email) === name))
                  .map((extra) => (
                    <button
                      type="button"
                      key={extra}
                      disabled={!maintEditable}
                      onClick={() => toggleTechnician(extra)}
                      className="px-2.5 py-1 rounded-full text-xs border bg-slate-900 text-white border-slate-900 disabled:opacity-60"
                    >
                      {extra} ×
                    </button>
                  ))}
              </div>
              {maintEditable && (
                <div className="flex gap-2 max-w-sm">
                  <input
                    value={customTechName}
                    onChange={(e) => setCustomTechName(e.target.value)}
                    placeholder="Add contractor / technician name..."
                    className="flex-1 px-2.5 py-1.5 border rounded-lg text-xs"
                  />
                  <button
                    type="button"
                    onClick={addCustomTech}
                    className="px-3 py-1.5 border rounded-lg text-xs font-medium hover:bg-slate-50"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-500">
                Action Taken / Root Cause Analysis
              </label>
              <textarea
                rows={3}
                disabled={!maintEditable}
                value={form.action_taken}
                onChange={(e) => setForm({ ...form, action_taken: e.target.value })}
                placeholder="Describe diagnosis, root cause, repair steps, and functional test result..."
                className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
              />
            </div>

            {/* Integrated Spare Part Inventory Picker */}
            <PartsUsedPicker
              inventoryParts={inventoryParts}
              items={woParts}
              originalItems={originalWoParts}
              onChange={setWoParts}
              disabled={!maintEditable}
            />

            {/* After-Maintenance Image Evidence */}
            <EvidenceUploader
              label="After-Maintenance Photo Evidence"
              helperText="Required when marking Work Order as Completed."
              folder="after"
              images={form.after_images}
              onChange={(urls) => setForm({ ...form, after_images: urls })}
              disabled={!maintEditable}
              required={form.status === 'Completed'}
            />

            {/* Completed By & Signature */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-500">
                    Completed By (Maintenance Tech) {form.status === 'Completed' && <span className="text-rose-600">*</span>}
                  </label>
                  <input
                    disabled={!maintEditable}
                    value={form.completed_by_name}
                    onChange={(e) => setForm({ ...form, completed_by_name: e.target.value })}
                    placeholder="Technician full name"
                    className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
                  />
                </div>
                {isMgr && !isNew && (
                  <div className="space-y-1.5 bg-slate-50 p-2.5 rounded-lg border text-[11px]">
                    <div className="font-semibold text-slate-600">Adjust Timestamps (Engineer/Admin)</div>
                    <div className="grid grid-cols-1 gap-1.5">
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">Opened:</span>
                        <input
                          type="datetime-local"
                          value={toLocalDateTimeInput(form.opened_at)}
                          onChange={(e) => setForm({ ...form, opened_at: e.target.value ? new Date(e.target.value).toISOString() : '' })}
                          className="border rounded px-1.5 py-0.5 bg-white text-[11px]"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">In Progress:</span>
                        <input
                          type="datetime-local"
                          value={toLocalDateTimeInput(form.in_progress_at)}
                          onChange={(e) => setForm({ ...form, in_progress_at: e.target.value ? new Date(e.target.value).toISOString() : '' })}
                          className="border rounded px-1.5 py-0.5 bg-white text-[11px]"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">Completed:</span>
                        <input
                          type="datetime-local"
                          value={toLocalDateTimeInput(form.completed_at)}
                          onChange={(e) => setForm({ ...form, completed_at: e.target.value ? new Date(e.target.value).toISOString() : '' })}
                          className="border rounded px-1.5 py-0.5 bg-white text-[11px]"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
              <SignaturePad
                label="Completed By Signature"
                value={form.completed_by_signature}
                onChange={(sig) => setForm({ ...form, completed_by_signature: sig })}
                disabled={!maintEditable}
                required={form.status === 'Completed'}
                height={108}
              />
            </div>

            {/* Verified By (Engineer / Admin only) */}
            <div className="border-t pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-500">
                  Verified By (Engineer / Supervisor)
                </label>
                <input
                  disabled={!canEditVerification}
                  value={form.verified_by_name}
                  onChange={(e) => setForm({ ...form, verified_by_name: e.target.value })}
                  placeholder={canEditVerification ? 'Name of verifier' : 'Pending Engineer verification'}
                  className="w-full px-3 py-2 border rounded-lg text-xs disabled:bg-slate-100"
                />
              </div>
              <SignaturePad
                label="Verified By Signature"
                value={form.verified_by_signature}
                onChange={(sig) => setForm({ ...form, verified_by_signature: sig })}
                disabled={!canEditVerification}
                height={96}
              />
            </div>
          </section>
        )}

        {/* Footer Buttons */}
        <div className="flex justify-end gap-2 pt-2 border-t">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border rounded-lg text-sm hover:bg-slate-50"
          >
            {isCompletedLocked ? 'Close' : 'Cancel'}
          </button>
          {!isCompletedLocked && (
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-sm font-medium disabled:opacity-60"
            >
              {saving ? 'Saving...' : isNew ? 'Submit Requisition' : 'Save Work Order'}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
