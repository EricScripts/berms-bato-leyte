import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Send,
  ShieldAlert,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { WORKFLOW_STATUSES } from '../types';
import { AcceptanceBadge, PriorityBadge, StatusBadge, formatManilaDate } from './Badges';

interface IncidentDetailResponse {
  incident: {
    id: number;
    reference_number: string;
    category_name: string;
    category_color: string;
    barangay_name: string;
    location_details: string;
    description: string;
    reporter_name: string | null;
    reporter_phone: string | null;
    is_anonymous: number;
    affected_count: number;
    priority: string;
    current_status: string;
    is_public_advisory: number;
    reported_at: string;
    dispatched_at: string | null;
    arrived_at: string | null;
    resolved_at: string | null;
    closed_at: string | null;
    mapLatitude: number;
    mapLongitude: number;
    hasExactGps: boolean;
  };
  assignments: Array<{
    id: number;
    agency_id: number;
    agency_code: string;
    agency_name: string;
    agency_short_name: string;
    assignment_type: string;
    acceptance_status: string;
    decline_reason: string | null;
    responder_name: string | null;
    assigned_at: string;
    responded_at: string | null;
    dispatched_at: string | null;
    arrived_at: string | null;
    resolved_at: string | null;
  }>;
  history: Array<{
    id: number;
    status: string;
    changed_by_name: string | null;
    department_name: string | null;
    remarks: string | null;
    actions_taken: string | null;
    created_at: string;
  }>;
  attachments: Array<{
    id: number;
    original_name: string;
    stored_name: string;
    mime_type: string;
    size_bytes: number;
  }>;
  communications: Array<{
    id: number;
    sender_name: string;
    sender_role: string;
    agency_short_name: string | null;
    message: string;
    created_at: string;
  }>;
}

