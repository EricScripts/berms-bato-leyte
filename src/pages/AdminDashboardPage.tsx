import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Building2,
  CheckCircle2,
  FileBarChart2,
  MapPin,
  PhoneCall,
  Plus,
  RefreshCw,
  Route,
  Settings,
  Shield,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, getStoredToken } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { IncidentSummary } from '../types';
import { AcceptanceBadge, PriorityBadge, StatusBadge, formatManilaDate } from '../components/Badges';
import { IncidentMap } from '../components/IncidentMap';
import { IncidentDetailModal } from '../components/IncidentDetailModal';

interface AdminDashboardData {
  kpis: {
    totalReports: number;
    activeEmergencies: number;
    pendingReports: number;
    dispatchedCount: number;
    resolvedCount: number;
    avgDispatchMinutes: number | null;
    avgResolutionMinutes: number | null;
  };
  byCategory: Array<{ name: string; color: string; count: number }>;
  byBarangay: Array<{ name: string; count: number }>;
  byPriority: Array<{ priority: string; count: number }>;
  responderWorkload: Array<{
    agency_id: number;
    code: string;
    short_name: string;
    total_responders: number;
    available_responders: number;
    dispatched_responders: number;
    pending_assignments: number;
  }>;
  incidents: IncidentSummary[];
}

type AdminTab = 'monitor' | 'users' | 'agencies' | 'routing' | 'barangays' | 'settings' | 'logs';

