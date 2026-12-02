import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { apiRequest } from '../api/client';
import { useToast } from '../context/ToastContext';
import { formatManilaDate } from '../components/Badges';

interface CompiledReport {
  period: {
    year: number;
    month: number;
    label: string;
    startIso: string;
    endIso: string;
    timezone: string;
  };
  totals: {
    totalIncidents: number;
    resolvedIncidents: number;
    closedIncidents: number;
    unresolvedIncidents: number;
    totalResidentsAffected: number;
    multiAgencyIncidents: number;
    avgDispatchMinutes: number | null;
    avgArrivalMinutes: number | null;
    avgResolutionMinutes: number | null;
  };
  comparisonWithPrevious: {
    previousLabel: string;
    previousTotalIncidents: number;
    incidentDelta: number;
    incidentDeltaPercent: number | null;
    previousResolvedIncidents: number;
    resolvedDelta: number;
  };
  byCategory: Array<{ categoryId: number; categoryName: string; color: string; count: number; affectedSum: number }>;
  byBarangay: Array<{ barangayId: number; barangayName: string; districtType: string; count: number; affectedSum: number }>;
  byAgency: Array<{
    agencyId: number;
    agencyCode: string;
    agencyName: string;
    shortName: string;
    assignedCount: number;
    acceptedCount: number;
    declinedCount: number;
    resolvedCount: number;
    avgDispatchMinutes: number | null;
  }>;
  byDate: Array<{ dateKey: string; label: string; count: number; resolvedCount: number }>;
  incidents: Array<{
    id: number;
    referenceNumber: string;
    categoryName: string;
    barangayName: string;
    priority: string;
    currentStatus: string;
    affectedCount: number;
    assignedAgencies: string;
    reportedAt: string;
    dispatchedAt: string | null;
    arrivedAt: string | null;
    resolvedAt: string | null;
  }>;
}

interface SnapshotSummary {
  id: number;
  report_month: number;
  report_year: number;
  notes: string | null;
  generated_by_name: string | null;
  generated_at: string;
}

const MONTHS = [
  { value: 0, label: 'Full Year (Annual Report)' },
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
];

