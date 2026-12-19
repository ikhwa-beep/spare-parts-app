'use client';

import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  CheckCircle2,
  TrendingUp,
  Wrench,
  AlertTriangle,
} from 'lucide-react';
import {
  Asset,
  Line,
  MAINT_TYPES,
  MaintenanceRequisition,
  Plant,
} from '@/lib/types';
import {
  computePerAssetReliability,
  computeReliabilityMetrics,
  computeTechEfficiency,
  formatDuration,
  formatHours,
} from '@/lib/metrics';

interface PerformanceDashboardProps {
  requisitions: MaintenanceRequisition[];
  assets: Asset[];
  lines: Line[];
  plants: Plant[];
}

export default function PerformanceDashboard({
  requisitions,
  assets,
  lines,
  plants,
}: PerformanceDashboardProps) {
  const [plantFilter, setPlantFilter] = useState('ALL');
  const [assetFilter, setAssetFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const filteredReqs = useMemo(() => {
    const lineIdsForPlant =
      plantFilter === 'ALL'
        ? null
        : new Set(lines.filter((l) => l.plant_id === plantFilter).map((l) => l.id));
    const assetIdsForPlant = lineIdsForPlant
      ? new Set(assets.filter((a) => lineIdsForPlant.has(a.line_id)).map((a) => a.id))
      : null;

    return requisitions.filter((r) => {
      if (assetFilter !== 'ALL' && r.asset_id !== assetFilter) return false;
      if (assetIdsForPlant && (!r.asset_id || !assetIdsForPlant.has(r.asset_id))) return false;
      if (typeFilter !== 'ALL' && r.maintenance_type !== typeFilter) return false;
      if (dateFrom && r.req_date < dateFrom) return false;
      if (dateTo && r.req_date > dateTo) return false;
      return true;
    });
  }, [requisitions, assets, lines, plantFilter, assetFilter, typeFilter, dateFrom, dateTo]);

  const summary = useMemo(() => computeReliabilityMetrics(filteredReqs), [filteredReqs]);
  const perAsset = useMemo(
    () => computePerAssetReliability(filteredReqs, assets),
    [filteredReqs, assets]
  );
  const perTech = useMemo(() => computeTechEfficiency(filteredReqs), [filteredReqs]);

  const totalTyped = summary.failureCount + summary.preventiveCount;
  const pmPct = totalTyped > 0 ? Math.round((summary.preventiveCount / totalTyped) * 100) : 0;
  const bmPct = totalTyped > 0 ? 100 - pmPct : 0;

  return (
    <div className="space-y-5">
      {/* Filters */}
      <div className="bg-white p-4 rounded-xl border flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Plant</label>
          <select
            value={plantFilter}
            onChange={(e) => {
              setPlantFilter(e.target.value);
              setAssetFilter('ALL');
            }}
            className="px-3 py-2 border rounded-lg text-xs bg-white"
          >
            <option value="ALL">All Plants</option>
            {plants.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Asset</label>
          <select
            value={assetFilter}
            onChange={(e) => setAssetFilter(e.target.value)}
            className="px-3 py-2 border rounded-lg text-xs bg-white max-w-[220px]"
          >
            <option value="ALL">All Assets</option>
            {assets.map((a) => (
              <option key={a.id} value={a.id}>{a.asset_no} — {a.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Maintenance Type</label>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 border rounded-lg text-xs bg-white"
          >
            <option value="ALL">All Types</option>
            {MAINT_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">From</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-3 py-1.5 border rounded-lg text-xs bg-white"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">To</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="px-3 py-1.5 border rounded-lg text-xs bg-white"
          />
        </div>

        {(plantFilter !== 'ALL' || assetFilter !== 'ALL' || typeFilter !== 'ALL' || dateFrom || dateTo) && (
          <button
            type="button"
            onClick={() => {
              setPlantFilter('ALL');
              setAssetFilter('ALL');
              setTypeFilter('ALL');
              setDateFrom('');
              setDateTo('');
            }}
            className="px-3 py-2 border rounded-lg text-xs font-medium hover:bg-slate-50"
          >
            Reset
          </button>
        )}
      </div>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold">Avg Repair Time (MTTR)</span>
            <Wrench className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {formatDuration(summary.mttrMinutes)}
          </div>
          <p className="text-[11px] text-slate-400">
            In Progress → Completed ({formatHours(summary.mttrMinutes)})
          </p>
        </div>

        <div className="bg-white rounded-2xl border p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold">MTTF (Operating Uptime)</span>
            <Activity className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {summary.mttfMinutes !== null ? formatHours(summary.mttfMinutes) : 'N/A'}
          </div>
          <p className="text-[11px] text-slate-400">
            {summary.mttfMinutes !== null
              ? 'Avg uptime before next failure'
              : 'Needs ≥ 2 completed failures per asset'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold">MTBF (Between Failures)</span>
            <TrendingUp className="w-4 h-4 text-purple-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {summary.mtbfMinutes !== null ? formatHours(summary.mtbfMinutes) : 'N/A'}
          </div>
          <p className="text-[11px] text-slate-400">
            {summary.mtbfMinutes !== null
              ? 'Avg time between failure events (MTTF+MTTR)'
              : 'Needs ≥ 2 completed failures per asset'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold">Avg Response Time</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {formatDuration(summary.avgResponseMinutes)}
          </div>
          <p className="text-[11px] text-slate-400">
            Open → In Progress acknowledgement
          </p>
        </div>
      </div>

      {/* Secondary Row: Completion & Strategy Effectiveness */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Work Order Summary
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="bg-slate-50 rounded-lg p-2.5">
              <div className="text-slate-500">Total Requests</div>
              <div className="text-lg font-bold">{summary.totalWos}</div>
            </div>
            <div className="bg-emerald-50 rounded-lg p-2.5">
              <div className="text-emerald-700">Completed</div>
              <div className="text-lg font-bold text-emerald-900">{summary.completedWos}</div>
            </div>
            <div className="bg-amber-50 rounded-lg p-2.5">
              <div className="text-amber-700">Open</div>
              <div className="text-lg font-bold text-amber-900">{summary.openWos}</div>
            </div>
            <div className="bg-blue-50 rounded-lg p-2.5">
              <div className="text-blue-700">In Progress / Hold</div>
              <div className="text-lg font-bold text-blue-900">{summary.inProgressWos}</div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border p-4 space-y-3 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <BarChart3 className="w-4 h-4 text-slate-700" /> Maintenance Strategy Effectiveness
            </div>
            <div className="text-xs font-semibold text-slate-600">
              Availability:{' '}
              <span className="text-slate-900">
                {summary.availabilityPct !== null ? `${summary.availabilityPct.toFixed(2)}%` : 'N/A'}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-slate-600">
              <span>Preventive ({summary.preventiveCount} WOs · {pmPct}%)</span>
              <span>Breakdown / Corrective ({summary.failureCount} WOs · {bmPct}%)</span>
            </div>
            <div className="w-full h-4 rounded-full bg-slate-100 overflow-hidden flex">
              <div
                className="bg-emerald-500 h-full transition-all"
                style={{ width: `${pmPct}%` }}
              />
              <div
                className="bg-rose-500 h-full transition-all"
                style={{ width: `${bmPct}%` }}
              />
            </div>
          </div>

          <div className="text-[11px] text-slate-500 flex flex-wrap gap-4 pt-1">
            <span>
              Total Failure Downtime: <b className="text-slate-800">{formatDuration(summary.totalDowntimeMinutes)}</b>
            </span>
            <span className="inline-flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              Formulas: MTTR = Avg(Repair Time), MTTF = Avg(Uptime before failure), MTBF = Avg(Time between failures).
            </span>
          </div>
        </div>
      </div>

      {/* Per-Asset Reliability Table */}
      <div className="bg-white rounded-2xl border overflow-hidden">
        <div className="p-4 border-b">
          <h3 className="font-bold text-sm text-slate-900">Per-Asset Reliability Breakdown</h3>
          <p className="text-xs text-slate-500">Identify equipment with frequent breakdowns or long repair times.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b text-[11px] uppercase text-slate-500">
              <tr>
                <th className="p-3">Asset</th>
                <th className="p-3 text-center">Completed</th>
                <th className="p-3 text-center">Failures</th>
                <th className="p-3 text-center">Avg Repair (MTTR)</th>
                <th className="p-3 text-center">MTTF</th>
                <th className="p-3 text-center">MTBF</th>
                <th className="p-3 text-center">Downtime</th>
                <th className="p-3 text-center">Availability</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {perAsset.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-400">
                    No asset-linked work orders found for the selected filters.
                  </td>
                </tr>
              ) : (
                perAsset.map((row) => (
                  <tr key={row.assetId} className="hover:bg-slate-50">
                    <td className="p-3">
                      <div className="font-mono font-semibold text-slate-700">{row.assetNo}</div>
                      <div className="text-slate-900">{row.assetName}</div>
                    </td>
                    <td className="p-3 text-center font-semibold">{row.metrics.completedWos}</td>
                    <td className="p-3 text-center">
                      <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold">
                        {row.metrics.failureCount}
                      </span>
                    </td>
                    <td className="p-3 text-center">{formatDuration(row.metrics.mttrMinutes)}</td>
                    <td className="p-3 text-center">{formatHours(row.metrics.mttfMinutes)}</td>
                    <td className="p-3 text-center">{formatHours(row.metrics.mtbfMinutes)}</td>
                    <td className="p-3 text-center">{formatDuration(row.metrics.totalDowntimeMinutes)}</td>
                    <td className="p-3 text-center font-semibold">
                      {row.metrics.availabilityPct !== null
                        ? `${row.metrics.availabilityPct.toFixed(1)}%`
                        : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Technician Efficiency Table */}
      <div className="bg-white rounded-2xl border overflow-hidden">
        <div className="p-4 border-b">
          <h3 className="font-bold text-sm text-slate-900">Technician Efficiency</h3>
          <p className="text-xs text-slate-500">Completed work orders and average turnaround time per technician.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b text-[11px] uppercase text-slate-500">
              <tr>
                <th className="p-3">Technician</th>
                <th className="p-3 text-center">Assigned WOs</th>
                <th className="p-3 text-center">Completed WOs</th>
                <th className="p-3 text-center">Avg Response Time</th>
                <th className="p-3 text-center">Avg Repair Time (MTTR)</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {perTech.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-400">
                    No technician activity recorded yet.
                  </td>
                </tr>
              ) : (
                perTech.map((t) => (
                  <tr key={t.name} className="hover:bg-slate-50">
                    <td className="p-3 font-medium text-slate-900">{t.name}</td>
                    <td className="p-3 text-center">{t.assignedCount}</td>
                    <td className="p-3 text-center font-semibold text-emerald-700">{t.completedCount}</td>
                    <td className="p-3 text-center">{formatDuration(t.avgResponseMinutes)}</td>
                    <td className="p-3 text-center">{formatDuration(t.avgRepairMinutes)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
