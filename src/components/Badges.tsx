import React from 'react';

export function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    'Report Submitted': 'bg-red-100 text-red-800 border-red-200',
    'Under Verification': 'bg-amber-100 text-amber-900 border-amber-200',
    'Assigned to Department': 'bg-orange-100 text-orange-900 border-orange-200',
    'Responder Accepted': 'bg-blue-100 text-blue-900 border-blue-200',
    'Responder Dispatched': 'bg-indigo-100 text-indigo-900 border-indigo-200',
    'Responder On Site': 'bg-purple-100 text-purple-900 border-purple-200',
    'Assistance in Progress': 'bg-cyan-100 text-cyan-900 border-cyan-200',
    Resolved: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    Closed: 'bg-slate-200 text-slate-800 border-slate-300',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        styles[status] || 'bg-slate-100 text-slate-800 border-slate-200'
      }`}
    >
      {status}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  const styles: Record<string, string> = {
    critical: 'bg-red-600 text-white',
    high: 'bg-orange-500 text-white',
    medium: 'bg-amber-400 text-slate-950',
    low: 'bg-slate-500 text-white',
  };
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
        styles[priority] || 'bg-slate-500 text-white'
      }`}
    >
      {priority}
    </span>
  );
}

export function AcceptanceBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: 'bg-amber-50 text-amber-800 border-amber-300',
    accepted: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    declined: 'bg-red-50 text-red-800 border-red-300',
    reassigned: 'bg-slate-100 text-slate-600 border-slate-300',
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold capitalize ${
        styles[status] || 'bg-slate-50 text-slate-700 border-slate-200'
      }`}
    >
      {status}
    </span>
  );
}

export function formatManilaDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}
