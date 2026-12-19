import { Asset, MaintenanceRequisition } from './types';

export const FAILURE_TYPES = ['Breakdown / Emergency', 'Corrective'];

export function isFailureType(type?: string | null): boolean {
  return Boolean(type && FAILURE_TYPES.includes(type));
}

export function diffMinutes(start?: string | null, end?: string | null): number | null {
  if (!start || !end) return null;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return null;
  return Math.max(0, (e - s) / 60000);
}

export function formatDuration(minutes?: number | null): string {
  if (minutes === null || minutes === undefined || Number.isNaN(Number(minutes))) {
    return '—';
  }
  const m = Math.max(0, Math.round(Number(minutes)));
  if (m === 0) return '< 1m';
  if (m < 60) return `${m}m`;
  const days = Math.floor(m / 1440);
  const hours = Math.floor((m % 1440) / 60);
  const remMins = m % 60;
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

export function formatHours(minutes?: number | null): string {
  if (minutes === null || minutes === undefined || Number.isNaN(Number(minutes))) {
    return '—';
  }
  const hours = Number(minutes) / 60;
  if (hours < 1) return `${Math.round(Number(minutes))} min`;
  if (hours >= 48) return `${(hours / 24).toFixed(1)} days`;
  return `${hours.toFixed(1)} hrs`;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getReqOpenedAt(r: MaintenanceRequisition): string | null {
  return r.opened_at || r.created_at || null;
}

export function getReqRepairMinutes(r: MaintenanceRequisition): number | null {
  if (r.repair_time_minutes !== null && r.repair_time_minutes !== undefined) {
    return Number(r.repair_time_minutes);
  }
  if (r.status === 'Completed' && r.completed_at) {
    return diffMinutes(r.in_progress_at || getReqOpenedAt(r), r.completed_at);
  }
  return null;
}

export function getReqResponseMinutes(r: MaintenanceRequisition): number | null {
  if (r.response_time_minutes !== null && r.response_time_minutes !== undefined) {
    return Number(r.response_time_minutes);
  }
  return diffMinutes(getReqOpenedAt(r), r.in_progress_at);
}

export function getReqDowntimeMinutes(r: MaintenanceRequisition): number | null {
  if (r.total_downtime_minutes !== null && r.total_downtime_minutes !== undefined) {
    return Number(r.total_downtime_minutes);
  }
  if (r.status === 'Completed' && r.completed_at) {
    return diffMinutes(getReqOpenedAt(r), r.completed_at);
  }
  return null;
}

export interface ReliabilitySummary {
  totalWos: number;
  completedWos: number;
  openWos: number;
  inProgressWos: number;
  failureCount: number;
  preventiveCount: number;
  avgResponseMinutes: number | null;
  mttrMinutes: number | null; // Mean Time To Repair
  mttfMinutes: number | null; // Mean Time To Failure (uptime between recovery & next failure)
  mtbfMinutes: number | null; // Mean Time Between Failures (MTTF + MTTR or open->open)
  totalDowntimeMinutes: number;
  availabilityPct: number | null;
}

function avg(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/**
 * Computes reliability KPIs (MTTR, MTTF, MTBF, Response Time, Availability)
 * from a list of maintenance requisitions.
 * - Repair Time (MTTR): average active repair duration across completed failure WOs (or all completed WOs if none are breakdowns)
 * - MTTF: average operating uptime between previous failure completion and next failure report on the same asset
 * - MTBF: average time between consecutive failures (opened_at[i] - opened_at[i-1]) on the same asset
 */
export function computeReliabilityMetrics(
  records: MaintenanceRequisition[]
): ReliabilitySummary {
  const completed = records.filter((r) => r.status === 'Completed');
  const openWos = records.filter((r) => r.status === 'Open').length;
  const inProgressWos = records.filter(
    (r) => r.status === 'In Progress' || r.status === 'Pending Parts' || r.status === 'Proceed to Vendor'
  ).length;
  const failures = completed.filter((r) => isFailureType(r.maintenance_type));
  const preventiveCount = completed.filter((r) => r.maintenance_type === 'Preventive').length;

  const responseVals = records
    .map(getReqResponseMinutes)
    .filter((v): v is number => v !== null && v >= 0);

  const repairSource = failures.length > 0 ? failures : completed;
  const repairVals = repairSource
    .map(getReqRepairMinutes)
    .filter((v): v is number => v !== null && v >= 0);

  const downtimeVals = repairSource
    .map(getReqDowntimeMinutes)
    .filter((v): v is number => v !== null && v >= 0);

  // Group completed failures by asset_id to compute true inter-failure intervals
  const byAsset = new Map<string, MaintenanceRequisition[]>();
  for (const r of failures) {
    const key = r.asset_id || `eq:${r.equipment_name.toLowerCase().trim()}`;
    const list = byAsset.get(key) || [];
    list.push(r);
    byAsset.set(key, list);
  }

  const mttfIntervals: number[] = [];
  const mtbfIntervals: number[] = [];

  for (const list of byAsset.values()) {
    const sorted = [...list].sort((a, b) => {
      const ta = new Date(getReqOpenedAt(a) || 0).getTime();
      const tb = new Date(getReqOpenedAt(b) || 0).getTime();
      return ta - tb;
    });
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const prevOpen = getReqOpenedAt(prev);
      const prevDone = prev.completed_at || prevOpen;
      const currOpen = getReqOpenedAt(curr);

      const uptime = diffMinutes(prevDone, currOpen);
      const between = diffMinutes(prevOpen, currOpen);
      if (uptime !== null) mttfIntervals.push(uptime);
      if (between !== null) mtbfIntervals.push(between);
    }
  }

  const mttrMinutes = avg(repairVals);
  const mttfMinutes = avg(mttfIntervals);
  const mtbfMinutes = avg(mtbfIntervals) ?? (mttfMinutes !== null && mttrMinutes !== null ? mttfMinutes + mttrMinutes : null);
  const availabilityPct =
    mttfMinutes !== null && mttrMinutes !== null && mttfMinutes + mttrMinutes > 0
      ? (mttfMinutes / (mttfMinutes + mttrMinutes)) * 100
      : null;

  return {
    totalWos: records.length,
    completedWos: completed.length,
    openWos,
    inProgressWos,
    failureCount: failures.length,
    preventiveCount,
    avgResponseMinutes: avg(responseVals),
    mttrMinutes,
    mttfMinutes,
    mtbfMinutes,
    totalDowntimeMinutes: downtimeVals.reduce((a, b) => a + b, 0),
    availabilityPct,
  };
}

export interface AssetReliabilityRow {
  assetId: string;
  assetNo: string;
  assetName: string;
  metrics: ReliabilitySummary;
}

export function computePerAssetReliability(
  records: MaintenanceRequisition[],
  assets: Asset[]
): AssetReliabilityRow[] {
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const grouped = new Map<string, MaintenanceRequisition[]>();

  for (const r of records) {
    if (!r.asset_id) continue;
    const arr = grouped.get(r.asset_id) || [];
    arr.push(r);
    grouped.set(r.asset_id, arr);
  }

  const rows: AssetReliabilityRow[] = [];
  for (const [assetId, list] of grouped.entries()) {
    const asset = assetMap.get(assetId);
    rows.push({
      assetId,
      assetNo: asset?.asset_no || '—',
      assetName: asset?.name || list[0]?.equipment_name || 'Unknown',
      metrics: computeReliabilityMetrics(list),
    });
  }

  return rows.sort((a, b) => b.metrics.failureCount - a.metrics.failureCount || b.metrics.totalDowntimeMinutes - a.metrics.totalDowntimeMinutes);
}

export interface TechEfficiencyRow {
  name: string;
  assignedCount: number;
  completedCount: number;
  avgRepairMinutes: number | null;
  avgResponseMinutes: number | null;
}

export function computeTechEfficiency(
  records: MaintenanceRequisition[]
): TechEfficiencyRow[] {
  const map = new Map<string, MaintenanceRequisition[]>();
  for (const r of records) {
    const techs = r.assigned_technicians?.length
      ? r.assigned_technicians
      : r.completed_by_name
        ? [r.completed_by_name]
        : [];
    for (const t of techs) {
      const clean = t.trim();
      if (!clean) continue;
      const arr = map.get(clean) || [];
      arr.push(r);
      map.set(clean, arr);
    }
  }

  const rows: TechEfficiencyRow[] = [];
  for (const [name, list] of map.entries()) {
    const completed = list.filter((r) => r.status === 'Completed');
    const repairVals = completed
      .map(getReqRepairMinutes)
      .filter((v): v is number => v !== null && v >= 0);
    const respVals = list
      .map(getReqResponseMinutes)
      .filter((v): v is number => v !== null && v >= 0);
    rows.push({
      name,
      assignedCount: list.length,
      completedCount: completed.length,
      avgRepairMinutes: avg(repairVals),
      avgResponseMinutes: avg(respVals),
    });
  }

  return rows.sort((a, b) => b.completedCount - a.completedCount || b.assignedCount - a.assignedCount);
}
