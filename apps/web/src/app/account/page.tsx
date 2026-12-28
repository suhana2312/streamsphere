'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Laptop, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { apiFetch, getStoredSession } from '@/lib/api';
import type { SubscriptionPlan } from '@/lib/types';

export default function AccountPage() {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const [authReady] = useState(() => typeof window !== 'undefined' && Boolean(getStoredSession()));

  const plansQuery = useQuery({
    queryKey: ['plans'],
    queryFn: () => apiFetch<SubscriptionPlan[]>('/subscriptions/plans'),
  });

  const meQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch<any>('/auth/me'),
    enabled: authReady,
  });

  const checkoutMutation = useMutation({
    mutationFn: (planCode: string) =>
      apiFetch('/subscriptions/checkout', { method: 'POST', body: JSON.stringify({ planCode }) }),
    onSuccess: (_res, planCode) => {
      setMessage(`Sandbox payment succeeded! Plan updated to ${planCode.toUpperCase()}.`);
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => apiFetch('/subscriptions/cancel', { method: 'POST' }),
    onSuccess: () => {
      setMessage('Subscription canceled and active playback tokens immediately revoked.');
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
    },
  });

  const revokeDeviceMutation = useMutation({
    mutationFn: (deviceId: string) => apiFetch(`/auth/devices/${deviceId}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      setMessage('Device revoked and active sessions closed.');
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
    },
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

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-3xl font-bold text-white">Account & Subscriptions</h1>
        <p className="text-slate-400">
          Manage your plan tier, sandbox billing, entitlements, and registered streaming devices.
        </p>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4" />
          <span>{message}</span>
        </div>
      )}

      {!authReady && (
        <div className="rounded-xl border border-white/10 bg-[#111520] p-6 text-sm text-slate-300">
          <Link href="/login" className="font-semibold text-red-400 hover:underline">
            Sign in
          </Link>{' '}
          to change your subscription plan or manage devices.
        </div>
      )}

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
                    ${(plan.monthly_price_cents / 100).toFixed(2)}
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
                  disabled={!authReady || isCurrent || checkoutMutation.isPending}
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
