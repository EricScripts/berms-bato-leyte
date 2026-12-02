import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  MapPin,
  PhoneCall,
  Search,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../api/client';
import { formatManilaDate, PriorityBadge, StatusBadge } from '../components/Badges';

interface PublicAdvisories {
  announcements: Array<{
    id: number;
    title: string;
    content: string;
    severity: string;
    created_at: string;
  }>;
  publicIncidents: Array<{
    reference_number: string;
    category_name: string;
    category_color: string;
    barangay_name: string;
    priority: string;
    current_status: string;
    reported_at: string;
  }>;
}

export function HomePage() {
  const { bootstrap, user } = useAuth();
  const [advisories, setAdvisories] = useState<PublicAdvisories | null>(null);

  useEffect(() => {
    apiRequest<PublicAdvisories>('/api/public/advisories')
      .then(setAdvisories)
      .catch(() => {});
  }, []);

  const severityStyles: Record<string, string> = {
    emergency: 'border-red-300 bg-red-50 text-red-950',
    warning: 'border-orange-300 bg-orange-50 text-orange-950',
    advisory: 'border-amber-300 bg-amber-50 text-amber-950',
    info: 'border-blue-200 bg-blue-50 text-blue-950',
  };

  return (
    <div className="pb-24 sm:pb-12">
      {/* Hero Section */}
      <section className="bg-gradient-to-br from-[#0F294A] via-[#133663] to-[#0B1F3A] text-white">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:py-16">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold tracking-wide text-slate-100">
                <MapPin className="h-3.5 w-3.5 text-red-400" />
                Municipality of Bato, Leyte • Official Emergency Portal
              </div>
              <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
                Bato Emergency Response & Monitoring System
              </h1>
              <p className="max-w-2xl text-base text-slate-200 sm:text-lg">
                Report fires, medical emergencies, road accidents, floods, maritime distress, or security incidents
                immediately. Your report is routed directly to authorized municipal response agencies.
              </p>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap">
                <Link
                  to="/report"
                  className="inline-flex items-center justify-center gap-2.5 rounded-xl bg-red-600 px-6 py-4 text-base font-extrabold text-white shadow-lg shadow-red-900/40 transition hover:bg-red-700"
                >
                  <AlertTriangle className="h-5 w-5" />
                  Report Emergency Now
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/hotlines"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-4 text-base font-bold text-white backdrop-blur transition hover:bg-white/20"
                >
                  <PhoneCall className="h-5 w-5 text-red-300" />
                  Emergency Hotlines
                </Link>
                <Link
                  to="/track"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 px-5 py-4 text-base font-semibold text-slate-100 transition hover:bg-white/10"
                >
                  <Search className="h-5 w-5" />
                  Track Report
                </Link>
              </div>
            </div>

            {/* Quick Agency Readiness Card */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur-md">
                <div className="flex items-center justify-between border-b border-white/15 pb-3">
                  <div className="flex items-center gap-2">
                    <Shield className="h-5 w-5 text-red-400" />
                    <h2 className="text-sm font-bold uppercase tracking-wider">Response Agencies in Bato, Leyte</h2>
                  </div>
                  <span className="rounded bg-red-600 px-2 py-0.5 text-xs font-bold">
                    National: {bootstrap?.settings.nationalEmergencyHotline || '911'}
                  </span>
                </div>
                <ul className="mt-3 divide-y divide-white/10 text-sm">
                  {(bootstrap?.agencies || []).map((ag) => (
                    <li key={ag.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <p className="font-bold text-white">{ag.short_name}</p>
                        <p className="text-xs text-slate-300">{ag.operating_hours}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-xs font-bold text-amber-300">
                          {ag.phone_number || 'Not set'}
                        </p>
                        {ag.is_placeholder === 1 && (
                          <span className="text-[10px] text-amber-200/90">Placeholder — Verify in Admin</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/15 pt-3 text-xs text-slate-200">
                  <span>{user ? `Signed in as ${user.fullName}` : 'Authorized Responder or Resident?'}</span>
                  <Link
                    to={
                      user
                        ? user.role === 'admin'
                          ? '/admin'
                          : user.role === 'responder'
                            ? '/responder'
                            : '/resident'
                        : '/login'
                    }
                    className="font-bold text-white underline hover:text-red-300"
                  >
                    {user ? 'Open Dashboard →' : 'Sign In / Register →'}
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <div className="mx-auto max-w-7xl space-y-10 px-4 py-8">
        {/* How BERMS Works */}
        <section>
          <h2 className="text-xl font-extrabold text-[#0F294A]">How Emergency Reporting Works</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-100 font-extrabold text-red-700">
                1
              </div>
              <h3 className="mt-3 font-bold text-slate-900">Submit Report & Location</h3>
              <p className="mt-1 text-sm text-slate-600">
                Select the emergency type, choose your barangay or share GPS coordinates, and attach optional photos.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-100 font-extrabold text-blue-800">
                2
              </div>
              <h3 className="mt-3 font-bold text-slate-900">Department Notification & Acceptance</h3>
              <p className="mt-1 text-sm text-slate-600">
                BERMS recommends and alerts the proper agency (PNP, BFP, MDRRMO, Coast Guard, or MHO). Responders confirm acceptance before dispatch.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100 font-extrabold text-emerald-700">
                3
              </div>
              <h3 className="mt-3 font-bold text-slate-900">Track Live Response Progress</h3>
              <p className="mt-1 text-sm text-slate-600">
                Use your unique Reference Number and Verification PIN to monitor dispatch, on-site arrival, and resolution.
              </p>
            </div>
          </div>
        </section>

        {/* Safety Announcements & Community Advisories */}
        <section className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="flex items-center gap-2">
              <BellRing className="h-5 w-5 text-red-600" />
              <h2 className="text-xl font-extrabold text-[#0F294A]">
                Safety Announcements & Preparedness Advisories
              </h2>
            </div>
            {(advisories?.announcements || bootstrap?.announcements || []).length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
                No active announcements at this time.
              </div>
            ) : (
              (advisories?.announcements || bootstrap?.announcements || []).map((ann) => (
                <div
                  key={ann.id}
                  className={`rounded-xl border p-4 shadow-sm ${severityStyles[ann.severity] || severityStyles.info}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold">{ann.title}</h3>
                    <span className="rounded bg-white/70 px-2 py-0.5 text-[10px] font-bold uppercase">
                      {ann.severity}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed">{ann.content}</p>
                  <p className="mt-2 text-xs opacity-75">{formatManilaDate(ann.created_at)}</p>
                </div>
              ))
            )}
          </div>

          {/* Public Community Advisories & Preparedness Checklist */}
          <div className="space-y-4 lg:col-span-5">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-[#0F294A]" />
              <h2 className="text-xl font-extrabold text-[#0F294A]">Public Community Advisories</h2>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              {!advisories || advisories.publicIncidents.length === 0 ? (
                <p className="text-sm text-slate-600">
                  No active public community-wide emergency advisories posted by municipal administrators.
                </p>
              ) : (
                <div className="space-y-3">
                  {advisories.publicIncidents.map((inc) => (
                    <div key={inc.reference_number} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#0F294A]">{inc.reference_number}</span>
                        <PriorityBadge priority={inc.priority} />
                      </div>
                      <p className="mt-1 text-sm font-semibold text-slate-900">
                        {inc.category_name} — Brgy. {inc.barangay_name}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between">
                        <StatusBadge status={inc.current_status} />
                        <span className="text-[11px] text-slate-500">{formatManilaDate(inc.reported_at)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="font-bold text-[#0F294A]">Emergency Go-Bag Readiness</h3>
              <ul className="mt-2.5 space-y-1.5 text-sm text-slate-600">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  Drinking water (3 days supply) & ready-to-eat food
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  Flashlight, whistle, extra batteries & power bank
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  First aid kit, maintenance medicines & copies of IDs
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  Evacuation routes for coastal or upland barangays
                </li>
              </ul>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
