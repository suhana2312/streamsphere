'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Laptop, ShieldCheck, CheckCircle2, User, KeyRound, Receipt, Clock, Play } from 'lucide-react';
import { apiFetch, ApiError, formatCurrencyCents, updateStoredUser } from '@/lib/api';
import { useAuthSession } from '@/lib/useAuthSession';
import type { SubscriptionPlan, WatchProgressItem } from '@/lib/types';

export default function AccountPage() {
  const queryClient = useQueryClient();
  const { user, hydrated } = useAuthSession();
  const hasSession = Boolean(user);

  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const plansQuery = useQuery({
    queryKey: ['plans'],
    queryFn: () => apiFetch<SubscriptionPlan[]>('/subscriptions/plans'),
  });

  const meQuery = useQuery({
    queryKey: ['auth-me', user?.id],
    queryFn: () => apiFetch<any>('/auth/me'),
    enabled: hasSession,
  });

  const paymentsQuery = useQuery({
    queryKey: ['my-payments', user?.id],
    queryFn: () => apiFetch<any[]>('/subscriptions/payments'),
    enabled: hasSession,
  });

  const historyQuery = useQuery({
    queryKey: ['watch-history', user?.id],
    queryFn: () => apiFetch<WatchProgressItem[]>('/watch-history'),
    enabled: hasSession,
  });

  const sessionsQuery = useQuery({
    queryKey: ['my-sessions', user?.id],
    queryFn: () => apiFetch<any[]>('/playback/sessions'),
    enabled: hasSession,
  });

  const notify = (msg: string) => {
    setErrorMsg('');
    setMessage(msg);
    setTimeout(() => setMessage(''), 5000);
  };

  const checkoutMutation = useMutation({
    mutationFn: (planCode: string) =>
      apiFetch('/subscriptions/checkout', { method: 'POST', body: JSON.stringify({ planCode }) }),
    onSuccess: (_res, planCode) => {
      notify(`Sandbox payment succeeded! Plan updated to ${planCode.toUpperCase()}.`);
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
      queryClient.invalidateQueries({ queryKey: ['my-payments'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Checkout failed'),
  });

  const cancelMutation = useMutation({
    mutationFn: () => apiFetch('/subscriptions/cancel', { method: 'POST' }),
    onSuccess: () => {
      notify('Subscription canceled and all active playback tokens immediately revoked.');
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
      queryClient.invalidateQueries({ queryKey: ['my-sessions'] });
    },
  });

  const revokeDeviceMutation = useMutation({
    mutationFn: (deviceId: string) => apiFetch(`/auth/devices/${deviceId}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      notify('Device revoked and active sessions closed.');
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
      queryClient.invalidateQueries({ queryKey: ['my-sessions'] });
    },
  });

  const endSessionMutation = useMutation({
    mutationFn: (sessionId: string) => apiFetch(`/playback/sessions/${sessionId}/end`, { method: 'POST' }),
    onSuccess: () => {
      notify('Playback session ended and token JTI blacklisted.');
      queryClient.invalidateQueries({ queryKey: ['my-sessions'] });
    },
  });

  const profileMutation = useMutation({
    mutationFn: (name: string) =>
      apiFetch('/auth/me', { method: 'PATCH', body: JSON.stringify({ displayName: name }) }),
    onSuccess: (res) => {
      updateStoredUser(res.data);
      setDisplayName('');
      notify('Profile display name updated.');
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Update failed'),
  });

  const passwordMutation = useMutation({
    mutationFn: () =>
      apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      notify('Password updated and previous refresh tokens revoked.');
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Password change failed'),
  });

  const plans = plansQuery.data?.data ?? [];
  const profile = meQuery.data?.data;
  const sub = profile?.subscription;
  const devices = (profile?.devices ?? []) as Array<{
    id: string;
    device_name: string;
    device_type: string;
    last_seen_at: string;
    revoked_at: string | null;
  }>;
  const payments = paymentsQuery.data?.data ?? [];
  const history = historyQuery.data?.data ?? [];
  const sessions = sessionsQuery.data?.data ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-3xl font-bold text-white">Account, Profile & Subscriptions</h1>
        <p className="text-slate-400">
          Manage your profile, password, plan tier, sandbox payment receipts, playback sessions, and registered devices.
        </p>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {errorMsg}
        </div>
      )}

      {hydrated && !hasSession && (
        <div className="rounded-xl border border-white/10 bg-[#111520] p-6 text-sm text-slate-300">
          <Link href="/login" className="font-semibold text-red-400 hover:underline">
            Sign in
          </Link>{' '}
          to manage your profile, upgrade plans, or inspect billing history.
        </div>
      )}

      {/* Profile & Security Settings */}
      {hasSession && (
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (displayName.trim().length >= 2) profileMutation.mutate(displayName.trim());
            }}
            className="space-y-3 rounded-2xl border border-white/10 bg-[#111520] p-6"
          >
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
              <User className="h-5 w-5 text-red-400" /> Profile Settings
            </h2>
            <p className="text-xs text-slate-400">
              Signed in as <span className="text-white">{user?.email}</span> ({user?.role})
            </p>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={`Display name (current: ${user?.displayName})`}
              className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={profileMutation.isPending || displayName.trim().length < 2}
              className="rounded-lg bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20 disabled:opacity-40"
            >
              Update Display Name
            </button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              passwordMutation.mutate();
            }}
            className="space-y-3 rounded-2xl border border-white/10 bg-[#111520] p-6"
          >
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
              <KeyRound className="h-5 w-5 text-amber-400" /> Change Password
            </h2>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 10 characters)"
              className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={passwordMutation.isPending || !currentPassword || newPassword.length < 10}
              className="rounded-lg bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20 disabled:opacity-40"
            >
              Update Password
            </button>
          </form>
        </section>
      )}

      {/* Active Subscription */}
      {sub && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#111520] p-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              <h2 className="text-xl font-semibold text-white">{sub.plan_name}</h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${
                  sub.status === 'active' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
                }`}
              >
                {sub.status}
              </span>
            </div>
            <p className="text-sm text-slate-400">
              Max {sub.max_concurrent_streams} concurrent stream(s) • Up to {sub.max_resolution.toUpperCase()} •
              Period ends {new Date(sub.current_period_end).toLocaleDateString()}
            </p>
          </div>
          {sub.status === 'active' && (
            <button
              type="button"
              onClick={() => cancelMutation.mutate()}
              className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-300 hover:bg-red-500/20"
            >
              Cancel Subscription
            </button>
          )}
        </section>
      )}

      {/* Available Plans */}
      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-xl font-bold text-white">
          <CreditCard className="h-5 w-5 text-amber-400" /> Available Plans (Sandbox Checkout)
        </h2>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {plans.map((plan) => {
            const isCurrent = sub?.plan_code === plan.code && sub?.status === 'active';
            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-2xl border p-6 ${
                  plan.code === 'premium'
                    ? 'border-amber-400/40 bg-gradient-to-b from-amber-500/10 to-[#111520]'
                    : 'border-white/10 bg-[#111520]'
                }`}
              >
                <div className="space-y-3">
                  <h3 className="text-lg font-bold text-white">{plan.name}</h3>
                  <p className="text-3xl font-extrabold text-white">
                    {formatCurrencyCents(plan.monthly_price_cents, plan.currency)}
                    <span className="text-sm font-normal text-slate-400">/mo</span>
                  </p>
                  <p className="text-sm text-slate-400">{plan.description}</p>
                  <ul className="space-y-1 pt-2 text-xs text-slate-300">
                    <li>• Max resolution: {plan.max_resolution.toUpperCase()}</li>
                    <li>• Concurrent streams: {plan.max_concurrent_streams}</li>
                  </ul>
                </div>
                <button
                  type="button"
                  disabled={!hasSession || isCurrent || checkoutMutation.isPending}
                  onClick={() => checkoutMutation.mutate(plan.code)}
                  className={`mt-6 w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
                    isCurrent
                      ? 'bg-emerald-600/20 text-emerald-300'
                      : 'bg-red-600 text-white hover:bg-red-500 disabled:opacity-40'
                  }`}
                >
                  {isCurrent ? 'Current Plan' : 'Select Plan (Sandbox)'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Payments & Receipts */}
      {hasSession && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-xl font-bold text-white">
            <Receipt className="h-5 w-5 text-emerald-400" /> Payment History (Sandbox Ledger)
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#111520]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-5 text-center text-slate-500">
                      No payment records yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 text-xs text-slate-400">{new Date(p.created_at).toLocaleDateString()}</td>
                      <td className="px-4 py-3 text-slate-200">{p.description}</td>
                      <td className="px-4 py-3 uppercase text-xs text-amber-300">{p.plan_code}</td>
                      <td className="px-4 py-3 font-medium text-white">{formatCurrencyCents(p.amount_cents, p.currency)}</td>
                      <td className="px-4 py-3">
                        <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-xs text-emerald-300">{p.status}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Watch History */}
      {history.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-xl font-bold text-white">
            <Clock className="h-5 w-5 text-sky-400" /> Watch History
          </h2>
          <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#111520]">
            {history.map((h) => (
              <div key={h.content_id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div>
                  <Link href={`/titles/${h.slug}`} className="font-medium text-white hover:text-red-400">
                    {h.title}
                  </Link>
                  <p className="text-xs text-slate-400">
                    {Math.round(Number(h.completion_pct))}% complete {h.completed ? '• Finished' : ''}
                  </p>
                </div>
                <Link
                  href={`/watch/${h.content_id}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-red-600/20 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-600 hover:text-white"
                >
                  <Play className="h-3 w-3 fill-current" /> Resume
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active Playback Sessions */}
      {sessions.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">Recent Playback Sessions</h2>
          <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#111520]">
            {sessions.slice(0, 8).map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div>
                  <p className="font-medium text-white">{s.content_title}</p>
                  <p className="text-xs text-slate-400">
                    {s.device_name} • {s.max_resolution.toUpperCase()} • {s.status}
                  </p>
                </div>
                {s.status === 'active' ? (
                  <button
                    type="button"
                    onClick={() => endSessionMutation.mutate(s.id)}
                    className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/15"
                  >
                    End Session
                  </button>
                ) : (
                  <span className="rounded bg-white/5 px-2.5 py-1 text-xs text-slate-400">{s.end_reason ?? s.status}</span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Devices */}
      {devices.length > 0 && (
        <section className="space-y-4">
          <h2 className="flex items-center gap-2 text-xl font-bold text-white">
            <Laptop className="h-5 w-5 text-sky-400" /> Registered Devices
          </h2>
          <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#111520]">
            {devices.map((d) => (
              <div key={d.id} className="flex items-center justify-between p-4 text-sm">
                <div>
                  <p className="font-medium text-white">{d.device_name}</p>
                  <p className="text-xs text-slate-400">
                    {d.device_type.toUpperCase()} • Last seen {new Date(d.last_seen_at).toLocaleString()}
                  </p>
                </div>
                {d.revoked_at ? (
                  <span className="rounded bg-red-500/20 px-2.5 py-1 text-xs text-red-300">Revoked</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => revokeDeviceMutation.mutate(d.id)}
                    className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-200 hover:bg-red-500/15 hover:text-red-300"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
