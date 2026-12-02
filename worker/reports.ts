import type { D1Database } from '@cloudflare/workers-types';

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

function getPeriodBounds(year: number, month: number) {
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
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
}

export async function compileD1ReportData(db: D1Database, year: number, month: number) {
  const { startIso, endIso, label } = getPeriodBounds(year, month);
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();

  const incRes = await db
    .prepare(
      `SELECT
        ei.id, ei.reference_number, ei.category_id, ec.name AS category_name, ec.color AS category_color,
        ei.barangay_id, b.name AS barangay_name, b.district_type, ei.affected_count, ei.priority,
        ei.current_status, ei.reported_at, ei.dispatched_at, ei.arrived_at, ei.resolved_at, ei.closed_at
       FROM emergency_incidents ei
       JOIN emergency_categories ec ON ec.id = ei.category_id
       JOIN barangays b ON b.id = ei.barangay_id
       ORDER BY ei.reported_at DESC`
    )
    .all<Record<string, unknown>>();

  const allIncidents = incRes.results || [];
  const periodIncidents = allIncidents.filter((inc) => {
    const t = new Date(String(inc.reported_at)).getTime();
    return t >= startMs && t < endMs;
  });

  const prevYear = month === 0 ? year - 1 : month === 1 ? year - 1 : year;
  const prevMonth = month === 0 ? 0 : month === 1 ? 12 : month - 1;
  const prevBounds = getPeriodBounds(prevYear, prevMonth);
  const prevStartMs = new Date(prevBounds.startIso).getTime();
  const prevEndMs = new Date(prevBounds.endIso).getTime();
  const prevIncidents = allIncidents.filter((inc) => {
    const t = new Date(String(inc.reported_at)).getTime();
    return t >= prevStartMs && t < prevEndMs;
  });

  const assignRes = await db
    .prepare(
      `SELECT ia.incident_id, ia.agency_id, ia.acceptance_status, ia.assigned_at, ia.dispatched_at,
              ea.code AS agency_code, ea.name AS agency_name, ea.short_name
       FROM incident_assignments ia
       JOIN emergency_agencies ea ON ea.id = ia.agency_id`
    )
    .all<Record<string, unknown>>();

  const periodIds = new Set(periodIncidents.map((i) => Number(i.id)));
  const periodAssignments = (assignRes.results || []).filter((a) => periodIds.has(Number(a.incident_id)));
  const assignmentsByIncident = new Map<number, Array<Record<string, unknown>>>();
  for (const a of periodAssignments) {
    const id = Number(a.incident_id);
    const list = assignmentsByIncident.get(id) || [];
    list.push(a);
    assignmentsByIncident.set(id, list);
  }

  let resolvedCount = 0;
  let closedCount = 0;
  let totalAffected = 0;
  let multiAgency = 0;
  const dispatchMins: number[] = [];
  const arrivalMins: number[] = [];
  const resolutionMins: number[] = [];

  const catMap = new Map<number, { categoryId: number; categoryName: string; color: string; count: number; affectedSum: number }>();
  const brgyMap = new Map<number, { barangayId: number; barangayName: string; districtType: string; count: number; affectedSum: number }>();
  const dateMap = new Map<string, { dateKey: string; label: string; count: number; resolvedCount: number }>();

  if (month === 0) {
    for (let m = 1; m <= 12; m++) {
      const key = `${year}-${String(m).padStart(2, '0')}`;
      dateMap.set(key, { dateKey: key, label: MONTH_NAMES[m].slice(0, 3), count: 0, resolvedCount: 0 });
    }
  } else {
    const days = new Date(year, month, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const key = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      dateMap.set(key, { dateKey: key, label: `${MONTH_NAMES[month].slice(0, 3)} ${d}`, count: 0, resolvedCount: 0 });
    }
  }

  for (const inc of periodIncidents) {
    const st = String(inc.current_status);
    const isDone = st === 'Resolved' || st === 'Closed';
    if (st === 'Resolved') resolvedCount++;
    if (st === 'Closed') closedCount++;
    const aff = Number(inc.affected_count || 0);
    totalAffected += aff;

    const incAssigns = assignmentsByIncident.get(Number(inc.id)) || [];
    const uniq = new Set(incAssigns.filter((a) => a.acceptance_status !== 'reassigned').map((a) => Number(a.agency_id)));
    if (uniq.size >= 2) multiAgency++;

    const dm = minutesBetween(String(inc.reported_at), inc.dispatched_at ? String(inc.dispatched_at) : null);
    if (dm !== null) dispatchMins.push(dm);
    const am = minutesBetween(String(inc.reported_at), inc.arrived_at ? String(inc.arrived_at) : null);
    if (am !== null) arrivalMins.push(am);
    const rm = minutesBetween(String(inc.reported_at), inc.resolved_at ? String(inc.resolved_at) : null);
    if (rm !== null) resolutionMins.push(rm);

    const cid = Number(inc.category_id);
    const ce = catMap.get(cid) || {
      categoryId: cid,
      categoryName: String(inc.category_name),
      color: String(inc.category_color),
      count: 0,
      affectedSum: 0,
    };
    ce.count++;
    ce.affectedSum += aff;
    catMap.set(cid, ce);

    const bid = Number(inc.barangay_id);
    const be = brgyMap.get(bid) || {
      barangayId: bid,
      barangayName: String(inc.barangay_name),
      districtType: String(inc.district_type),
      count: 0,
      affectedSum: 0,
    };
    be.count++;
    be.affectedSum += aff;
    brgyMap.set(bid, be);

    const dk = month === 0 ? String(inc.reported_at).slice(0, 7) : String(inc.reported_at).slice(0, 10);
    const de = dateMap.get(dk);
    if (de) {
      de.count++;
      if (isDone) de.resolvedCount++;
    }
  }

  const agRes = await db
    .prepare('SELECT id, code, name, short_name FROM emergency_agencies WHERE is_active = 1 ORDER BY sort_order ASC')
    .all<{ id: number; code: string; name: string; short_name: string }>();

  const byAgency = (agRes.results || []).map((ag) => {
    const aa = periodAssignments.filter((a) => Number(a.agency_id) === ag.id);
    const uniqInc = new Set(aa.map((a) => Number(a.incident_id)));
    const accepted = aa.filter((a) => a.acceptance_status === 'accepted').length;
    const declined = aa.filter((a) => a.acceptance_status === 'declined').length;
    const resolved = aa.filter((a) => {
      const inc = periodIncidents.find((i) => Number(i.id) === Number(a.incident_id));
      return inc && (inc.current_status === 'Resolved' || inc.current_status === 'Closed') && a.acceptance_status === 'accepted';
    }).length;
    const dm: number[] = [];
    for (const a of aa) {
      const m = minutesBetween(String(a.assigned_at), a.dispatched_at ? String(a.dispatched_at) : null);
      if (m !== null) dm.push(m);
    }
    return {
      agencyId: ag.id,
      agencyCode: ag.code,
      agencyName: ag.name,
      shortName: ag.short_name,
      assignedCount: uniqInc.size,
      acceptedCount: accepted,
      declinedCount: declined,
      resolvedCount: resolved,
      avgDispatchMinutes: avg(dm),
    };
  });

  const totalIncidents = periodIncidents.length;
  const totalResolved = resolvedCount + closedCount;
  const prevTotal = prevIncidents.length;
  const prevResolved = prevIncidents.filter(
    (i) => i.current_status === 'Resolved' || i.current_status === 'Closed'
  ).length;

  return {
    period: { year, month, label, startIso, endIso, timezone: 'Asia/Manila' },
    totals: {
      totalIncidents,
      resolvedIncidents: totalResolved,
      closedIncidents: closedCount,
      unresolvedIncidents: totalIncidents - totalResolved,
      totalResidentsAffected: totalAffected,
      multiAgencyIncidents: multiAgency,
      avgDispatchMinutes: avg(dispatchMins),
      avgArrivalMinutes: avg(arrivalMins),
      avgResolutionMinutes: avg(resolutionMins),
    },
    comparisonWithPrevious: {
      previousLabel: prevBounds.label,
      previousTotalIncidents: prevTotal,
      incidentDelta: totalIncidents - prevTotal,
      incidentDeltaPercent: prevTotal > 0 ? Math.round(((totalIncidents - prevTotal) / prevTotal) * 1000) / 10 : null,
      previousResolvedIncidents: prevResolved,
      resolvedDelta: totalResolved - prevResolved,
    },
    byCategory: Array.from(catMap.values()).sort((a, b) => b.count - a.count),
    byBarangay: Array.from(brgyMap.values()).sort((a, b) => b.count - a.count),
    byAgency,
    byDate: Array.from(dateMap.values()),
    incidents: periodIncidents.map((inc) => {
      const ia = assignmentsByIncident.get(Number(inc.id)) || [];
      const names = Array.from(new Set(ia.map((a) => `${a.short_name} (${a.acceptance_status})`)));
      return {
        id: Number(inc.id),
        referenceNumber: String(inc.reference_number),
        categoryName: String(inc.category_name),
        barangayName: String(inc.barangay_name),
        priority: String(inc.priority),
        currentStatus: String(inc.current_status),
        affectedCount: Number(inc.affected_count),
        assignedAgencies: names.join(', ') || 'Unassigned',
        reportedAt: String(inc.reported_at),
        dispatchedAt: inc.dispatched_at ? String(inc.dispatched_at) : null,
        arrivedAt: inc.arrived_at ? String(inc.arrived_at) : null,
        resolvedAt: inc.resolved_at ? String(inc.resolved_at) : null,
      };
    }),
  };
}
