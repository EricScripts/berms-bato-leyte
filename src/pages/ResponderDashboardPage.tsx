import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, MapPin, RefreshCw, ShieldAlert } from 'lucide-react';
import { apiRequest, getStoredToken } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { IncidentSummary } from '../types';
import { AcceptanceBadge, PriorityBadge, StatusBadge, formatManilaDate } from '../components/Badges';
import { IncidentMap } from '../components/IncidentMap';
import { IncidentDetailModal } from '../components/IncidentDetailModal';

interface ResponderDashboardPayload {
  kpis: {
    totalReports: number;
    activeEmergencies: number;
    pendingReports: number;
    dispatchedCount: number;
    resolvedCount: number;
    avgDispatchMinutes: number | null;
    avgResolutionMinutes: number | null;
  };
  incidents: IncidentSummary[];
}

export function ResponderDashboardPage() {
  const { user, refreshUser, bootstrap } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState<ResponderDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedIncidentId, setSelectedIncidentId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('active');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [availability, setAvailability] = useState(user?.availabilityStatus || 'available');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ResponderDashboardPayload>('/api/incidents/dashboard');
      setData(res);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Unable to load responder queue',
        message: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
    const token = getStoredToken();
    const url = token ? `/api/notifications/stream?token=${encodeURIComponent(token)}` : '/api/notifications/stream';
    const es = new EventSource(url, { withCredentials: true });
    es.addEventListener('incident_created', () => load());
    es.addEventListener('incident_updated', () => load());
    return () => es.close();
  }, [load]);

  const updateAvailability = async (next: string) => {
    setAvailability(next);
    try {
      await apiRequest('/api/auth/responder-availability', {
        method: 'PATCH',
        body: JSON.stringify({ availabilityStatus: next }),
      });
      await refreshUser();
      showToast({ type: 'success', title: `Availability set to ${next.replace('_', ' ')}` });
    } catch {
      showToast({ type: 'error', title: 'Failed to update availability' });
    }
  };

  const quickAccept = async (incidentId: number) => {
    try {
      await apiRequest(`/api/incidents/${incidentId}/accept`, {
        method: 'POST',
        body: JSON.stringify({ agencyId: user?.agencyId }),
      });
      showToast({ type: 'success', title: 'Incident accepted' });
      await load();
    } catch (err) {
      showToast({ type: 'error', title: 'Accept failed', message: err instanceof Error ? err.message : undefined });
    }
  };

  const filteredIncidents = useMemo(() => {
    const list = data?.incidents || [];
    return list.filter((inc) => {
      if (categoryFilter && String(inc.category_id) !== categoryFilter) return false;
      const isDone = inc.current_status === 'Resolved' || inc.current_status === 'Closed';
      if (statusFilter === 'active' && isDone) return false;
      if (statusFilter === 'resolved' && !isDone) return false;
      if (statusFilter === 'pending_accept') {
        const mine = inc.assignments.find((a) => a.agency_id === user?.agencyId);
        if (!mine || mine.acceptance_status !== 'pending') return false;
      }
      return true;
    });
  }, [data, statusFilter, categoryFilter, user?.agencyId]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-7 pb-24">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-[#0F294A] px-2.5 py-1 text-xs font-extrabold text-white">
              {user?.agencyCode || 'AGENCY'}
            </span>
            <h1 className="text-xl font-extrabold text-[#0F294A] sm:text-2xl">
              {user?.agencyShortName || 'Responder'} Dispatch Dashboard
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Officer: <strong>{user?.fullName}</strong> • Real-time emergency incident queue for your agency
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500">My Unit Status</label>
            <select
              value={availability}
              onChange={(e) => updateAvailability(e.target.value)}
              className="mt-0.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <option value="available">Available</option>
              <option value="on_duty">On Duty</option>
              <option value="dispatched">Dispatched</option>
              <option value="off_duty">Off Duty</option>
            </select>
          </div>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Assigned to Agency</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0F294A]">{data?.kpis.totalReports ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Active Incidents</p>
          <p className="mt-1 text-2xl font-extrabold text-red-600">{data?.kpis.activeEmergencies ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Awaiting Confirmation</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-600">{data?.kpis.pendingReports ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Dispatched / On Site</p>
          <p className="mt-1 text-2xl font-extrabold text-indigo-700">{data?.kpis.dispatchedCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Avg Dispatch Time</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700">
            {data?.kpis.avgDispatchMinutes !== null && data?.kpis.avgDispatchMinutes !== undefined
              ? `${data.kpis.avgDispatchMinutes}m`
              : '—'}
          </p>
        </div>
      </div>

      {/* Map + Incident Queue */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[#0F294A]">
              <ShieldAlert className="h-5 w-5 text-red-600" /> Department Incident Queue
            </h2>
            <div className="flex flex-wrap gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="active">Active Only</option>
                <option value="pending_accept">Pending My Acceptance</option>
                <option value="resolved">Resolved / Closed</option>
                <option value="all">All Assigned</option>
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="">All Categories</option>
                {(bootstrap?.categories || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm">
            {loading ? (
              <p className="p-8 text-center text-sm text-slate-500">Loading incidents...</p>
            ) : filteredIncidents.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">No incidents match the current filter.</p>
            ) : (
              filteredIncidents.map((inc) => {
                const myAssign = inc.assignments.find((a) => a.agency_id === user?.agencyId);
                return (
                  <div key={inc.id} className="p-4 hover:bg-slate-50">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-extrabold text-[#0F294A]">
                            {inc.reference_number}
                          </span>
                          <PriorityBadge priority={inc.priority} />
                          <StatusBadge status={inc.current_status} />
                          {myAssign && <AcceptanceBadge status={myAssign.acceptance_status} />}
                        </div>
                        <p className="text-sm font-bold text-slate-900">
                          {inc.category_name} — Brgy. {inc.barangay_name}
                        </p>
                        <p className="text-xs text-slate-600">{inc.location_details}</p>
                        <p className="text-[11px] text-slate-400">Reported: {formatManilaDate(inc.reported_at)}</p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {myAssign?.acceptance_status === 'pending' && (
                          <button
                            onClick={() => quickAccept(inc.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Accept
                          </button>
                        )}
                        <button
                          onClick={() => setSelectedIncidentId(inc.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#173a66]"
                        >
                          <Eye className="h-3.5 w-3.5" /> Manage
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Interactive Map */}
        <div className="space-y-3 lg:col-span-5">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-[#0F294A]">
            <MapPin className="h-5 w-5 text-red-600" /> Bato, Leyte Incident Map
          </h2>
          <IncidentMap
            incidents={filteredIncidents}
            onSelectIncident={(id) => setSelectedIncidentId(id)}
            heightClass="h-[460px]"
          />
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