export function AdminDashboardPage() {
  const { bootstrap, refreshBootstrap } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AdminTab>('monitor');
  const [dash, setDash] = useState<AdminDashboardData | null>(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState<number | null>(null);

  // Filters
  const [filterCategory, setFilterCategory] = useState('');
  const [filterBarangay, setFilterBarangay] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Admin sub-resources
  const [usersList, setUsersList] = useState<Array<Record<string, unknown>>>([]);
  const [agenciesList, setAgenciesList] = useState<Array<Record<string, unknown>>>([]);
  const [routingData, setRoutingData] = useState<{
    categories: Array<Record<string, unknown>>;
    rules: Array<Record<string, unknown>>;
  } | null>(null);
  const [barangaysList, setBarangaysList] = useState<Array<Record<string, unknown>>>([]);
  const [settingsList, setSettingsList] = useState<Array<{ key: string; value: string; description: string }>>([]);
  const [announcements, setAnnouncements] = useState<Array<Record<string, unknown>>>([]);
  const [callsList, setCallsList] = useState<Array<Record<string, unknown>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);

  // Create responder form
  const [newResp, setNewResp] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    agencyId: '',
    badgeNumber: '',
    positionTitle: '',
  });

  // Agency edit form
  const [editingAgency, setEditingAgency] = useState<Record<string, unknown> | null>(null);

  // New announcement form
  const [newAnn, setNewAnn] = useState({ title: '', content: '', severity: 'advisory', isPublished: true });

  // Manual call log form
  const [manualCall, setManualCall] = useState({
    agencyId: '',
    callerName: '',
    callerPhone: '',
    incidentReference: '',
    notes: '',
  });

  const loadDashboard = useCallback(async () => {
    try {
      const res = await apiRequest<AdminDashboardData>('/api/incidents/dashboard');
      setDash(res);
    } catch (err) {
      showToast({ type: 'error', title: 'Failed to load dashboard', message: err instanceof Error ? err.message : undefined });
    }
  }, [showToast]);

  const loadTabResources = useCallback(async (activeTab: AdminTab) => {
    try {
      if (activeTab === 'users') {
        const res = await apiRequest<{ users: Array<Record<string, unknown>> }>('/api/admin/users');
        setUsersList(res.users);
      } else if (activeTab === 'agencies') {
        const res = await apiRequest<{ agencies: Array<Record<string, unknown>> }>('/api/admin/agencies');
        setAgenciesList(res.agencies);
      } else if (activeTab === 'routing') {
        const res = await apiRequest<{
          categories: Array<Record<string, unknown>>;
          rules: Array<Record<string, unknown>>;
        }>('/api/admin/routing');
        setRoutingData(res);
      } else if (activeTab === 'barangays') {
        const res = await apiRequest<{ barangays: Array<Record<string, unknown>> }>('/api/admin/barangays');
        setBarangaysList(res.barangays);
      } else if (activeTab === 'settings') {
        const [sRes, aRes] = await Promise.all([
          apiRequest<{ settings: Array<{ key: string; value: string; description: string }> }>('/api/admin/settings'),
          apiRequest<{ announcements: Array<Record<string, unknown>> }>('/api/admin/announcements'),
        ]);
        setSettingsList(sRes.settings);
        setAnnouncements(aRes.announcements);
      } else if (activeTab === 'logs') {
        const [cRes, lRes] = await Promise.all([
          apiRequest<{ calls: Array<Record<string, unknown>> }>('/api/admin/calls'),
          apiRequest<{ logs: Array<Record<string, unknown>> }>('/api/admin/audit-logs'),
        ]);
        setCallsList(cRes.calls);
        setAuditLogs(lRes.logs);
      }
    } catch (err) {
      showToast({ type: 'error', title: 'Load error', message: err instanceof Error ? err.message : undefined });
    }
  }, [showToast]);

  useEffect(() => {
    loadDashboard();
    const token = getStoredToken();
    const url = token ? `/api/notifications/stream?token=${encodeURIComponent(token)}` : '/api/notifications/stream';
    const es = new EventSource(url, { withCredentials: true });
    es.addEventListener('incident_created', () => loadDashboard());
    es.addEventListener('incident_updated', () => loadDashboard());
    es.addEventListener('incident_escalation', () => loadDashboard());
    return () => es.close();
  }, [loadDashboard]);

  useEffect(() => {
    if (tab !== 'monitor') {
      loadTabResources(tab);
    }
  }, [tab, loadTabResources]);

  const filteredIncidents = useMemo(() => {
    return (dash?.incidents || []).filter((inc) => {
      if (filterCategory && String(inc.category_id) !== filterCategory) return false;
      if (filterBarangay && String(inc.barangay_id) !== filterBarangay) return false;
      if (filterStatus === 'active' && ['Resolved', 'Closed'].includes(inc.current_status)) return false;
      if (filterStatus === 'resolved' && !['Resolved', 'Closed'].includes(inc.current_status)) return false;
      if (
        filterStatus !== 'all' &&
        filterStatus !== 'active' &&
        filterStatus !== 'resolved' &&
        inc.current_status !== filterStatus
      ) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${inc.reference_number} ${inc.barangay_name} ${inc.location_details} ${inc.category_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dash, filterCategory, filterBarangay, filterStatus, searchQuery]);

  // Handlers
  const handleCreateResponder = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/responders', {
        method: 'POST',
        body: JSON.stringify({ ...newResp, agencyId: Number(newResp.agencyId) }),
      });
      showToast({ type: 'success', title: 'Authorized responder created' });
      setNewResp({ fullName: '', email: '', phone: '', password: '', agencyId: '', badgeNumber: '', positionTitle: '' });
      loadTabResources('users');
      loadDashboard();
    } catch (err) {
      showToast({ type: 'error', title: 'Error', message: err instanceof Error ? err.message : undefined });
    }
  };

  const handleApproveResponder = async (userId: number, approve: boolean) => {
    try {
      await apiRequest(`/api/admin/responders/${userId}/approve`, {
        method: 'PATCH',
        body: JSON.stringify({ approve }),
      });
      showToast({ type: 'success', title: approve ? 'Responder approved' : 'Responder suspended' });
      loadTabResources('users');
      loadDashboard();
    } catch (err) {
      showToast({ type: 'error', title: 'Error', message: err instanceof Error ? err.message : undefined });
    }
  };

  const handleSaveAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAgency) return;
    try {
      await apiRequest(`/api/admin/agencies/${editingAgency.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: String(editingAgency.name),
          shortName: String(editingAgency.short_name),
          description: String(editingAgency.description || ''),
          officeAddress: String(editingAgency.office_address),
          coverageArea: String(editingAgency.coverage_area),
          services: String(editingAgency.services),
          operatingHours: String(editingAgency.operating_hours),
          isActive: Boolean(editingAgency.is_active),
          contactLabel: String(editingAgency.contact_label || 'Official Emergency Hotline'),
          phoneNumber: String(editingAgency.phone_number || ''),
          altPhoneNumber: editingAgency.alt_phone_number ? String(editingAgency.alt_phone_number) : null,
          contactPerson: editingAgency.contact_person ? String(editingAgency.contact_person) : null,
          isPlaceholder: Boolean(editingAgency.is_placeholder),
        }),
      });
      showToast({ type: 'success', title: 'Agency & hotline updated' });
      setEditingAgency(null);
      loadTabResources('agencies');
      await refreshBootstrap();
    } catch (err) {
      showToast({ type: 'error', title: 'Failed to update agency', message: err instanceof Error ? err.message : undefined });
    }
  };

  const toggleRoutingAgency = async (categoryId: number, agencyId: number) => {
    if (!routingData) return;
    const currentRules = routingData.rules.filter((r) => Number(r.category_id) === categoryId);
    const exists = currentRules.some((r) => Number(r.agency_id) === agencyId);

    const nextRules = exists
      ? currentRules
          .filter((r) => Number(r.agency_id) !== agencyId)
          .map((r) => ({
            agencyId: Number(r.agency_id),
            isPrimary: Boolean(r.is_primary),
            autoNotify: Boolean(r.auto_notify),
            notes: r.notes ? String(r.notes) : null,
          }))
      : [
          ...currentRules.map((r) => ({
            agencyId: Number(r.agency_id),
            isPrimary: Boolean(r.is_primary),
            autoNotify: Boolean(r.auto_notify),
            notes: r.notes ? String(r.notes) : null,
          })),
          { agencyId, isPrimary: currentRules.length === 0, autoNotify: true, notes: 'Configured by Administrator' },
        ];

    if (nextRules.length === 0) {
      showToast({ type: 'error', title: 'At least one agency is required per category' });
      return;
    }

    try {
      await apiRequest(`/api/admin/routing/${categoryId}`, {
        method: 'PUT',
        body: JSON.stringify({ rules: nextRules }),
      });
      showToast({ type: 'success', title: 'Routing rules saved' });
      loadTabResources('routing');
    } catch (err) {
      showToast({ type: 'error', title: 'Error', message: err instanceof Error ? err.message : undefined });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const updates: Record<string, string> = {};
    settingsList.forEach((s) => {
      updates[s.key] = s.value;
    });
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ updates }),
      });
      showToast({ type: 'success', title: 'System settings saved' });
      await refreshBootstrap();
    } catch (err) {
      showToast({ type: 'error', title: 'Save failed', message: err instanceof Error ? err.message : undefined });
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify(newAnn),
      });
      showToast({ type: 'success', title: 'Announcement published' });
      setNewAnn({ title: '', content: '', severity: 'advisory', isPublished: true });
      loadTabResources('settings');
      await refreshBootstrap();
    } catch (err) {
      showToast({ type: 'error', title: 'Error', message: err instanceof Error ? err.message : undefined });
    }
  };

  const handleRecordManualCall = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/public/calls', {
        method: 'POST',
        body: JSON.stringify({
          agencyId: Number(manualCall.agencyId),
          callerName: manualCall.callerName || null,
          callerPhone: manualCall.callerPhone || null,
          incidentReference: manualCall.incidentReference || null,
          channel: 'manual_log',
          notes: manualCall.notes || null,
        }),
      });
      showToast({ type: 'success', title: 'Manual call record saved' });
      setManualCall({ agencyId: '', callerName: '', callerPhone: '', incidentReference: '', notes: '' });
      loadTabResources('logs');
    } catch (err) {
      showToast({ type: 'error', title: 'Failed', message: err instanceof Error ? err.message : undefined });
    }
  };

  const tabBtn = (id: AdminTab, label: string, Icon: React.ComponentType<{ className?: string }>) => (
    <button
      onClick={() => setTab(id)}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
        tab === id
          ? 'bg-[#0F294A] text-white shadow'
          : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
      }`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-7 pb-24">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F294A]">Municipal Administrator Operations Center</h1>
          <p className="text-sm text-slate-600">
            Real-time oversight of Bato, Leyte emergency incidents, responders, hotlines, routing, and reports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/reports"
            className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-red-700"
          >
            <FileBarChart2 className="h-4 w-4" /> Monthly & Yearly Reports
          </Link>
          <button
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabBtn('monitor', 'Live Monitoring & Map', Activity)}
        {tabBtn('users', 'Users & Responders', Users)}
        {tabBtn('agencies', 'Agencies & Hotlines', Building2)}
        {tabBtn('routing', 'Routing & Categories', Route)}
        {tabBtn('barangays', 'Barangays', MapPin)}
        {tabBtn('settings', 'Announcements & Settings', Settings)}
        {tabBtn('logs', 'Call & Audit Logs', Shield)}
      </div>

      {/* TAB 1: MONITORING & MAP */}
      {tab === 'monitor' && (
        <div className="space-y-6">
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Total Reports</p>
              <p className="mt-1 text-2xl font-extrabold text-[#0F294A]">{dash?.kpis.totalReports ?? 0}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Active Emergencies</p>
              <p className="mt-1 text-2xl font-extrabold text-red-600">{dash?.kpis.activeEmergencies ?? 0}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Pending Verification</p>
              <p className="mt-1 text-2xl font-extrabold text-amber-600">{dash?.kpis.pendingReports ?? 0}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Dispatched Units</p>
              <p className="mt-1 text-2xl font-extrabold text-indigo-700">{dash?.kpis.dispatchedCount ?? 0}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Resolved / Closed</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-700">{dash?.kpis.resolvedCount ?? 0}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Avg Dispatch / Resolve</p>
              <p className="mt-1 text-lg font-extrabold text-slate-900">
                {dash?.kpis.avgDispatchMinutes ?? '—'}m / {dash?.kpis.avgResolutionMinutes ?? '—'}m
              </p>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-4">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ref #, barangay, location..."
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="resolved">Resolved / Closed</option>
              <option value="Assigned to Department">Assigned to Department</option>
              <option value="Responder Accepted">Responder Accepted</option>
              <option value="Responder Dispatched">Responder Dispatched</option>
            </select>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="">All Categories</option>
              {(bootstrap?.categories || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={filterBarangay}
              onChange={(e) => setFilterBarangay(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="">All 32 Barangays</option>
              {(bootstrap?.barangays || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {/* Interactive Map + Latest Incidents */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wider text-slate-600">
                Interactive Emergency Map — Bato, Leyte
              </h2>
              <IncidentMap
                incidents={filteredIncidents}
                onSelectIncident={(id) => setSelectedIncidentId(id)}
                heightClass="h-[460px]"
              />
            </div>

            <div className="lg:col-span-6">
              <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wider text-slate-600">
                Latest Incidents ({filteredIncidents.length})
              </h2>
              <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                {filteredIncidents.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    No emergency reports recorded in the database matching this filter.
                  </p>
                ) : (
                  filteredIncidents.map((inc) => (
                    <div
                      key={inc.id}
                      onClick={() => setSelectedIncidentId(inc.id)}
                      className="cursor-pointer p-3.5 transition hover:bg-slate-50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-extrabold text-[#0F294A]">
                          {inc.reference_number}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <PriorityBadge priority={inc.priority} />
                          <StatusBadge status={inc.current_status} />
                        </div>
                      </div>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {inc.category_name} — Brgy. {inc.barangay_name}
                      </p>
                      <p className="text-xs text-slate-600">{inc.location_details}</p>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>{formatManilaDate(inc.reported_at)}</span>
                        <div className="flex flex-wrap gap-1">
                          {inc.assignments.map((a) => (
                            <span key={a.id} className="inline-flex items-center gap-1">
                              <strong>{a.agency_short_name}</strong>
                              <AcceptanceBadge status={a.acceptance_status} />
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Analytics Charts & Responder Workload */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-extrabold text-[#0F294A]">Incidents by Category (Real DB Records)</h3>
              {dash && dash.byCategory.length > 0 ? (
                <div className="mt-3 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dash.byCategory}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="count" name="Incidents">
                        {dash.byCategory.map((entry, i) => (
                          <Cell key={i} fill={entry.color || '#0F294A'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="py-16 text-center text-xs text-slate-500">No incident data yet.</p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-extrabold text-[#0F294A]">Agency Readiness & Responder Workload</h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2">Agency</th>
                      <th className="py-2">Approved</th>
                      <th className="py-2">Available</th>
                      <th className="py-2">Dispatched</th>
                      <th className="py-2">Pending Queue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(dash?.responderWorkload || []).map((w) => (
                      <tr key={w.agency_id}>
                        <td className="py-2.5 font-bold text-slate-900">{w.short_name}</td>
                        <td className="py-2.5">{w.total_responders}</td>
                        <td className="py-2.5 text-emerald-700 font-semibold">{w.available_responders}</td>
                        <td className="py-2.5 text-indigo-700 font-semibold">{w.dispatched_responders}</td>
                        <td className="py-2.5 text-amber-700 font-bold">{w.pending_assignments}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: USERS & RESPONDERS */}
      {tab === 'users' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <form onSubmit={handleCreateResponder} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#0F294A]">
                <Plus className="h-4 w-4" /> Add Authorized Responder Account
              </h2>
              <input
                required
                placeholder="Full Name"
                value={newResp.fullName}
                onChange={(e) => setNewResp({ ...newResp, fullName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                type="email"
                placeholder="Official Email"
                value={newResp.email}
                onChange={(e) => setNewResp({ ...newResp, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Contact Number"
                value={newResp.phone}
                onChange={(e) => setNewResp({ ...newResp, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                minLength={8}
                type="password"
                placeholder="Initial Password (min 8 chars)"
                value={newResp.password}
                onChange={(e) => setNewResp({ ...newResp, password: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                required
                value={newResp.agencyId}
                onChange={(e) => setNewResp({ ...newResp, agencyId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select Agency...</option>
                {(bootstrap?.agencies || []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.short_name} — {a.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="Badge / ID #"
                  value={newResp.badgeNumber}
                  onChange={(e) => setNewResp({ ...newResp, badgeNumber: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  placeholder="Rank / Position"
                  value={newResp.positionTitle}
                  onChange={(e) => setNewResp({ ...newResp, positionTitle: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button type="submit" className="w-full rounded-xl bg-[#0F294A] py-2.5 text-sm font-bold text-white">
                Create & Approve Responder
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
            <h2 className="mb-3 text-sm font-extrabold text-[#0F294A]">Registered Accounts ({usersList.length})</h2>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2">Name / Email</th>
                  <th className="py-2">Role / Agency</th>
                  <th className="py-2">Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersList.map((u) => (
                  <tr key={String(u.id)}>
                    <td className="py-2.5">
                      <p className="font-bold text-slate-900">{String(u.full_name)}</p>
                      <p className="text-slate-500">{String(u.email)} • {String(u.phone || '—')}</p>
                    </td>
                    <td className="py-2.5">
                      <span className="font-semibold uppercase text-[#0F294A]">{String(u.role)}</span>
                      {u.agency_short_name ? <p className="text-slate-600">{String(u.agency_short_name)}</p> : null}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${
                          u.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800'
                            : u.status === 'pending'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {String(u.status)}
                      </span>
                    </td>
                    <td className="py-2.5">
                      {u.role === 'responder' && (
                        <div className="flex gap-1.5">
                          {(!u.is_approved || u.status !== 'active') && (
                            <button
                              onClick={() => handleApproveResponder(Number(u.id), true)}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-white"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Approve
                            </button>
                          )}
                          {u.status === 'active' && (
                            <button
                              onClick={() => handleApproveResponder(Number(u.id), false)}
                              className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-1 text-white"
                            >
                              <XCircle className="h-3 w-3" /> Suspend
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: AGENCIES & HOTLINES */}
      {tab === 'agencies' && (
        <div className="space-y-4">
          {editingAgency && (
            <form onSubmit={handleSaveAgency} className="rounded-2xl border-2 border-[#0F294A] bg-white p-5 shadow-md space-y-3">
              <h3 className="text-base font-extrabold text-[#0F294A]">
                Edit Agency & Official Hotline: {String(editingAgency.short_name)}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold">Agency Full Name</label>
                  <input
                    required
                    value={String(editingAgency.name || '')}
                    onChange={(e) => setEditingAgency({ ...editingAgency, name: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold">Short Name</label>
                  <input
                    required
                    value={String(editingAgency.short_name || '')}
                    onChange={(e) => setEditingAgency({ ...editingAgency, short_name: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold">Official Emergency Phone Number *</label>
                  <input
                    required
                    value={String(editingAgency.phone_number || '')}
                    onChange={(e) => setEditingAgency({ ...editingAgency, phone_number: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold">Alternative Phone Number</label>
                  <input
                    value={String(editingAgency.alt_phone_number || '')}
                    onChange={(e) => setEditingAgency({ ...editingAgency, alt_phone_number: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold">Contact Person / Office</label>
                  <input
                    value={String(editingAgency.contact_person || '')}
                    onChange={(e) => setEditingAgency({ ...editingAgency, contact_person: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold">Office Address</label>
                  <input
                    required
                    value={String(editingAgency.office_address || '')}
                    onChange={(e) => setEditingAgency({ ...editingAgency, office_address: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                <input
                  type="checkbox"
                  checked={Boolean(editingAgency.is_placeholder)}
                  onChange={(e) => setEditingAgency({ ...editingAgency, is_placeholder: e.target.checked ? 1 : 0 })}
                />
                Mark as Placeholder Number (uncheck once verified official hotline is entered)
              </label>
              <div className="flex gap-2">
                <button type="submit" className="rounded-xl bg-[#0F294A] px-5 py-2 text-sm font-bold text-white">
                  Save Changes
                </button>
                <button
                  type="button"
                  onClick={() => setEditingAgency(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {agenciesList.map((ag) => (
              <div key={String(ag.id)} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="rounded bg-[#0F294A] px-2 py-0.5 text-[10px] font-bold text-white">
                      {String(ag.code)}
                    </span>
                    <h3 className="mt-1 font-extrabold text-slate-900">{String(ag.name)}</h3>
                    <p className="font-mono text-base font-bold text-red-700">{String(ag.phone_number || '—')}</p>
                    {Number(ag.is_placeholder) === 1 && (
                      <span className="text-[11px] font-semibold text-amber-700">Placeholder — Click Edit to verify</span>
                    )}
                  </div>
                  <button
                    onClick={() => setEditingAgency(ag)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Edit Hotline
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate-600">{String(ag.office_address)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: ROUTING & CATEGORIES */}
      {tab === 'routing' && routingData && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-extrabold text-[#0F294A]">Configurable Emergency Department Routing</h2>
          <p className="text-xs text-slate-600">
            Select which response agencies are automatically recommended and notified when a resident reports each
            emergency category.
          </p>
          <div className="mt-4 space-y-3">
            {routingData.categories.map((cat) => {
              const catRules = routingData.rules.filter((r) => Number(r.category_id) === Number(cat.id));
              return (
                <div key={String(cat.id)} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900">{String(cat.name)}</span>{' '}
                      <span className="text-xs text-slate-500">(Default Priority: {String(cat.default_priority)})</span>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {(bootstrap?.agencies || []).map((ag) => {
                      const active = catRules.some((r) => Number(r.agency_id) === ag.id);
                      return (
                        <button
                          key={ag.id}
                          onClick={() => toggleRoutingAgency(Number(cat.id), ag.id)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                            active
                              ? 'border-[#0F294A] bg-[#0F294A] text-white'
                              : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {ag.short_name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5: BARANGAYS */}
      {tab === 'barangays' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
          <h2 className="mb-3 text-base font-extrabold text-[#0F294A]">
            Barangays of Bato, Leyte ({barangaysList.length})
          </h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2">Barangay</th>
                <th className="py-2">District Type</th>
                <th className="py-2">Coordinates</th>
                <th className="py-2">Coastal</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {barangaysList.map((b) => (
                <tr key={String(b.id)}>
                  <td className="py-2 font-bold text-slate-900">{String(b.name)}</td>
                  <td className="py-2">{String(b.district_type)}</td>
                  <td className="py-2 font-mono">
                    {Number(b.latitude).toFixed(4)}, {Number(b.longitude).toFixed(4)}
                  </td>
                  <td className="py-2">{Number(b.is_coastal) === 1 ? 'Yes' : 'No'}</td>
                  <td className="py-2">{Number(b.is_active) === 1 ? 'Active' : 'Inactive'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 6: ANNOUNCEMENTS & SETTINGS */}
      {tab === 'settings' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form onSubmit={handleSaveSettings} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-extrabold text-[#0F294A]">System Settings</h2>
            {settingsList.map((s) => (
              <div key={s.key}>
                <label className="block text-xs font-bold text-slate-700">{s.key}</label>
                <p className="text-[11px] text-slate-500">{s.description}</p>
                <input
                  value={s.value}
                  onChange={(e) =>
                    setSettingsList((prev) =>
                      prev.map((item) => (item.key === s.key ? { ...item, value: e.target.value } : item))
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            ))}
            <button type="submit" className="rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white">
              Save System Settings
            </button>
          </form>

          <div className="space-y-4">
            <form onSubmit={handleCreateAnnouncement} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-extrabold text-[#0F294A]">Publish Safety Announcement</h2>
              <input
                required
                placeholder="Announcement Title"
                value={newAnn.title}
                onChange={(e) => setNewAnn({ ...newAnn, title: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={newAnn.severity}
                onChange={(e) => setNewAnn({ ...newAnn, severity: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="info">Info</option>
                <option value="advisory">Advisory</option>
                <option value="warning">Warning</option>
                <option value="emergency">Emergency</option>
              </select>
              <textarea
                required
                rows={3}
                placeholder="Announcement message..."
                value={newAnn.content}
                onChange={(e) => setNewAnn({ ...newAnn, content: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button type="submit" className="rounded-xl bg-red-600 px-5 py-2 text-sm font-bold text-white">
                Publish Announcement
              </button>
            </form>

            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-extrabold text-[#0F294A]">Published Announcements</h3>
              {announcements.map((a) => (
                <div key={String(a.id)} className="flex items-start justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                  <div>
                    <p className="font-bold">{String(a.title)}</p>
                    <p className="text-slate-600">{String(a.content)}</p>
                  </div>
                  <button
                    onClick={async () => {
                      await apiRequest(`/api/admin/announcements/${a.id}`, { method: 'DELETE' });
                      loadTabResources('settings');
                    }}
                    className="text-red-600 hover:text-red-800"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: CALL & AUDIT LOGS */}
      {tab === 'logs' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[#0F294A]">
              <PhoneCall className="h-4 w-4 text-red-600" /> Call Activity Records
            </h2>
            <form onSubmit={handleRecordManualCall} className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
              <p className="font-bold text-slate-700">Record Manual Phone Call Log (Operations Desk)</p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  required
                  value={manualCall.agencyId}
                  onChange={(e) => setManualCall({ ...manualCall, agencyId: e.target.value })}
                  className="rounded border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="">Agency contacted...</option>
                  {(bootstrap?.agencies || []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.short_name}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Incident Ref # (optional)"
                  value={manualCall.incidentReference}
                  onChange={(e) => setManualCall({ ...manualCall, incidentReference: e.target.value })}
                  className="rounded border border-slate-300 bg-white px-2 py-1.5"
                />
                <input
                  placeholder="Caller Name"
                  value={manualCall.callerName}
                  onChange={(e) => setManualCall({ ...manualCall, callerName: e.target.value })}
                  className="rounded border border-slate-300 bg-white px-2 py-1.5"
                />
                <input
                  placeholder="Caller Phone"
                  value={manualCall.callerPhone}
                  onChange={(e) => setManualCall({ ...manualCall, callerPhone: e.target.value })}
                  className="rounded border border-slate-300 bg-white px-2 py-1.5"
                />
              </div>
              <input
                placeholder="Call notes / summary..."
                value={manualCall.notes}
                onChange={(e) => setManualCall({ ...manualCall, notes: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
              <button type="submit" className="rounded bg-[#0F294A] px-3 py-1.5 font-bold text-white">
                Save Call Log
              </button>
            </form>

            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto text-xs">
              {callsList.length === 0 ? (
                <p className="py-6 text-center text-slate-500">No call activity recorded yet.</p>
              ) : (
                callsList.map((c) => (
                  <div key={String(c.id)} className="py-2.5">
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-900">
                        {String(c.agency_short_name)} ({String(c.channel)})
                      </span>
                      <span className="text-slate-400">{formatManilaDate(String(c.called_at))}</span>
                    </div>
                    <p className="text-slate-600">
                      Caller: {String(c.caller_name || 'Guest')} {c.caller_phone ? `• ${String(c.caller_phone)}` : ''}
                      {c.incident_reference ? ` • Ref: ${String(c.incident_reference)}` : ''}
                    </p>
                    {c.notes ? <p className="text-slate-500">{String(c.notes)}</p> : null}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-[#0F294A]">
              <Shield className="h-4 w-4 text-blue-700" /> System Audit Logs
            </h2>
            <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto text-xs">
              {auditLogs.map((l) => (
                <div key={String(l.id)} className="py-2">
                  <div className="flex justify-between">
                    <span className="font-bold text-slate-900">{String(l.action)}</span>
                    <span className="text-slate-400">{formatManilaDate(String(l.created_at))}</span>
                  </div>
                  <p className="text-slate-600">
                    User: {String(l.user_name || 'System')} • Entity: {String(l.entity_type)} #
                    {String(l.entity_id || '—')}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <IncidentDetailModal
        incidentId={selectedIncidentId}
        onClose={() => setSelectedIncidentId(null)}
        onUpdated={loadDashboard}
      />
    </div>
  );
}
