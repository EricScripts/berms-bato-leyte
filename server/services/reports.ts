import type { DatabaseSync } from 'node:sqlite';

export interface CompiledReport {
  period: {
    year: number;
    month: number; // 0 = Full Year, 1..12 = Specific Month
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
  byCategory: Array<{
    categoryId: number;
    categoryName: string;
    color: string;
    count: number;
    affectedSum: number;
  }>;
  byBarangay: Array<{
    barangayId: number;
    barangayName: string;
    districtType: string;
    count: number;
    affectedSum: number;
  }>;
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
  byDate: Array<{
    dateKey: string;
    label: string;
    count: number;
    resolvedCount: number;
  }>;
  byStatus: Array<{ status: string; count: number }>;
  byPriority: Array<{ priority: string; count: number }>;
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

const MONTH_NAMES = [
  'Full Year',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getPeriodBounds(year: number, month: number): { startIso: string; endIso: string; label: string } {
  if (month === 0) {
    return {
      startIso: `${year}-01-01T00:00:00+08:00`,
      endIso: `${year + 1}-01-01T00:00:00+08:00`,
      label: `Annual Report ${year}`,
    };
  }
  const mStr = String(month).padStart(2, '0');
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nmStr = String(nextMonth).padStart(2, '0');
  return {
    startIso: `${year}-${mStr}-01T00:00:00+08:00`,
    endIso: `${nextYear}-${nmStr}-01T00:00:00+08:00`,
    label: `${MONTH_NAMES[month]} ${year}`,
  };
}

function minutesBetween(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const diff = (new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000;
  if (!Number.isFinite(diff) || diff < 0) return null;
  return diff;
}

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const total = nums.reduce((a, b) => a + b, 0);
  return Math.round((total / nums.length) * 10) / 10;
}

export function compileReportData(db: DatabaseSync, year: number, month: number): CompiledReport {
  const { startIso, endIso, label } = getPeriodBounds(year, month);
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();

  const allIncidents = db
    .prepare(
      `SELECT
        ei.id,
        ei.reference_number,
        ei.category_id,
        ec.name AS category_name,
        ec.color AS category_color,
        ei.barangay_id,
        b.name AS barangay_name,
        b.district_type,
        ei.affected_count,
        ei.priority,
        ei.current_status,
        ei.reported_at,
        ei.dispatched_at,
        ei.arrived_at,
        ei.resolved_at,
        ei.closed_at
      FROM emergency_incidents ei
      JOIN emergency_categories ec ON ec.id = ei.category_id
      JOIN barangays b ON b.id = ei.barangay_id
      ORDER BY ei.reported_at DESC`
    )
    .all() as Array<{
    id: number;
    reference_number: string;
    category_id: number;
    category_name: string;
    category_color: string;
    barangay_id: number;
    barangay_name: string;
    district_type: string;
    affected_count: number;
    priority: string;
    current_status: string;
    reported_at: string;
    dispatched_at: string | null;
    arrived_at: string | null;
    resolved_at: string | null;
    closed_at: string | null;
  }>;

  const periodIncidents = allIncidents.filter((inc) => {
    const t = new Date(inc.reported_at).getTime();
    return t >= startMs && t < endMs;
  });

  // Previous period bounds for comparison
  const prevYear = month === 0 ? year - 1 : month === 1 ? year - 1 : year;
  const prevMonth = month === 0 ? 0 : month === 1 ? 12 : month - 1;
  const prevBounds = getPeriodBounds(prevYear, prevMonth);
  const prevStartMs = new Date(prevBounds.startIso).getTime();
  const prevEndMs = new Date(prevBounds.endIso).getTime();
  const prevIncidents = allIncidents.filter((inc) => {
    const t = new Date(inc.reported_at).getTime();
    return t >= prevStartMs && t < prevEndMs;
  });

  // Assignments for incidents in period
  const assignments = db
    .prepare(
      `SELECT
        ia.incident_id,
        ia.agency_id,
        ia.acceptance_status,
        ia.assigned_at,
        ia.responded_at,
        ia.dispatched_at,
        ia.resolved_at,
        ea.code AS agency_code,
        ea.name AS agency_name,
        ea.short_name
      FROM incident_assignments ia
      JOIN emergency_agencies ea ON ea.id = ia.agency_id`
    )
    .all() as Array<{
    incident_id: number;
    agency_id: number;
    acceptance_status: string;
    assigned_at: string;
    responded_at: string | null;
    dispatched_at: string | null;
    resolved_at: string | null;
    agency_code: string;
    agency_name: string;
    short_name: string;
  }>;

  const periodIds = new Set(periodIncidents.map((i) => i.id));
  const periodAssignments = assignments.filter((a) => periodIds.has(a.incident_id));

  const assignmentsByIncident = new Map<number, typeof periodAssignments>();
  for (const a of periodAssignments) {
    const list = assignmentsByIncident.get(a.incident_id) || [];
    list.push(a);
    assignmentsByIncident.set(a.incident_id, list);
  }

  let resolvedIncidents = 0;
  let closedIncidents = 0;
  let totalResidentsAffected = 0;
  let multiAgencyIncidents = 0;
  const dispatchMins: number[] = [];
  const arrivalMins: number[] = [];
  const resolutionMins: number[] = [];

  const catMap = new Map<number, { categoryId: number; categoryName: string; color: string; count: number; affectedSum: number }>();
  const brgyMap = new Map<number, { barangayId: number; barangayName: string; districtType: string; count: number; affectedSum: number }>();
  const statusMap = new Map<string, number>();
  const priorityMap = new Map<string, number>();
  const dateMap = new Map<string, { dateKey: string; label: string; count: number; resolvedCount: number }>();

  // Pre-populate date buckets for clean chart continuity
  if (month === 0) {
    for (let m = 1; m <= 12; m++) {
      const key = `${year}-${String(m).padStart(2, '0')}`;
      dateMap.set(key, { dateKey: key, label: MONTH_NAMES[m].slice(0, 3), count: 0, resolvedCount: 0 });
    }
  } else {
    const daysInMonth = new Date(year, month, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      dateMap.set(key, { dateKey: key, label: `${MONTH_NAMES[month].slice(0, 3)} ${d}`, count: 0, resolvedCount: 0 });
    }
  }

  for (const inc of periodIncidents) {
    const isResolvedOrClosed = inc.current_status === 'Resolved' || inc.current_status === 'Closed';
    if (inc.current_status === 'Resolved') resolvedIncidents += 1;
    if (inc.current_status === 'Closed') closedIncidents += 1;
    totalResidentsAffected += inc.affected_count || 0;

    const incAssigns = assignmentsByIncident.get(inc.id) || [];
    const uniqueAgencies = new Set(incAssigns.filter((a) => a.acceptance_status !== 'reassigned').map((a) => a.agency_id));
    if (uniqueAgencies.size >= 2) multiAgencyIncidents += 1;

    const dm = minutesBetween(inc.reported_at, inc.dispatched_at);
    if (dm !== null) dispatchMins.push(dm);
    const am = minutesBetween(inc.reported_at, inc.arrived_at);
    if (am !== null) arrivalMins.push(am);
    const rm = minutesBetween(inc.reported_at, inc.resolved_at);
    if (rm !== null) resolutionMins.push(rm);

    const cEntry = catMap.get(inc.category_id) || {
      categoryId: inc.category_id,
      categoryName: inc.category_name,
      color: inc.category_color,
      count: 0,
      affectedSum: 0,
    };
    cEntry.count += 1;
    cEntry.affectedSum += inc.affected_count || 0;
    catMap.set(inc.category_id, cEntry);

    const bEntry = brgyMap.get(inc.barangay_id) || {
      barangayId: inc.barangay_id,
      barangayName: inc.barangay_name,
      districtType: inc.district_type,
      count: 0,
      affectedSum: 0,
    };
    bEntry.count += 1;
    bEntry.affectedSum += inc.affected_count || 0;
    brgyMap.set(inc.barangay_id, bEntry);

    statusMap.set(inc.current_status, (statusMap.get(inc.current_status) || 0) + 1);
    priorityMap.set(inc.priority, (priorityMap.get(inc.priority) || 0) + 1);

    // Date key in Asia/Manila (+08:00 stored prefix YYYY-MM-DD...)
    const dateKey = month === 0 ? inc.reported_at.slice(0, 7) : inc.reported_at.slice(0, 10);
    const dEntry = dateMap.get(dateKey);
    if (dEntry) {
      dEntry.count += 1;
      if (isResolvedOrClosed) dEntry.resolvedCount += 1;
    }
  }

  // Agency performance across all active agencies
  const agencies = db
    .prepare(`SELECT id, code, name, short_name FROM emergency_agencies WHERE is_active = 1 ORDER BY sort_order ASC`)
    .all() as Array<{ id: number; code: string; name: string; short_name: string }>;

  const byAgency = agencies.map((ag) => {
    const agAssigns = periodAssignments.filter((a) => a.agency_id === ag.id);
    const uniqueIncidentIds = new Set(agAssigns.map((a) => a.incident_id));
    const acceptedCount = agAssigns.filter((a) => a.acceptance_status === 'accepted').length;
    const declinedCount = agAssigns.filter((a) => a.acceptance_status === 'declined').length;
    const resolvedCount = agAssigns.filter((a) => {
      const inc = periodIncidents.find((i) => i.id === a.incident_id);
      return inc && (inc.current_status === 'Resolved' || inc.current_status === 'Closed') && a.acceptance_status === 'accepted';
    }).length;
    const agDispatchMins: number[] = [];
    for (const a of agAssigns) {
      const m = minutesBetween(a.assigned_at, a.dispatched_at);
      if (m !== null) agDispatchMins.push(m);
    }
    return {
      agencyId: ag.id,
      agencyCode: ag.code,
      agencyName: ag.name,
      shortName: ag.short_name,
      assignedCount: uniqueIncidentIds.size,
      acceptedCount,
      declinedCount,
      resolvedCount,
      avgDispatchMinutes: avg(agDispatchMins),
    };
  });

  const totalIncidents = periodIncidents.length;
  const totalResolvedAndClosed = resolvedIncidents + closedIncidents;
  const unresolvedIncidents = totalIncidents - totalResolvedAndClosed;
  const prevTotal = prevIncidents.length;
  const prevResolved = prevIncidents.filter(
    (i) => i.current_status === 'Resolved' || i.current_status === 'Closed'
  ).length;
  const incidentDelta = totalIncidents - prevTotal;
  const incidentDeltaPercent =
    prevTotal > 0 ? Math.round(((totalIncidents - prevTotal) / prevTotal) * 1000) / 10 : null;

  return {
    period: {
      year,
      month,
      label,
      startIso,
      endIso,
      timezone: 'Asia/Manila',
    },
    totals: {
      totalIncidents,
      resolvedIncidents: totalResolvedAndClosed,
      closedIncidents,
      unresolvedIncidents,
      totalResidentsAffected,
      multiAgencyIncidents,
      avgDispatchMinutes: avg(dispatchMins),
      avgArrivalMinutes: avg(arrivalMins),
      avgResolutionMinutes: avg(resolutionMins),
    },
    comparisonWithPrevious: {
      previousLabel: prevBounds.label,
      previousTotalIncidents: prevTotal,
      incidentDelta,
      incidentDeltaPercent,
      previousResolvedIncidents: prevResolved,
      resolvedDelta: totalResolvedAndClosed - prevResolved,
    },
    byCategory: Array.from(catMap.values()).sort((a, b) => b.count - a.count),
    byBarangay: Array.from(brgyMap.values()).sort((a, b) => b.count - a.count),
    byAgency,
    byDate: Array.from(dateMap.values()),
    byStatus: Array.from(statusMap.entries()).map(([status, count]) => ({ status, count })),
    byPriority: Array.from(priorityMap.entries()).map(([priority, count]) => ({ priority, count })),
    incidents: periodIncidents.map((inc) => {
      const incAssigns = assignmentsByIncident.get(inc.id) || [];
      const names = Array.from(new Set(incAssigns.map((a) => `${a.short_name} (${a.acceptance_status})`)));
      return {
        id: inc.id,
        referenceNumber: inc.reference_number,
        categoryName: inc.category_name,
        barangayName: inc.barangay_name,
        priority: inc.priority,
        currentStatus: inc.current_status,
        affectedCount: inc.affected_count,
        assignedAgencies: names.join(', ') || 'Unassigned',
        reportedAt: inc.reported_at,
        dispatchedAt: inc.dispatched_at,
        arrivedAt: inc.arrived_at,
        resolvedAt: inc.resolved_at,
      };
    }),
  };
}