export function ReportsPage() {
  const { showToast } = useToast();
  const manilaNow = new Date();
  const [year, setYear] = useState(manilaNow.getFullYear());
  const [month, setMonth] = useState(manilaNow.getMonth() + 1);
  const [report, setReport] = useState<CompiledReport | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [snapshotNotes, setSnapshotNotes] = useState('');
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async (y: number, m: number) => {
    setLoading(true);
    try {
      const [repRes, snapRes] = await Promise.all([
        apiRequest<{ report: CompiledReport }>(`/api/reports/compile?year=${y}&month=${m}`),
        apiRequest<{ snapshots: SnapshotSummary[] }>('/api/reports/snapshots'),
      ]);
      setReport(repRes.report);
      setSnapshots(snapRes.snapshots);
    } catch (err) {
      showToast({ type: 'error', title: 'Failed to compile report', message: err instanceof Error ? err.message : undefined });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadReport(year, month);
  }, [year, month, loadReport]);

  const handleSaveSnapshot = async () => {
    try {
      await apiRequest('/api/reports/snapshot', {
        method: 'POST',
        body: JSON.stringify({ year, month, notes: snapshotNotes || null }),
      });
      showToast({ type: 'success', title: 'Historical report snapshot archived' });
      setSnapshotNotes('');
      const snapRes = await apiRequest<{ snapshots: SnapshotSummary[] }>('/api/reports/snapshots');
      setSnapshots(snapRes.snapshots);
    } catch (err) {
      showToast({ type: 'error', title: 'Save failed', message: err instanceof Error ? err.message : undefined });
    }
  };

  const handleLoadSnapshot = async (id: number) => {
    try {
      const res = await apiRequest<{ snapshot: { report: CompiledReport } }>(`/api/reports/snapshots/${id}`);
      setReport(res.snapshot.report);
      showToast({ type: 'info', title: `Loaded archived report: ${res.snapshot.report.period.label}` });
    } catch {
      showToast({ type: 'error', title: 'Could not load snapshot' });
    }
  };

  const exportPdf = () => {
    if (!report) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.setFillColor(15, 41, 74);
    doc.rect(0, 0, 210, 28, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.text('MUNICIPALITY OF BATO, PROVINCE OF LEYTE', 14, 11);
    doc.setFontSize(10);
    doc.text(`Bato Emergency Response & Monitoring System (BERMS) — ${report.period.label}`, 14, 18);
    doc.setFontSize(8);
    doc.text(`Timezone: ${report.period.timezone} | Generated: ${formatManilaDate(new Date().toISOString())}`, 14, 24);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.text('Executive Summary', 14, 37);

    autoTable(doc, {
      startY: 40,
      head: [['Metric', 'Value']],
      body: [
        ['Total Emergency Incidents', String(report.totals.totalIncidents)],
        ['Resolved / Closed Incidents', String(report.totals.resolvedIncidents)],
        ['Unresolved / Active Incidents', String(report.totals.unresolvedIncidents)],
        ['Total Residents Affected', String(report.totals.totalResidentsAffected)],
        ['Multi-Agency Incidents', String(report.totals.multiAgencyIncidents)],
        ['Average Dispatch Time (min)', report.totals.avgDispatchMinutes !== null ? `${report.totals.avgDispatchMinutes} min` : 'N/A'],
        ['Average Resolution Time (min)', report.totals.avgResolutionMinutes !== null ? `${report.totals.avgResolutionMinutes} min` : 'N/A'],
        [
          `Comparison vs ${report.comparisonWithPrevious.previousLabel}`,
          `${report.comparisonWithPrevious.incidentDelta >= 0 ? '+' : ''}${report.comparisonWithPrevious.incidentDelta} incidents`,
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [15, 41, 74] },
    });

    const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 95;
    doc.text('Incidents by Category', 14, afterSummaryY + 8);
    autoTable(doc, {
      startY: afterSummaryY + 11,
      head: [['Category', 'Incidents', 'Residents Affected']],
      body:
        report.byCategory.length > 0
          ? report.byCategory.map((c) => [c.categoryName, String(c.count), String(c.affectedSum)])
          : [['No incidents recorded in this period', '0', '0']],
      theme: 'striped',
      headStyles: { fillColor: [220, 38, 38] },
    });

    const afterCatY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 140;
    doc.text('Agency Performance Statistics', 14, afterCatY + 8);
    autoTable(doc, {
      startY: afterCatY + 11,
      head: [['Agency', 'Assigned', 'Accepted', 'Declined', 'Resolved', 'Avg Dispatch (m)']],
      body: report.byAgency.map((a) => [
        a.shortName,
        String(a.assignedCount),
        String(a.acceptedCount),
        String(a.declinedCount),
        String(a.resolvedCount),
        a.avgDispatchMinutes !== null ? String(a.avgDispatchMinutes) : '—',
      ]),
      theme: 'grid',
      headStyles: { fillColor: [15, 41, 74] },
    });

    if (report.incidents.length > 0) {
      doc.addPage();
      doc.text(`Incident Log — ${report.period.label}`, 14, 15);
      autoTable(doc, {
        startY: 19,
        head: [['Ref #', 'Category', 'Barangay', 'Status', 'Agencies', 'Reported (Manila)']],
        body: report.incidents.map((i) => [
          i.referenceNumber,
          i.categoryName,
          i.barangayName,
          i.currentStatus,
          i.assignedAgencies,
          formatManilaDate(i.reportedAt),
        ]),
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [15, 41, 74] },
      });
    }

    doc.save(`BERMS-Report-${report.period.year}-${String(report.period.month).padStart(2, '0')}.pdf`);
    showToast({ type: 'success', title: 'PDF Report exported' });
  };

  const exportExcel = () => {
    if (!report) return;
    const wb = XLSX.utils.book_new();

    const summarySheet = XLSX.utils.json_to_sheet([
      { Metric: 'Report Period', Value: report.period.label },
      { Metric: 'Timezone', Value: report.period.timezone },
      { Metric: 'Total Incidents', Value: report.totals.totalIncidents },
      { Metric: 'Resolved / Closed Incidents', Value: report.totals.resolvedIncidents },
      { Metric: 'Unresolved Incidents', Value: report.totals.unresolvedIncidents },
      { Metric: 'Total Residents Affected', Value: report.totals.totalResidentsAffected },
      { Metric: 'Multi-Agency Incidents', Value: report.totals.multiAgencyIncidents },
      { Metric: 'Avg Dispatch Time (min)', Value: report.totals.avgDispatchMinutes ?? 'N/A' },
      { Metric: 'Avg Arrival Time (min)', Value: report.totals.avgArrivalMinutes ?? 'N/A' },
      { Metric: 'Avg Resolution Time (min)', Value: report.totals.avgResolutionMinutes ?? 'N/A' },
    ]);
    XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.byCategory.map((c) => ({
          Category: c.categoryName,
          Incidents: c.count,
          ResidentsAffected: c.affectedSum,
        }))
      ),
      'By Category'
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.byBarangay.map((b) => ({
          Barangay: b.barangayName,
          DistrictType: b.districtType,
          Incidents: b.count,
          ResidentsAffected: b.affectedSum,
        }))
      ),
      'By Barangay'
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.byAgency.map((a) => ({
          Code: a.agencyCode,
          Agency: a.agencyName,
          Assigned: a.assignedCount,
          Accepted: a.acceptedCount,
          Declined: a.declinedCount,
          Resolved: a.resolvedCount,
          AvgDispatchMinutes: a.avgDispatchMinutes ?? 'N/A',
        }))
      ),
      'By Agency'
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.incidents.map((i) => ({
          ReferenceNumber: i.referenceNumber,
          Category: i.categoryName,
          Barangay: i.barangayName,
          Priority: i.priority,
          Status: i.currentStatus,
          AffectedCount: i.affectedCount,
          AssignedAgencies: i.assignedAgencies,
          ReportedAt: i.reportedAt,
          DispatchedAt: i.dispatchedAt || '',
          ArrivedAt: i.arrivedAt || '',
          ResolvedAt: i.resolvedAt || '',
        }))
      ),
      'Incident Log'
    );

    XLSX.writeFile(wb, `BERMS-Report-${report.period.year}-${String(report.period.month).padStart(2, '0')}.xlsx`);
    showToast({ type: 'success', title: 'Excel (.xlsx) Report exported' });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-7 pb-24">
      {/* Header & Controls */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F294A]">Automated Monthly & Yearly Emergency Reports</h1>
          <p className="text-xs text-slate-600">
            Compiled directly from live database records • Municipality of Bato, Leyte (Asia/Manila)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5">
            <Calendar className="h-4 w-4 text-[#0F294A]" />
            <select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
            >
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
            >
              {[2024, 2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={exportPdf}
            disabled={!report}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-700"
          >
            <FileText className="h-4 w-4" /> Export PDF
          </button>
          <button
            onClick={exportExcel}
            disabled={!report}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
          >
            <FileSpreadsheet className="h-4 w-4" /> Export Excel
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" /> Print
          </button>
        </div>
      </div>

      {/* Official Print Header */}
      {report && (
        <div className="rounded-2xl border border-slate-200 bg-[#0F294A] p-5 text-white">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Republic of the Philippines • Municipality of Bato, Province of Leyte
          </p>
          <h2 className="mt-1 text-xl font-extrabold">{report.period.label}</h2>
          <p className="text-xs text-slate-300">
            Timezone: {report.period.timezone} • Most Common Emergency:{' '}
            <strong>{report.byCategory[0]?.categoryName || 'None recorded'}</strong>
          </p>
        </div>
      )}

      {loading || !report ? (
        <p className="py-12 text-center text-sm text-slate-500">Compiling emergency statistics from database...</p>
      ) : (
        <>
          {/* KPI Cards + Period Comparison */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Total Incidents</p>
              <p className="mt-1 text-2xl font-extrabold text-[#0F294A]">{report.totals.totalIncidents}</p>
              <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                {report.comparisonWithPrevious.incidentDelta >= 0 ? (
                  <TrendingUp className="h-3 w-3 text-red-600" />
                ) : (
                  <TrendingDown className="h-3 w-3 text-emerald-600" />
                )}
                {report.comparisonWithPrevious.incidentDelta >= 0 ? '+' : ''}
                {report.comparisonWithPrevious.incidentDelta} vs {report.comparisonWithPrevious.previousLabel}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Resolved / Closed</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-700">{report.totals.resolvedIncidents}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Unresolved</p>
              <p className="mt-1 text-2xl font-extrabold text-red-600">{report.totals.unresolvedIncidents}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Residents Affected</p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900">{report.totals.totalResidentsAffected}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Multi-Agency</p>
              <p className="mt-1 text-2xl font-extrabold text-indigo-700">{report.totals.multiAgencyIncidents}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Avg Dispatch / Resolve</p>
              <p className="mt-1 text-lg font-extrabold text-slate-900">
                {report.totals.avgDispatchMinutes ?? '—'}m / {report.totals.avgResolutionMinutes ?? '—'}m
              </p>
            </div>
          </div>

          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-extrabold text-[#0F294A]">Emergency Occurrences Trend</h3>
              <div className="mt-3 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={report.byDate}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Area type="monotone" dataKey="count" name="Total Incidents" stroke="#0F294A" fill="#93C5FD" />
                    <Area type="monotone" dataKey="resolvedCount" name="Resolved" stroke="#059669" fill="#A7F3D0" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-extrabold text-[#0F294A]">Incidents by Category</h3>
              {report.byCategory.length > 0 ? (
                <div className="mt-3 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.byCategory}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="categoryName" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="count" name="Incidents">
                        {report.byCategory.map((c, idx) => (
                          <Cell key={idx} fill={c.color || '#DC2626'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="py-20 text-center text-xs text-slate-500">No incidents recorded for this period.</p>
              )}
            </div>
          </div>

          {/* Agency Performance & Barangay Tables */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
              <h3 className="mb-3 text-sm font-extrabold text-[#0F294A]">Agency Performance Statistics</h3>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2">Agency</th>
                    <th className="py-2">Assigned</th>
                    <th className="py-2">Accepted</th>
                    <th className="py-2">Declined</th>
                    <th className="py-2">Resolved</th>
                    <th className="py-2">Avg Dispatch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.byAgency.map((a) => (
                    <tr key={a.agencyId}>
                      <td className="py-2 font-bold text-slate-900">{a.shortName}</td>
                      <td className="py-2">{a.assignedCount}</td>
                      <td className="py-2 text-emerald-700 font-semibold">{a.acceptedCount}</td>
                      <td className="py-2 text-red-600">{a.declinedCount}</td>
                      <td className="py-2 font-bold">{a.resolvedCount}</td>
                      <td className="py-2">{a.avgDispatchMinutes !== null ? `${a.avgDispatchMinutes}m` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
              <h3 className="mb-3 text-sm font-extrabold text-[#0F294A]">Incidents by Barangay</h3>
              {report.byBarangay.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">No barangay incidents in this period.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2">Barangay</th>
                      <th className="py-2">District Type</th>
                      <th className="py-2">Incidents</th>
                      <th className="py-2">Affected</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.byBarangay.map((b) => (
                      <tr key={b.barangayId}>
                        <td className="py-2 font-bold text-slate-900">{b.barangayName}</td>
                        <td className="py-2">{b.districtType}</td>
                        <td className="py-2 font-bold">{b.count}</td>
                        <td className="py-2">{b.affectedSum}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Save Historical Snapshot & View Archive */}
          <div className="no-print grid gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-[#0F294A]">
                <Archive className="h-4 w-4" /> Archive Official Report Snapshot
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Save a permanent point-in-time record of {report.period.label} in the database.
              </p>
              <textarea
                rows={2}
                value={snapshotNotes}
                onChange={(e) => setSnapshotNotes(e.target.value)}
                placeholder="Optional administrative remarks for this monthly/yearly report..."
                className="mt-3 w-full rounded-xl border border-slate-300 p-2.5 text-xs"
              />
              <button
                onClick={handleSaveSnapshot}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#0F294A] px-4 py-2 text-xs font-bold text-white hover:bg-[#173a66]"
              >
                <Download className="h-4 w-4" /> Save Official Snapshot
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
              <h3 className="text-sm font-extrabold text-[#0F294A]">Historical Archived Reports ({snapshots.length})</h3>
              <div className="mt-3 max-h-48 divide-y divide-slate-100 overflow-y-auto text-xs">
                {snapshots.length === 0 ? (
                  <p className="py-6 text-center text-slate-500">No archived report snapshots saved yet.</p>
                ) : (
                  snapshots.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="font-bold text-slate-900">
                          {MONTHS.find((m) => m.value === s.report_month)?.label} {s.report_year}
                        </p>
                        <p className="text-slate-500">
                          Saved {formatManilaDate(s.generated_at)} by {s.generated_by_name || 'Admin'}
                        </p>
                      </div>
                      <button
                        onClick={() => handleLoadSnapshot(s.id)}
                        className="rounded-lg border border-slate-300 px-3 py-1 font-bold text-[#0F294A] hover:bg-slate-50"
                      >
                        Load
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
