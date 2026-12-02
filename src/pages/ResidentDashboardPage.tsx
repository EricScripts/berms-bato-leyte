import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BellRing, Clock, Eye, PhoneCall, RefreshCw } from 'lucide-react';
import { apiRequest, getStoredToken } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { IncidentSummary } from '../types';
import { PriorityBadge, StatusBadge, formatManilaDate } from '../components/Badges';
import { IncidentDetailModal } from '../components/IncidentDetailModal';

interface DashboardPayload {
  kpis: {
    totalReports: number;
    activeEmergencies: number;
    pendingReports: number;
    dispatchedCount: number;
    resolvedCount: number;
  };
  incidents: IncidentSummary[];
}

export function ResidentDashboardPage() {
  const { user, bootstrap } = useAuth();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedIncidentId, setSelectedIncidentId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<DashboardPayload>('/api/incidents/dashboard');
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const token = getStoredToken();
    const url = token ? `/api/notifications/stream?token=${encodeURIComponent(token)}` : '/api/notifications/stream';
    const es = new EventSource(url, { withCredentials: true });
    es.addEventListener('incident_updated', () => load());
    return () => es.close();
  }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-7 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F294A]">Resident Dashboard</h1>
          <p className="text-sm text-slate-600">
            Welcome, <span className="font-semibold text-slate-900">{user?.fullName}</span>. Monitor your submitted
            emergency reports and municipal safety advisories.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/report"
            className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-extrabold text-white shadow hover:bg-red-700"
          >
            <AlertTriangle className="h-4 w-4" /> Report Emergency
          </Link>
          <Link
            to="/hotlines"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-[#0F294A] hover:bg-slate-50"
          >
            <PhoneCall className="h-4 w-4 text-red-600" /> Hotlines
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">My Total Reports</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0F294A]">{data?.kpis.totalReports ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Active / Ongoing</p>
          <p className="mt-1 text-2xl font-extrabold text-red-600">{data?.kpis.activeEmergencies ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Dispatched</p>
          <p className="mt-1 text-2xl font-extrabold text-blue-700">{data?.kpis.dispatchedCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Resolved</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700">{data?.kpis.resolvedCount ?? 0}</p>
        </div>
      </div>

      {/* My Reports */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-[#0F294A]">
            <Clock className="h-4 w-4" /> My Submitted Emergency Reports
          </h2>
          <button
            onClick={load}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        {loading ? (
          <p className="p-6 text-center text-sm text-slate-500">Loading your reports...</p>
        ) : !data || data.incidents.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-600">You have not submitted any emergency reports yet.</p>
            <Link
              to="/report"
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white"
            >
              Submit Emergency Report
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.incidents.map((inc) => (
              <div key={inc.id} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-slate-50">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-extrabold text-[#0F294A]">{inc.reference_number}</span>
                    <PriorityBadge priority={inc.priority} />
                    <StatusBadge status={inc.current_status} />
                  </div>
                  <p className="text-sm font-semibold text-slate-800">
                    {inc.category_name} — Brgy. {inc.barangay_name} ({inc.location_details})
                  </p>
                  <p className="text-xs text-slate-500">
                    Reported: {formatManilaDate(inc.reported_at)} • Assigned:{' '}
                    {inc.assignments.map((a) => `${a.agency_short_name} (${a.acceptance_status})`).join(', ') || 'Pending'}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedIncidentId(inc.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#163a66]"
                >
                  <Eye className="h-3.5 w-3.5" /> View Timeline
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Announcements */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-[#0F294A]">
          <BellRing className="h-4 w-4 text-red-600" /> Safety Announcements
        </h2>
        <div className="mt-3 space-y-2.5">
          {(bootstrap?.announcements || []).map((a) => (
            <div key={a.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-sm">
              <p className="font-bold text-slate-900">{a.title}</p>
              <p className="mt-1 text-xs text-slate-600">{a.content}</p>
            </div>
          ))}
        </div>
      </div>

      <IncidentDetailModal
        incidentId={selectedIncidentId}
        onClose={() => setSelectedIncidentId(null)}
        onUpdated={load}
      />
    </div>
  );
}
