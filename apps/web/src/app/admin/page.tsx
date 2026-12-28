'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, RotateCcw, Activity, FileVideo, Cpu } from 'lucide-react';
import { apiFetch, getStoredSession } from '@/lib/api';

export default function AdminConsolePage() {
  const queryClient = useQueryClient();
  const [session] = useState(() => (typeof window !== 'undefined' ? getStoredSession() : null));
  const isStaff =
    session?.user &&
    ['content_editor', 'media_ops', 'subscription_support', 'admin'].includes(session.user.role);

  const summaryQuery = useQuery({
    queryKey: ['admin-summary'],
    queryFn: () => apiFetch<any>('/analytics/summary'),
    enabled: Boolean(isStaff),
  });

  const jobsQuery = useQuery({
    queryKey: ['admin-jobs'],
    queryFn: () => apiFetch<any[]>('/jobs'),
    enabled: Boolean(isStaff && ['media_ops', 'content_editor', 'admin'].includes(session.user.role)),
  });

  const auditQuery = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () => apiFetch<any[]>('/admin/audit-logs?limit=20'),
    enabled: Boolean(isStaff && ['media_ops', 'subscription_support', 'admin'].includes(session.user.role)),
  });

  const retryJobMutation = useMutation({
    mutationFn: (jobId: string) => apiFetch(`/jobs/${jobId}/retry`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-jobs'] }),
  });

  if (!isStaff) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-20 text-center">
        <ShieldAlert className="mx-auto h-12 w-12 text-amber-400" />
        <h1 className="text-2xl font-bold text-white">Staff Access Required</h1>
        <p className="text-sm text-slate-400">
          This console is protected server-side by RBAC (`content_editor`, `media_ops`,
          `subscription_support`, or `admin`).
        </p>
        <Link href="/login" className="inline-block rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white">
          Sign In with Staff Account
        </Link>
      </div>
    );
  }

  const summary = summaryQuery.data?.data;
  const jobs = jobsQuery.data?.data ?? [];
  const audits = auditQuery.data?.data ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-3xl font-bold text-white">Studio & Media Operations</h1>
        <p className="text-slate-400">
          Role: <span className="font-semibold text-amber-300">{session.user.role}</span> — Live
          server-enforced telemetry, transcoding job recovery, and audit history.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
          <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400">
            <Activity className="h-4 w-4 text-emerald-400" /> Active Streams
          </p>
          <p className="mt-2 text-3xl font-bold text-white">{summary?.activePlaybackSessions ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
          <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400">
            <FileVideo className="h-4 w-4 text-sky-400" /> Published Titles
          </p>
          <p className="mt-2 text-3xl font-bold text-white">
            {summary?.titlesByStatus?.find((t: any) => t.status === 'published')?.count ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
          <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400">
            <Cpu className="h-4 w-4 text-amber-400" /> Ready Assets
          </p>
          <p className="mt-2 text-3xl font-bold text-white">
            {summary?.assetsByStatus?.find((a: any) => a.status === 'ready')?.count ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
          <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400">
            <ShieldAlert className="h-4 w-4 text-red-400" /> Dead-Letter Jobs
          </p>
          <p className="mt-2 text-3xl font-bold text-white">
            {summary?.jobsByStatus?.find((j: any) => j.status === 'dead_letter')?.count ?? 0}
          </p>
        </div>
      </div>

      {/* Processing Jobs Table */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-white">Processing & Transcoding Jobs</h2>
        <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#111520]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Content</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Attempts</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {jobs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No processing jobs recorded yet.
                  </td>
                </tr>
              ) : (
                jobs.map((job) => (
                  <tr key={job.id}>
                    <td className="px-4 py-3 font-medium text-white">{job.content_title}</td>
                    <td className="px-4 py-3 text-slate-300">{job.job_type}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-semibold ${
                          job.status === 'succeeded'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : job.status === 'failed' || job.status === 'dead_letter'
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {job.attempts}/{job.max_attempts}
                    </td>
                    <td className="px-4 py-3">
                      {['failed', 'dead_letter'].includes(job.status) && (
                        <button
                          type="button"
                          onClick={() => retryJobMutation.mutate(job.id)}
                          className="inline-flex items-center gap-1 rounded bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-red-600"
                        >
                          <RotateCcw className="h-3 w-3" /> Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Audit Log */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-white">Security & Operations Audit Log</h2>
        <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#111520]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Outcome</th>
                <th className="px-4 py-3">Request ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {audits.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2.5 text-slate-400">{new Date(a.created_at).toLocaleString()}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-200">{a.action}</td>
                  <td className="px-4 py-2.5 text-slate-300">{a.actor_email ?? a.actor_role ?? 'system'}</td>
                  <td className="px-4 py-2.5">
                    <span className={a.outcome === 'denied' || a.outcome === 'failed' ? 'text-red-400' : 'text-emerald-400'}>
                      {a.outcome}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-500">{a.request_id?.slice(0, 12) ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
