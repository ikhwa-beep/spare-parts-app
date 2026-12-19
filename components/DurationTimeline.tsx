'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, PlayCircle, Wrench } from 'lucide-react';
import { StatusLog } from '@/lib/types';
import { diffMinutes, formatDateTime, formatDuration } from '@/lib/metrics';

interface DurationTimelineProps {
  status: string;
  openedAt?: string | null;
  inProgressAt?: string | null;
  completedAt?: string | null;
  logs?: StatusLog[];
}

export default function DurationTimeline({
  status,
  openedAt,
  inProgressAt,
  completedAt,
  logs = [],
}: DurationTimelineProps) {
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());

  useEffect(() => {
    if (status === 'Completed') return;
    const timer = setInterval(() => {
      setNowIso(new Date().toISOString());
    }, 30000);
    return () => clearInterval(timer);
  }, [status]);

  const responseMins = inProgressAt
    ? diffMinutes(openedAt, inProgressAt)
    : status === 'Open'
      ? diffMinutes(openedAt, nowIso)
      : null;

  const repairMins = completedAt
    ? diffMinutes(inProgressAt || openedAt, completedAt)
    : inProgressAt
      ? diffMinutes(inProgressAt, nowIso)
      : null;

  const totalMins = completedAt
    ? diffMinutes(openedAt, completedAt)
    : diffMinutes(openedAt, nowIso);

  const steps = [
    {
      key: 'open',
      label: 'Opened',
      time: openedAt,
      done: Boolean(openedAt),
      active: status === 'Open',
      icon: Clock,
    },
    {
      key: 'in_progress',
      label: 'In Progress',
      time: inProgressAt,
      done: Boolean(inProgressAt || status === 'Completed'),
      active: status === 'In Progress' || status === 'Pending Parts' || status === 'Proceed to Vendor',
      icon: PlayCircle,
    },
    {
      key: 'completed',
      label: 'Completed',
      time: completedAt,
      done: status === 'Completed',
      active: status === 'Completed',
      icon: CheckCircle2,
    },
  ];

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600 flex items-center gap-1.5">
          <Wrench className="w-3.5 h-3.5" /> Task Duration Tracking
        </div>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <span className="px-2 py-0.5 rounded-full bg-white border text-slate-700">
            Response: <b>{formatDuration(responseMins)}</b>
          </span>
          <span className="px-2 py-0.5 rounded-full bg-white border text-slate-700">
            Repair (MTTR): <b>{formatDuration(repairMins)}</b>
          </span>
          <span
            className={`px-2 py-0.5 rounded-full border font-semibold ${
              status === 'Completed'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            Total {status === 'Completed' ? 'Duration' : 'Elapsed'}: {formatDuration(totalMins)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {steps.map((s) => {
          const Icon = s.icon;
          return (
            <div
              key={s.key}
              className={`rounded-lg border p-2.5 flex items-start gap-2 ${
                s.active
                  ? 'bg-blue-50 border-blue-300'
                  : s.done
                    ? 'bg-white border-emerald-200'
                    : 'bg-white/60 border-slate-200 opacity-70'
              }`}
            >
              <Icon
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  s.done
                    ? 'text-emerald-600'
                    : s.active
                      ? 'text-blue-600'
                      : 'text-slate-400'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800">{s.label}</div>
                <div className="text-[11px] text-slate-500 truncate">{formatDateTime(s.time)}</div>
              </div>
            </div>
          );
        })}
      </div>

      {logs.length > 0 && (
        <details className="text-[11px] text-slate-600">
          <summary className="cursor-pointer font-medium hover:text-slate-900">
            View Status History ({logs.length} events)
          </summary>
          <div className="mt-2 space-y-1 max-h-36 overflow-y-auto pr-1">
            {logs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap justify-between gap-2 bg-white border rounded px-2.5 py-1.5"
              >
                <div>
                  <span className="font-semibold text-slate-800">
                    {log.from_status ? `${log.from_status} → ` : ''}
                    {log.to_status}
                  </span>
                  {log.changed_by_name && (
                    <span className="text-slate-500"> · {log.changed_by_name}</span>
                  )}
                  {log.note && <span className="text-slate-400"> ({log.note})</span>}
                </div>
                <span className="font-mono text-slate-500">{formatDateTime(log.changed_at)}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
