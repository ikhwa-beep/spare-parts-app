import { MaintenanceRequisition, isImageSignature } from '@/lib/types';
import {
  formatDateTime,
  formatDuration,
  getReqDowntimeMinutes,
  getReqOpenedAt,
  getReqRepairMinutes,
  getReqResponseMinutes,
} from '@/lib/metrics';

function SigBlock({ sig }: { sig?: string | null }) {
  if (!sig) return <span className="text-slate-400">—</span>;
  if (isImageSignature(sig)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={sig} alt="Signature" className="h-12 w-auto object-contain mt-1 border bg-white p-0.5" />
    );
  }
  return <span className="font-serif italic">{sig}</span>;
}

export default function PrintableRequisition({ r }: { r: MaintenanceRequisition | null }) {
  if (!r) return null;

  return (
    <div className="hidden print:block p-6 text-black text-xs space-y-4">
      <div className="flex justify-between items-start border-b-2 border-black pb-2">
        <div>
          <h2 className="font-bold text-base">Maintenance Requisition Form</h2>
          <p>(Work Request &amp; Repair Authorization)</p>
        </div>
        <div className="text-right font-mono">
          <div className="font-bold">TG-MAINT-F-011-1</div>
          <div>Status: {r.status}</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 border p-2.5">
        <div><b>Requisition No.:</b> {r.requisition_no}</div>
        <div><b>Date:</b> {r.req_date}</div>
        <div><b>Department / Area:</b> {r.department_area || '—'}</div>
        <div><b>Location:</b> {r.location || '—'}</div>
        <div><b>Equipment Name:</b> {r.equipment_name}</div>
        <div><b>Work Order No.:</b> {r.work_order_no || '—'}</div>
      </div>

      <div className="border p-2.5 space-y-1">
        <div><b>Maintenance Type:</b> {r.maintenance_type} {r.maintenance_type_other ? `(${r.maintenance_type_other})` : ''}</div>
        <div><b>Priority:</b> {r.priority_level}</div>
        <div><b>Hazards:</b> {(r.hazards || []).join(', ') || 'None'}</div>
        <div><b>Fault Description:</b> {r.fault_description}</div>
      </div>

      {r.before_images && r.before_images.length > 0 && (
        <div className="border p-2.5 space-y-1">
          <div className="font-bold">Breakdown Photo Evidence (Before Maintenance)</div>
          <div className="flex flex-wrap gap-2">
            {r.before_images.map((url, idx) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={idx} src={url} alt={`Before ${idx + 1}`} className="w-36 h-28 object-cover border" />
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 border p-2.5">
        <div>
          <div><b>Requested By:</b> {r.requested_by_name}</div>
          <div><b>Job Title:</b> {r.requested_by_title || '—'}</div>
        </div>
        <div>
          <b>Signature:</b>
          <SigBlock sig={r.requested_by_signature} />
        </div>
      </div>

      <div className="border p-2.5 space-y-1">
        <div className="font-bold uppercase">Maintenance Actions (Maintenance Dept. Use Only)</div>
        <div><b>Assigned Technicians:</b> {(r.assigned_technicians || []).join(', ') || '—'}</div>
        <div><b>Action Taken / Root Cause:</b> {r.action_taken || '—'}</div>
        <div><b>Parts / Materials Used:</b> {r.parts_used || '—'}</div>
        <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] border-t mt-2">
          <div><b>Opened:</b> {formatDateTime(getReqOpenedAt(r))}</div>
          <div><b>In Progress:</b> {formatDateTime(r.in_progress_at)}</div>
          <div><b>Completed:</b> {formatDateTime(r.completed_at)}</div>
          <div><b>Response Time:</b> {formatDuration(getReqResponseMinutes(r))}</div>
          <div><b>Repair Time (MTTR):</b> {formatDuration(getReqRepairMinutes(r))}</div>
          <div><b>Total Downtime:</b> {formatDuration(getReqDowntimeMinutes(r))}</div>
        </div>
      </div>

      {r.after_images && r.after_images.length > 0 && (
        <div className="border p-2.5 space-y-1">
          <div className="font-bold">After-Maintenance Photo Evidence</div>
          <div className="flex flex-wrap gap-2">
            {r.after_images.map((url, idx) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={idx} src={url} alt={`After ${idx + 1}`} className="w-36 h-28 object-cover border" />
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 border p-2.5">
        <div>
          <div><b>Completed By (Maintenance):</b> {r.completed_by_name || '—'}</div>
          <SigBlock sig={r.completed_by_signature} />
        </div>
        <div>
          <div><b>Verified By (Engineer / Supervisor):</b> {r.verified_by_name || '—'}</div>
          <SigBlock sig={r.verified_by_signature} />
        </div>
      </div>
    </div>
  );
}
