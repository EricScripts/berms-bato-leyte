import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, Search, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api/client';
import { WORKFLOW_STATUSES } from '../types';
import { AcceptanceBadge, PriorityBadge, StatusBadge, formatManilaDate } from '../components/Badges';

interface TrackResponse {
  incident: {
    id: number;
    referenceNumber: string;
    categoryName: string;
    categoryColor: string;
    barangayName: string;
    locationDetails: string;
    description: string;
    affectedCount: number;
    priority: string;
    currentStatus: string;
    reportedAt: string;
    dispatchedAt: string | null;
    arrivedAt: string | null;
    resolvedAt: string | null;
    closedAt: string | null;
  };
  assignments: Array<{
    id: number;
    agency_code: string;
    agency_short_name: string;
    assignment_type: string;
    acceptance_status: string;
    assigned_at: string;
    responded_at: string | null;
  }>;
  history: Array<{
    id: number;
    status: string;
    remarks: string | null;
    actions_taken: string | null;
    department_name: string | null;
    created_at: string;
  }>;
}

export function TrackReportPage() {
  const [searchParams] = useSearchParams();
  const [referenceNumber, setReferenceNumber] = useState(searchParams.get('ref') || '');
  const [trackingPin, setTrackingPin] = useState(searchParams.get('pin') || '');
  const [phoneLast4, setPhoneLast4] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<TrackResponse | null>(null);

  const runTrack = async (ref: string, pin: string, last4: string) => {
    if (!ref.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<TrackResponse>('/api/public/incidents/track', {
        method: 'POST',
        body: JSON.stringify({
          referenceNumber: ref.trim(),
          trackingPin: pin.trim() || undefined,
          phoneLast4: last4.trim() || undefined,
        }),
      });
      setData(res);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'Unable to locate incident.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const ref = searchParams.get('ref');
    const pin = searchParams.get('pin');
    if (ref && pin) {
      runTrack(ref, pin, '');
    }
  }, [searchParams]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runTrack(referenceNumber, trackingPin, phoneLast4);
  };

  const currentIdx = data
    ? WORKFLOW_STATUSES.indexOf(data.incident.currentStatus as (typeof WORKFLOW_STATUSES)[number])
    : -1;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 pb-24">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold text-[#0F294A] sm:text-3xl">Track Emergency Report</h1>
        <p className="text-sm text-slate-600">
          Enter your Incident Reference Number and either your 6-digit Tracking PIN or the last 4 digits of your contact
          number.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-12"
      >
        <div className="sm:col-span-5">
          <label className="block text-xs font-bold text-slate-700">Incident Reference Number *</label>
          <input
            required
            type="text"
            value={referenceNumber}
            onChange={(e) => setReferenceNumber(e.target.value)}
            placeholder="e.g., BERMS-202611-0001-ABCD"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm uppercase"
          />
        </div>
        <div className="sm:col-span-3">
          <label className="block text-xs font-bold text-slate-700">6-Digit Tracking PIN</label>
          <input
            type="text"
            value={trackingPin}
            onChange={(e) => setTrackingPin(e.target.value)}
            placeholder="e.g., 482910"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-bold text-slate-700">Or Phone Last 4</label>
          <input
            type="text"
            maxLength={4}
            value={phoneLast4}
            onChange={(e) => setPhoneLast4(e.target.value)}
            placeholder="1234"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm"
          />
        </div>
        <div className="flex items-end sm:col-span-2">
          <button
            disabled={loading}
            type="submit"
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F294A] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#173a66]"
          >
            <Search className="h-4 w-4" />
            {loading ? 'Checking...' : 'Track'}
          </button>
        </div>
      </form>

      {error && (
        <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>
      )}

      {data && (
        <div className="mt-6 space-y-6">
          {/* Summary */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-lg font-extrabold text-[#0F294A]">{data.incident.referenceNumber}</p>
                <p className="text-sm font-semibold text-slate-800">
                  {data.incident.categoryName} • Brgy. {data.incident.barangayName} ({data.incident.locationDetails})
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Submitted: {formatManilaDate(data.incident.reportedAt)} • Affected: {data.incident.affectedCount}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <PriorityBadge priority={data.incident.priority} />
                <StatusBadge status={data.incident.currentStatus} />
              </div>
            </div>

            <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{data.incident.description}</p>

            {/* 9-step Workflow Progress */}
            <div className="mt-5">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Response Progress</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-9">
                {WORKFLOW_STATUSES.map((step, idx) => {
                  const done = idx <= currentIdx;
                  return (
                    <div
                      key={step}
                      className={`rounded-lg border p-2 text-center text-[10px] font-semibold ${
                        done
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-400'
                      }`}
                    >
                      <CheckCircle2
                        className={`mx-auto mb-1 h-4 w-4 ${done ? 'text-emerald-600' : 'text-slate-300'}`}
                      />
                      {step}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Assigned Agencies */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#0F294A]">
              <ShieldCheck className="h-4 w-4" /> Assigned Response Departments
            </h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {data.assignments.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs">
                  <div>
                    <p className="font-bold text-slate-900">{a.agency_short_name}</p>
                    <p className="text-slate-500">Assigned: {formatManilaDate(a.assigned_at)}</p>
                  </div>
                  <AcceptanceBadge status={a.acceptance_status} />
                </div>
              ))}
            </div>
          </div>

          {/* Chronological Timeline */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#0F294A]">
              <Clock className="h-4 w-4" /> Status History
            </h2>
            <ol className="mt-4 space-y-4 border-l-2 border-slate-200 pl-4">
              {data.history.map((h) => (
                <li key={h.id} className="relative text-xs">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-[#0F294A]" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {h.status} {h.department_name ? `(${h.department_name})` : ''}
                    </span>
                    <span className="text-slate-500">{formatManilaDate(h.created_at)}</span>
                  </div>
                  {h.actions_taken && <p className="mt-0.5 font-medium text-slate-700">{h.actions_taken}</p>}
                  {h.remarks && <p className="mt-0.5 text-slate-600">{h.remarks}</p>}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
