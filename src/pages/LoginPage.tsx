import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, LogIn, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function LoginPage() {
  const { login } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const user = await login(email, password);
      showToast({ type: 'success', title: `Welcome back, ${user.fullName}` });
      if (user.role === 'admin') navigate('/admin');
      else if (user.role === 'responder') navigate('/responder');
      else navigate('/resident');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 pb-24">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col items-center text-center">
          <img
            src="/berms-logo.png"
            alt="BERMS — Bato Leyte Emergency Response & Monitoring"
            className="h-28 w-auto rounded-xl object-contain"
          />
          <h1 className="mt-3 text-xl font-extrabold text-[#0F294A]">Sign In to BERMS</h1>
          <p className="text-xs text-slate-500">Residents, Authorized Responders & Administrators</p>
        </div>

        {error && <div className="mt-4 rounded-xl bg-red-50 p-3 text-xs font-medium text-red-700">{error}</div>}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700">Email Address</label>
            <div className="relative mt-1">
              <Mail className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700">Password</label>
            <div className="relative mt-1">
              <Lock className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm"
              />
            </div>
          </div>

          <button
            disabled={submitting}
            type="submit"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F294A] py-3 text-sm font-bold text-white hover:bg-[#163a66] disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-5 border-t border-slate-100 pt-4 text-center text-xs text-slate-600">
          Don&apos;t have an account?{' '}
          <Link to="/register" className="font-bold text-blue-700 hover:underline">
            Register as Resident or Responder
          </Link>
        </div>
      </div>
    </div>
  );
}
