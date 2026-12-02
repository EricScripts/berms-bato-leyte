import React, { useState } from 'react';
import {
  AlertCircle,
  Building2,
  Clock,
  Copy,
  Info,
  MapPin,
  PhoneCall,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../api/client';
import type { AgencyWithContact } from '../types';

export function HotlinesPage() {
  const { bootstrap, user } = useAuth();
  const { showToast } = useToast();
  const [incidentRef, setIncidentRef] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const agencies = bootstrap?.agencies || [];

  const logCallActivity = async (
    agency: AgencyWithContact,
    channel: 'tel_link_initiated' | 'desktop_number_copied'
  ) => {
    try {
      await apiRequest('/api/public/calls', {
        method: 'POST',
        body: JSON.stringify({
          agencyId: agency.id,
          callerName: user?.fullName || null,
          callerPhone: user?.phone || null,
          incidentReference: incidentRef.trim() || null,
          channel,
          notes:
            channel === 'tel_link_initiated'
              ? `User clicked Call Emergency (${agency.short_name})`
              : `User copied hotline number (${agency.short_name})`,
        }),
      });
    } catch {
      // Non-blocking audit log
    }
  };

  const handleCopy = async (agency: AgencyWithContact) => {
    if (!agency.phone_number) return;
    try {
      await navigator.clipboard.writeText(agency.phone_number);
      setCopiedId(agency.id);
      setTimeout(() => setCopiedId(null), 2500);
      await logCallActivity(agency, 'desktop_number_copied');
      showToast({
        type: 'success',
        title: `Copied ${agency.short_name} number`,
        message: agency.phone_number,
      });
    } catch {
      showToast({ type: 'error', title: 'Unable to copy to clipboard' });
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F294A] sm:text-3xl">
            Emergency Hotline & Contact Directory
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Official emergency response agencies serving the Municipality of Bato, Leyte.
          </p>
        </div>

        <a
          href={`tel:${bootstrap?.settings.nationalEmergencyHotline || '911'}`}
          className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-base font-extrabold text-white shadow-lg hover:bg-red-700"
        >
          <PhoneCall className="h-5 w-5" />
          Dial {bootstrap?.settings.nationalEmergencyHotline || '911'} (National Emergency)
        </a>
      </div>

      {/* Optional Incident Reference + Privacy/Telephony Disclosure */}
      <div className="mt-6 grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-12">
        <div className="sm:col-span-5">
          <label className="block text-xs font-bold text-slate-700">
            Related Incident Reference # (Optional when calling)
          </label>
          <input
            type="text"
            value={incidentRef}
            onChange={(e) => setIncidentRef(e.target.value)}
            placeholder="e.g., BERMS-202611-0001-XXXX"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
          />
        </div>
        <div className="flex items-start gap-2.5 rounded-xl bg-blue-50 p-3 text-xs text-blue-950 sm:col-span-7">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
          <p>
            <strong>Call Activity Transparency:</strong> On mobile devices, tapping <strong>CALL</strong> opens your
            phone&apos;s dialer directly. On desktop, you can copy the number. BERMS logs when you initiate a call or
            copy a hotline from this portal; standard web browsers do not record phone call audio.
          </p>
        </div>
      </div>

      {/* Agency Cards */}
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        {agencies.map((ag) => {
          const cleanTel = (ag.phone_number || '').replace(/[^\d+]/g, '');
          return (
            <div
              key={ag.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 min-w-[48px] shrink-0 items-center justify-center rounded-xl bg-[#0F294A] px-2 text-white font-extrabold text-xs">
                      {ag.code}
                    </div>
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">{ag.name}</h2>
                      <p className="text-xs font-semibold text-blue-800">{ag.short_name}</p>
                    </div>
                  </div>
                </div>

                {ag.is_placeholder === 1 && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      <strong>Placeholder Number:</strong> An administrator should replace this with the verified
                      official {ag.short_name} hotline before live municipal deployment.
                    </span>
                  </div>
                )}

                <div className="mt-4 rounded-xl bg-slate-50 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {ag.contact_label || 'Official Emergency Contact'}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tracking-tight text-red-700">
                    {ag.phone_number || 'Not configured'}
                  </p>
                  {ag.alt_phone_number && (
                    <p className="mt-1 font-mono text-sm font-bold text-slate-800">
                      Alt:{' '}
                      <a
                        href={`tel:${ag.alt_phone_number.replace(/[^\d+]/g, '')}`}
                        onClick={() => logCallActivity(ag, 'tel_link_initiated')}
                        className="text-red-700 hover:underline"
                      >
                        {ag.alt_phone_number}
                      </a>
                    </p>
                  )}
                  {ag.contact_person && (
                    <p className="mt-1 text-xs text-slate-600">Contact Office/Person: {ag.contact_person}</p>
                  )}
                </div>

                <dl className="mt-4 space-y-2 text-xs text-slate-600">
                  <div className="flex items-start gap-2">
                    <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span>
                      <strong className="text-slate-800">Office:</strong> {ag.office_address}
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span>
                      <strong className="text-slate-800">Coverage:</strong> {ag.coverage_area}
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span>
                      <strong className="text-slate-800">Services:</strong> {ag.services}
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span>
                      <strong className="text-slate-800">Hours:</strong> {ag.operating_hours}
                    </span>
                  </div>
                </dl>
              </div>

              <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                {cleanTel && (
                  <a
                    href={`tel:${cleanTel}`}
                    onClick={() => logCallActivity(ag, 'tel_link_initiated')}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-extrabold text-white shadow hover:bg-red-700"
                  >
                    <PhoneCall className="h-4 w-4" />
                    CALL {ag.short_name}
                  </a>
                )}
                {ag.phone_number && (
                  <button
                    type="button"
                    onClick={() => handleCopy(ag)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
                  >
                    <Copy className="h-4 w-4" />
                    {copiedId === ag.id ? 'Copied!' : 'Copy Number'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
