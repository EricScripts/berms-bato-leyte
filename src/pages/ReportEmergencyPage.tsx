import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Crosshair,
  Info,
  PhoneCall,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../api/client';
import { formatManilaDate } from '../components/Badges';

interface ReportSuccess {
  id: number;
  referenceNumber: string;
  trackingPin: string;
  currentStatus: string;
  reportedAt: string;
  categoryName: string;
  barangayName: string;
  assignedAgencies: Array<{
    agencyId: number;
    agencyCode: string;
    agencyShortName: string;
    isPrimary: boolean;
  }>;
  agencyContacts: Array<{
    id: number;
    code: string;
    name: string;
    short_name: string;
    phone_number: string | null;
    alt_phone_number: string | null;
    is_placeholder: number | null;
  }>;
}

export function ReportEmergencyPage() {
  const { bootstrap, user } = useAuth();
  const { showToast } = useToast();

  const [categoryId, setCategoryId] = useState<string>('');
  const [barangayId, setBarangayId] = useState<string>('');
  const [locationDetails, setLocationDetails] = useState('');
  const [description, setDescription] = useState('');
  const [reporterName, setReporterName] = useState(user?.fullName || '');
  const [reporterPhone, setReporterPhone] = useState(user?.phone || '');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [affectedCount, setAffectedCount] = useState(1);
  const [latitude, setLatitude] = useState<string>('');
  const [longitude, setLongitude] = useState<string>('');
  const [gpsStatus, setGpsStatus] = useState<string>('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [privacyConsent, setPrivacyConsent] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ReportSuccess | null>(null);

  const allowAnonymous = bootstrap?.settings.allowAnonymousReports ?? true;

  const captureGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation is not supported by your browser.');
      return;
    }
    setGpsStatus('Acquiring GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setGpsStatus(`GPS captured (±${Math.round(pos.coords.accuracy)}m accuracy)`);
      },
      (err) => {
        setGpsStatus(`Could not read GPS: ${err.message}. You can still select your Barangay below.`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []).slice(0, 5);
    setPhotos(selected);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryId || !barangayId) {
      showToast({ type: 'error', title: 'Missing fields', message: 'Please select an emergency category and barangay.' });
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('categoryId', categoryId);
      formData.append('barangayId', barangayId);
      formData.append('locationDetails', locationDetails);
      formData.append('description', description);
      formData.append('isAnonymous', String(isAnonymous));
      if (!isAnonymous) {
        formData.append('reporterName', reporterName);
        formData.append('reporterPhone', reporterPhone);
      } else if (reporterPhone) {
        formData.append('reporterPhone', reporterPhone);
      }
      formData.append('affectedCount', String(affectedCount));
      if (latitude && longitude) {
        formData.append('latitude', latitude);
        formData.append('longitude', longitude);
      }
      formData.append('privacyConsent', String(privacyConsent));
      photos.forEach((f) => formData.append('photos', f));

      const res = await apiRequest<ReportSuccess>('/api/public/incidents', {
        method: 'POST',
        body: formData,
      });
      setResult(res);
      showToast({
        type: 'success',
        title: 'Emergency Report Submitted',
        message: `Reference: ${res.referenceNumber}`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Submission Failed',
        message: err instanceof Error ? err.message : 'Please check your input and try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-8 pb-24">
        <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-lg">
          <div className="bg-emerald-700 px-6 py-5 text-white">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-8 w-8 shrink-0" />
              <div>
                <h1 className="text-xl font-extrabold">Emergency Report Received</h1>
                <p className="text-xs text-emerald-100">
                  Recorded on {formatManilaDate(result.reportedAt)} (Asia/Manila)
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-5 p-6">
            <div className="grid gap-4 rounded-xl border-2 border-[#0F294A] bg-slate-50 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Incident Reference Number</p>
                <p className="mt-1 font-mono text-xl font-extrabold text-[#0F294A]">{result.referenceNumber}</p>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Verification Tracking PIN</p>
                <p className="mt-1 font-mono text-xl font-extrabold text-red-700">{result.trackingPin}</p>
                <p className="text-[11px] text-slate-500">Save this PIN to track your report updates</p>
              </div>
            </div>

            <div className="space-y-2 text-sm">
              <p>
                <span className="font-bold text-slate-700">Emergency Type:</span> {result.categoryName}
              </p>
              <p>
                <span className="font-bold text-slate-700">Barangay:</span> {result.barangayName}
              </p>
              <p>
                <span className="font-bold text-slate-700">Current Status:</span>{' '}
                <span className="inline-block rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-bold text-orange-900">
                  {result.currentStatus}
                </span>
              </p>
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-950">
                <p className="font-bold">Recommended & Notified Department(s):</p>
                <p className="mt-1">
                  {result.assignedAgencies.map((a) => a.agencyShortName).join(', ') || 'BERMS Operations Center'}
                </p>
                <p className="mt-1 opacity-80">
                  Note: The department has been notified in BERMS and is awaiting confirmation by an authorized responder.
                  For immediate life-threatening emergencies, call the hotline directly below.
                </p>
              </div>
            </div>

            {result.agencyContacts.length > 0 && (
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Direct Emergency Contacts
                </h2>
                <div className="mt-2 space-y-2">
                  {result.agencyContacts.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">{c.short_name}</p>
                        <p className="font-mono text-sm font-bold text-red-700">
                          {c.phone_number || 'Contact not configured'}
                        </p>
                        {c.is_placeholder === 1 && (
                          <span className="text-[10px] font-semibold text-amber-700">
                            Placeholder number — replace with official LGU hotline in Admin
                          </span>
                        )}
                      </div>
                      {c.phone_number && (
                        <a
                          href={`tel:${c.phone_number.replace(/[^\d+]/g, '')}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
                        >
                          <PhoneCall className="h-4 w-4" /> Call Now
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to={`/track?ref=${encodeURIComponent(result.referenceNumber)}&pin=${encodeURIComponent(result.trackingPin)}`}
                className="rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#163a66]"
              >
                Track This Incident
              </Link>
              <button
                onClick={() => {
                  setResult(null);
                  setDescription('');
                  setLocationDetails('');
                  setPhotos([]);
                }}
                className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Submit Another Report
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 pb-28 sm:py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F294A] sm:text-3xl">Report an Emergency</h1>
          <p className="text-sm text-slate-600">
            Fast emergency reporting for residents of Bato, Leyte. Fill out the essential details below.
          </p>
        </div>
        <Link
          to="/hotlines"
          className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-red-700"
        >
          <PhoneCall className="h-4 w-4" />
          Call Hotlines
        </Link>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        {/* 1. Emergency Category */}
        <div>
          <label className="block text-sm font-bold text-[#0F294A]">
            1. What is the emergency? <span className="text-red-600">*</span>
          </label>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {(bootstrap?.categories || []).map((cat) => {
              const selected = String(cat.id) === categoryId;
              return (
                <button
                  type="button"
                  key={cat.id}
                  onClick={() => setCategoryId(String(cat.id))}
                  className={`flex flex-col items-start rounded-xl border-2 p-3 text-left transition ${
                    selected
                      ? 'border-red-600 bg-red-50/70 shadow-sm'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className="mb-1.5 inline-block h-2.5 w-8 rounded-full"
                    style={{ backgroundColor: cat.color }}
                  />
                  <span className="text-sm font-bold text-slate-900">{cat.name}</span>
                  <span className="mt-0.5 text-[11px] uppercase text-slate-500">
                    Priority: {cat.default_priority}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Location & GPS */}
        <div className="space-y-4 border-t border-slate-100 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-sm font-bold text-[#0F294A]">
              2. Where is the emergency? <span className="text-red-600">*</span>
            </label>
            <button
              type="button"
              onClick={captureGps}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100"
            >
              <Crosshair className="h-4 w-4" />
              Share My GPS Location
            </button>
          </div>

          {gpsStatus && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">{gpsStatus}</p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Barangay (Bato, Leyte) <span className="text-red-600">*</span>
              </label>
              <select
                required
                value={barangayId}
                onChange={(e) => setBarangayId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm font-medium"
              >
                <option value="">Select Barangay...</option>
                {(bootstrap?.barangays || []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.district_type})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Specific Location / Landmark <span className="text-red-600">*</span>
              </label>
              <input
                required
                type="text"
                value={locationDetails}
                onChange={(e) => setLocationDetails(e.target.value)}
                placeholder="e.g., Near Bato Public Market, Sitio / Purok, Highway Km..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600">GPS Latitude (Optional)</label>
              <input
                type="text"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                placeholder="e.g., 10.3280"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600">GPS Longitude (Optional)</label>
              <input
                type="text"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                placeholder="e.g., 124.7920"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        {/* 3. Incident Details */}
        <div className="space-y-4 border-t border-slate-100 pt-5">
          <label className="block text-sm font-bold text-[#0F294A]">3. Incident Details</label>
          <div>
            <label className="block text-xs font-bold text-slate-700">
              Brief Description <span className="text-red-600">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what happened, injuries, hazards, or urgent assistance needed..."
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">People Affected / Needing Help</label>
              <input
                type="number"
                min={1}
                max={10000}
                value={affectedCount}
                onChange={(e) => setAffectedCount(Math.max(1, Number(e.target.value)))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">Upload Photos / Evidence (Optional, max 5)</label>
              <label className="mt-1 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                <Camera className="h-4 w-4 text-slate-500" />
                <span>{photos.length > 0 ? `${photos.length} photo(s) selected` : 'Take or choose photos (JPG/PNG/WebP)'}</span>
                <Upload className="ml-auto h-4 w-4 text-slate-400" />
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handleFiles} className="hidden" />
              </label>
            </div>
          </div>
        </div>

        {/* 4. Reporter Contact Info */}
        <div className="space-y-4 border-t border-slate-100 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-sm font-bold text-[#0F294A]">4. Your Contact Information</label>
            {allowAnonymous && (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                />
                Submit Anonymously
              </label>
            )}
          </div>

          {!isAnonymous ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-slate-700">Your Name (Optional)</label>
                <input
                  type="text"
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  placeholder="Juan Dela Cruz"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Mobile / Contact Number <span className="text-red-600">*</span>
                </label>
                <input
                  required={!isAnonymous}
                  type="tel"
                  value={reporterPhone}
                  onChange={(e) => setReporterPhone(e.target.value)}
                  placeholder="09XX-XXX-XXXX"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <Info className="mr-1 inline h-4 w-4" />
              Your name will be recorded as <strong>Anonymous Reporter</strong>. Save the generated Reference Number and
              6-digit Tracking PIN after submission to check status updates.
            </div>
          )}
        </div>

        {/* RA 10173 Privacy Consent */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <label className="flex items-start gap-2.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={privacyConsent}
              onChange={(e) => setPrivacyConsent(e.target.checked)}
              className="mt-0.5"
              required
            />
            <span>
              <ShieldCheck className="mr-1 inline h-4 w-4 text-[#0F294A]" />
              <strong>Data Privacy Act of 2012 (RA 10173) Notice:</strong> Information submitted in this emergency report
              will be processed solely by the Municipality of Bato, Leyte and authorized emergency response agencies for
              incident verification, dispatch, and official emergency documentation.
            </span>
          </label>
        </div>

        <button
          disabled={submitting}
          type="submit"
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-6 py-4 text-base font-extrabold text-white shadow-lg transition hover:bg-red-700 disabled:opacity-60"
        >
          <AlertTriangle className="h-5 w-5" />
          {submitting ? 'Submitting Emergency Report...' : 'SUBMIT EMERGENCY REPORT'}
        </button>
      </form>
    </div>
  );
}