export function IncidentDetailModal({
  incidentId,
  onClose,
  onUpdated,
}: {
  incidentId: number | null;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  const { user, bootstrap } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState<IncidentDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Action states
  const [declineReason, setDeclineReason] = useState('');
  const [showDeclineBox, setShowDeclineBox] = useState(false);
  const [nextStatus, setNextStatus] = useState<string>('');
  const [remarks, setRemarks] = useState('');
  const [actionsTaken, setActionsTaken] = useState('');
  const [targetAgencyId, setTargetAgencyId] = useState<string>('');
  const [assignNotes, setAssignNotes] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [commMessage, setCommMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    if (!incidentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<IncidentDetailResponse>(`/api/incidents/${incidentId}`);
      setData(res);
      setNextStatus(res.incident.current_status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load incident details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidentId]);

  if (!incidentId) return null;

  const isStaff = user?.role === 'admin' || user?.role === 'responder';
  const myPendingAssignment = data?.assignments.find(
    (a) => a.acceptance_status === 'pending' && (user?.role === 'admin' || a.agency_id === user?.agencyId)
  );
  const myActiveAssignment = data?.assignments.find(
    (a) =>
      (a.acceptance_status === 'pending' || a.acceptance_status === 'accepted') &&
      (user?.role === 'admin' || a.agency_id === user?.agencyId)
  );

  const handleAccept = async (agencyId: number) => {
    setSubmitting(true);
    try {
      await apiRequest(`/api/incidents/${incidentId}/accept`, {
        method: 'POST',
        body: JSON.stringify({ agencyId }),
      });
      showToast({ type: 'success', title: 'Assignment accepted' });
      await load();
      onUpdated?.();
    } catch (err) {
      showToast({ type: 'error', title: 'Action failed', message: err instanceof Error ? err.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecline = async (agencyId: number) => {
    if (declineReason.trim().length < 5) {
      showToast({ type: 'error', title: 'Reason required', message: 'Enter at least 5 characters.' });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/api/incidents/${incidentId}/decline`, {
        method: 'POST',
        body: JSON.stringify({ agencyId, reason: declineReason }),
      });
      showToast({ type: 'info', title: 'Assignment declined & Admin notified' });
      setShowDeclineBox(false);
      setDeclineReason('');
      await load();
      onUpdated?.();
    } catch (err) {
      showToast({ type: 'error', title: 'Action failed', message: err instanceof Error ? err.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/api/incidents/${incidentId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus, remarks, actionsTaken }),
      });
      showToast({ type: 'success', title: `Updated to ${nextStatus}` });
      setRemarks('');
      setActionsTaken('');
      await load();
      onUpdated?.();
    } catch (err) {
      showToast({ type: 'error', title: 'Update failed', message: err instanceof Error ? err.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignOrBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetAgencyId) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/incidents/${incidentId}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          agencyId: Number(targetAgencyId),
          assignmentType: user?.role === 'admin' ? 'manual' : 'backup_request',
          replaceExisting: user?.role === 'admin' ? replaceExisting : false,
          notes: assignNotes,
        }),
      });
      showToast({
        type: 'success',
        title: user?.role === 'admin' ? 'Agency assigned' : 'Backup assistance requested',
      });
      setTargetAgencyId('');
      setAssignNotes('');
      await load();
      onUpdated?.();
    } catch (err) {
      showToast({ type: 'error', title: 'Failed', message: err instanceof Error ? err.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendComm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commMessage.trim()) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/incidents/${incidentId}/communications`, {
        method: 'POST',
        body: JSON.stringify({ message: commMessage }),
      });
      setCommMessage('');
      await load();
    } catch (err) {
      showToast({ type: 'error', title: 'Failed to send message', message: err instanceof Error ? err.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const togglePublicAdvisory = async () => {
    if (!data) return;
    try {
      await apiRequest(`/api/incidents/${incidentId}/public-advisory`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublicAdvisory: !data.incident.is_public_advisory }),
      });
      showToast({ type: 'success', title: 'Public advisory visibility updated' });
      await load();
      onUpdated?.();
    } catch (err) {
      showToast({ type: 'error', title: 'Failed', message: err instanceof Error ? err.message : undefined });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F294A] px-5 py-4 text-white">
          <div>
            <p className="text-xs font-medium text-slate-300">Incident Record</p>
            <h2 className="text-lg font-extrabold tracking-tight">
              {data?.incident.reference_number || 'Loading...'}
            </h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {loading && <p className="py-10 text-center text-sm text-slate-500">Loading incident details...</p>}
          {error && <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}

          {data && (
            <>
              {/* Top summary */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-md px-2.5 py-0.5 text-xs font-bold text-white"
                      style={{ backgroundColor: data.incident.category_color }}
                    >
                      {data.incident.category_name}
                    </span>
                    <PriorityBadge priority={data.incident.priority} />
                    <StatusBadge status={data.incident.current_status} />
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    Brgy. {data.incident.barangay_name} — {data.incident.location_details}
                  </p>
                  <p className="text-xs text-slate-500">
                    Reported: {formatManilaDate(data.incident.reported_at)} • People affected:{' '}
                    {data.incident.affected_count}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <a
                    href={`https://www.openstreetmap.org/directions?to=${data.incident.mapLatitude}%2C${data.incident.mapLongitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    <Navigation className="h-3.5 w-3.5 text-red-600" />
                    Navigate
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  {user?.role === 'admin' && (
                    <button
                      onClick={togglePublicAdvisory}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                        data.incident.is_public_advisory
                          ? 'border-amber-300 bg-amber-100 text-amber-900'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {data.incident.is_public_advisory ? 'Public Advisory: ON' : 'Mark Public Advisory'}
                    </button>
                  )}
                </div>
              </div>

              {/* Description & Reporter Info */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Incident Description</h3>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{data.incident.description}</p>
                  <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
                    <MapPin className="h-3.5 w-3.5 text-red-600" />
                    <span>
                      {data.incident.hasExactGps
                        ? `GPS: ${data.incident.mapLatitude.toFixed(5)}, ${data.incident.mapLongitude.toFixed(5)}`
                        : `Barangay Pin: ${data.incident.mapLatitude.toFixed(5)}, ${data.incident.mapLongitude.toFixed(5)}`}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Reporter & Timestamps
                  </h3>
                  <div className="mt-2 space-y-1.5 text-sm">
                    <p>
                      <span className="font-semibold text-slate-600">Reporter:</span>{' '}
                      {data.incident.is_anonymous ? 'Anonymous Reporter' : data.incident.reporter_name || 'N/A'}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-slate-500" />
                      <span className="font-semibold text-slate-600">Contact:</span>{' '}
                      {data.incident.reporter_phone ? (
                        <a href={`tel:${data.incident.reporter_phone}`} className="font-semibold text-blue-700 hover:underline">
                          {data.incident.reporter_phone}
                        </a>
                      ) : (
                        'Not provided'
                      )}
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-1 border-t border-slate-100 pt-2 text-xs text-slate-600">
                      <span>Dispatched: {formatManilaDate(data.incident.dispatched_at)}</span>
                      <span>Arrived: {formatManilaDate(data.incident.arrived_at)}</span>
                      <span>Resolved: {formatManilaDate(data.incident.resolved_at)}</span>
                      <span>Closed: {formatManilaDate(data.incident.closed_at)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Attachments */}
              {data.attachments.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Uploaded Evidence ({data.attachments.length})
                  </h3>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {data.attachments.map((att) => (
                      <a
                        key={att.id}
                        href={`/uploads/incidents/${att.stored_name}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group overflow-hidden rounded-lg border border-slate-200"
                      >
                        <img
                          src={`/uploads/incidents/${att.stored_name}`}
                          alt={att.original_name}
                          className="h-28 w-full object-cover transition group-hover:scale-105"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Agency Assignments & Accept/Decline */}
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Department Assignments
                </h3>
                <div className="mt-2 space-y-2">
                  {data.assignments.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900">{a.agency_short_name}</span>{' '}
                        <span className="text-slate-500">({a.assignment_type.replace('_', ' ')})</span>
                        {a.responder_name && <span className="text-slate-600"> • Officer: {a.responder_name}</span>}
                        {a.decline_reason && <p className="mt-0.5 text-red-700">Decline reason: {a.decline_reason}</p>}
                      </div>
                      <div className="flex items-center gap-2">
                        <AcceptanceBadge status={a.acceptance_status} />
                        {isStaff &&
                          a.acceptance_status === 'pending' &&
                          (user?.role === 'admin' || user?.agencyId === a.agency_id) && (
                            <>
                              <button
                                disabled={submitting}
                                onClick={() => handleAccept(a.agency_id)}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Accept
                              </button>
                              <button
                                disabled={submitting}
                                onClick={() => setShowDeclineBox(true)}
                                className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Decline
                              </button>
                            </>
                          )}
                      </div>
                    </div>
                  ))}
                </div>

                {showDeclineBox && myPendingAssignment && (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
                    <label className="block text-xs font-bold text-red-900">
                      Mandatory Reason for Declining Assignment
                    </label>
                    <textarea
                      value={declineReason}
                      onChange={(e) => setDeclineReason(e.target.value)}
                      rows={2}
                      placeholder="Explain why your unit cannot respond (e.g., all units engaged elsewhere)..."
                      className="mt-1 w-full rounded-lg border border-red-300 bg-white p-2 text-xs"
                    />
                    <div className="mt-2 flex gap-2">
                      <button
                        disabled={submitting}
                        onClick={() => handleDecline(myPendingAssignment.agency_id)}
                        className="rounded-md bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                      >
                        Confirm Decline
                      </button>
                      <button
                        onClick={() => setShowDeclineBox(false)}
                        className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Responder / Admin Actions: Update Workflow & Request Backup / Reassign */}
              {isStaff && (user?.role === 'admin' || myActiveAssignment) && (
                <div className="grid gap-4 md:grid-cols-2">
                  <form onSubmit={handleStatusUpdate} className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                      <ShieldAlert className="h-4 w-4 text-blue-700" />
                      Update Incident Workflow Status
                    </h3>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Status</label>
                      <select
                        value={nextStatus}
                        onChange={(e) => setNextStatus(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        {WORKFLOW_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Actions Taken</label>
                      <input
                        type="text"
                        value={actionsTaken}
                        onChange={(e) => setActionsTaken(e.target.value)}
                        placeholder="e.g., Fire truck dispatched, medical triage performed..."
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Remarks / Notes</label>
                      <textarea
                        value={remarks}
                        onChange={(e) => setRemarks(e.target.value)}
                        rows={2}
                        placeholder="Required when resolving or closing an incident..."
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <button
                      disabled={submitting}
                      type="submit"
                      className="w-full rounded-lg bg-[#0F294A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#173a66] disabled:opacity-60"
                    >
                      Save Status Update
                    </button>
                  </form>

                  <form onSubmit={handleAssignOrBackup} className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                      <UserPlus className="h-4 w-4 text-red-600" />
                      {user?.role === 'admin' ? 'Assign / Reassign Department' : 'Request Assistance from Another Agency'}
                    </h3>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Target Agency</label>
                      <select
                        value={targetAgencyId}
                        onChange={(e) => setTargetAgencyId(e.target.value)}
                        required
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="">Select agency...</option>
                        {bootstrap?.agencies.map((ag) => (
                          <option key={ag.id} value={ag.id}>
                            {ag.short_name} — {ag.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Notes</label>
                      <input
                        type="text"
                        value={assignNotes}
                        onChange={(e) => setAssignNotes(e.target.value)}
                        placeholder="Reason for assignment or backup request..."
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                    {user?.role === 'admin' && (
                      <label className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={replaceExisting}
                          onChange={(e) => setReplaceExisting(e.target.checked)}
                        />
                        Mark existing pending/declined assignments as reassigned
                      </label>
                    )}
                    <button
                      disabled={submitting || !targetAgencyId}
                      type="submit"
                      className="w-full rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      {user?.role === 'admin' ? 'Assign Department' : 'Send Backup Request'}
                    </button>
                  </form>
                </div>
              )}

              {/* Inter-Agency / Admin Communications */}
              {isStaff && (
                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                    <MessageSquare className="h-4 w-4 text-blue-700" />
                    Responder & Administrator Coordination Thread
                  </h3>
                  <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">
                    {data.communications.length === 0 ? (
                      <p className="text-xs text-slate-500">No coordination notes yet.</p>
                    ) : (
                      data.communications.map((c) => (
                        <div key={c.id} className="rounded-lg bg-slate-50 px-3 py-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900">
                              {c.sender_name} {c.agency_short_name ? `(${c.agency_short_name})` : '(Admin)'}
                            </span>
                            <span className="text-[10px] text-slate-400">{formatManilaDate(c.created_at)}</span>
                          </div>
                          <p className="mt-1 text-slate-700">{c.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleSendComm} className="mt-3 flex gap-2">
                    <input
                      type="text"
                      value={commMessage}
                      onChange={(e) => setCommMessage(e.target.value)}
                      placeholder="Send operational update to admin and assigned responders..."
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <button
                      disabled={submitting || !commMessage.trim()}
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0F294A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#173a66]"
                    >
                      <Send className="h-4 w-4" /> Send
                    </button>
                  </form>
                </div>
              )}

              {/* Complete Incident History */}
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                  <Clock className="h-4 w-4 text-slate-600" />
                  Complete Incident History
                </h3>
                <ol className="mt-3 space-y-3 border-l-2 border-slate-200 pl-4">
                  {data.history.map((h) => (
                    <li key={h.id} className="relative text-xs">
                      <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-[#0F294A]" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{h.status}</span>
                        <span className="text-[11px] text-slate-500">{formatManilaDate(h.created_at)}</span>
                      </div>
                      {(h.changed_by_name || h.department_name) && (
                        <p className="text-[11px] text-slate-500">
                          By: {h.changed_by_name || 'System'} {h.department_name ? `• ${h.department_name}` : ''}
                        </p>
                      )}
                      {h.actions_taken && <p className="mt-0.5 font-medium text-slate-800">{h.actions_taken}</p>}
                      {h.remarks && <p className="mt-0.5 text-slate-600">{h.remarks}</p>}
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
