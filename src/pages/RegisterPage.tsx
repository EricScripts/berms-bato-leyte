import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../api/client';
import type { AuthUser } from '../types';

export function RegisterPage() {
  const { bootstrap, setUserSession } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [role, setRole] = useState<'resident' | 'responder'>('resident');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [barangayId, setBarangayId] = useState('');
  const [addressDetails, setAddressDetails] = useState('');
  const [agencyId, setAgencyId] = useState('');
  const [badgeNumber, setBadgeNumber] = useState('');
  const [positionTitle, setPositionTitle] = useState('');
  const [privacyConsent, setPrivacyConsent] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        message: string;
        requiresApproval?: boolean;
        token?: string;
        user?: AuthUser;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          role,
          fullName,
          email,
          phone,
          password,
          privacyConsent,
          barangayId: barangayId ? Number(barangayId) : null,
          addressDetails: addressDetails || null,
          agencyId: agencyId ? Number(agencyId) : null,
          badgeNumber: badgeNumber || null,
          positionTitle: positionTitle || null,
        }),
      });

      if (res.requiresApproval) {
        setPendingNotice(res.message);
        showToast({ type: 'info', title: 'Responder Registration Submitted' });
      } else if (res.user && res.token) {
        setUserSession(res.user, res.token);
        showToast({ type: 'success', title: 'Account Created' });
        navigate('/resident');
      }
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Registration failed',
        message: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (pendingNotice) {
    return (
      <div className="mx-auto max-w-md px-4 py-12">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center shadow-sm">
          <ShieldCheck className="mx-auto h-10 w-10 text-amber-700" />
          <h1 className="mt-3 text-lg font-extrabold text-amber-950">Approval Required</h1>
          <p className="mt-2 text-sm text-amber-900">{pendingNotice}</p>
          <Link
            to="/login"
            className="mt-5 inline-block rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white"
          >
            Back to Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-8 pb-24">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-extrabold text-[#0F294A]">Create BERMS Account</h1>
        <p className="mt-1 text-xs text-slate-600">
          Residents get instant access. Responder registrations require verification & approval by the Municipal
          Administrator.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setRole('resident')}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              role === 'resident' ? 'bg-white text-[#0F294A] shadow-sm' : 'text-slate-600'
            }`}
          >
            Resident Account
          </button>
          <button
            type="button"
            onClick={() => setRole('responder')}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              role === 'responder' ? 'bg-white text-[#0F294A] shadow-sm' : 'text-slate-600'
            }`}
          >
            Agency Responder
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700">Full Name *</label>
            <input
              required
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">Email *</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">Mobile Number *</label>
              <input
                required
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="09XX-XXX-XXXX"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700">Password (min 8 chars) *</label>
            <input
              required
              minLength={8}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          </div>

          {role === 'resident' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-slate-700">Barangay</label>
                <select
                  value={barangayId}
                  onChange={(e) => setBarangayId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="">Select barangay...</option>
                  {(bootstrap?.barangays || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700">Street / Sitio</label>
                <input
                  type="text"
                  value={addressDetails}
                  onChange={(e) => setAddressDetails(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700">Emergency Agency / Department *</label>
                <select
                  required
                  value={agencyId}
                  onChange={(e) => setAgencyId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="">Select your agency...</option>
                  {(bootstrap?.agencies || []).map((ag) => (
                    <option key={ag.id} value={ag.id}>
                      {ag.short_name} — {ag.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700">Badge / ID Number</label>
                  <input
                    type="text"
                    value={badgeNumber}
                    onChange={(e) => setBadgeNumber(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700">Position / Rank</label>
                  <input
                    type="text"
                    value={positionTitle}
                    onChange={(e) => setPositionTitle(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          <label className="flex items-start gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={privacyConsent}
              onChange={(e) => setPrivacyConsent(e.target.checked)}
              className="mt-0.5"
              required
            />
            <span>
              I agree to the processing of my information under the Philippine Data Privacy Act of 2012 (RA 10173) for
              emergency response coordination in Bato, Leyte.
            </span>
          </label>

          <button
            disabled={submitting}
            type="submit"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F294A] py-3 text-sm font-bold text-white hover:bg-[#163a66] disabled:opacity-60"
          >
            <UserPlus className="h-4 w-4" />
            {submitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-slate-600">
          Already registered?{' '}
          <Link to="/login" className="font-bold text-blue-700 hover:underline">
            Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}
