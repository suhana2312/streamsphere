'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ShieldAlert,
  RotateCcw,
  Activity,
  FileVideo,
  Cpu,
  Plus,
  Users,
  DollarSign,
  CheckCircle2,
  Upload,
} from 'lucide-react';
import { apiFetch, ApiError, formatCurrencyCents } from '@/lib/api';
import { useAuthSession } from '@/lib/useAuthSession';

type Tab = 'overview' | 'catalog' | 'jobs' | 'support' | 'audit';

export default function AdminConsolePage() {
  const queryClient = useQueryClient();
  const { user, hydrated } = useAuthSession();
  const role = user?.role ?? '';
  const isStaff = ['content_editor', 'media_ops', 'subscription_support', 'admin'].includes(role);
  const canCatalog = ['content_editor', 'admin'].includes(role);
  const canJobs = ['media_ops', 'content_editor', 'admin'].includes(role);
  const canSupport = ['subscription_support', 'admin'].includes(role);
  const canAudit = ['media_ops', 'subscription_support', 'admin'].includes(role);

  const [tab, setTab] = useState<Tab>('overview');
  const [notice, setNotice] = useState('');
  const [errNotice, setErrNotice] = useState('');
  const [userSearch, setUserSearch] = useState('');

  // New Title form state
  const [newTitle, setNewTitle] = useState({
    slug: '',
    title: '',
    synopsis: '',
    contentType: 'movie',
    releaseYear: 2026,
    durationSeconds: 5400,
    requiredPlanCode: 'basic',
    language: 'en',
  });

  // Upload form state
  const [uploadForm, setUploadForm] = useState({
    contentId: '',
    originalFilename: 'demo-master.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 42000000,
  });

  const flash = (msg: string) => {
    setErrNotice('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 5000);
  };

  const summaryQuery = useQuery({
    queryKey: ['admin-summary', user?.id],
    queryFn: () => apiFetch<any>('/analytics/summary'),
    enabled: isStaff,
  });

  const catalogQuery = useQuery({
    queryKey: ['admin-catalog', user?.id],
    queryFn: () => apiFetch<any[]>('/catalog?limit=50'),
    enabled: canCatalog || canJobs,
  });

  const jobsQuery = useQuery({
    queryKey: ['admin-jobs', user?.id],
    queryFn: () => apiFetch<any[]>('/jobs'),
    enabled: canJobs,
  });

  const uploadsQuery = useQuery({
    queryKey: ['admin-uploads', user?.id],
    queryFn: () => apiFetch<any[]>('/assets/uploads'),
    enabled: canJobs,
  });

  const supportUsersQuery = useQuery({
    queryKey: ['support-users', userSearch, user?.id],
    queryFn: () => apiFetch<any[]>(`/subscriptions/support/users?q=${encodeURIComponent(userSearch)}`),
    enabled: canSupport,
  });

  const auditQuery = useQuery({
    queryKey: ['admin-audit', user?.id],
    queryFn: () => apiFetch<any[]>('/admin/audit-logs?limit=30'),
    enabled: canAudit,
  });

  const createTitleMutation = useMutation({
    mutationFn: () =>
      apiFetch('/catalog', {
        method: 'POST',
        body: JSON.stringify({
          ...newTitle,
          releaseYear: Number(newTitle.releaseYear),
          durationSeconds: Number(newTitle.durationSeconds),
          maturityRating: 'PG-13',
        }),
      }),
    onSuccess: () => {
      flash('Draft content title created with metadata version v1.');
      setNewTitle({ slug: '', title: '', synopsis: '', contentType: 'movie', releaseYear: 2026, durationSeconds: 5400, requiredPlanCode: 'basic', language: 'en' });
      queryClient.invalidateQueries({ queryKey: ['admin-catalog'] });
      queryClient.invalidateQueries({ queryKey: ['admin-summary'] });
    },
    onError: (e) => setErrNotice(e instanceof ApiError ? e.message : 'Create failed'),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/catalog/${id}/publish`, { method: 'POST' }),
    onSuccess: () => {
      flash('Title published.');
      queryClient.invalidateQueries({ queryKey: ['admin-catalog'] });
    },
    onError: (e) => setErrNotice(e instanceof ApiError ? e.message : 'Publish failed'),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/catalog/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      flash('Title archived.');
      queryClient.invalidateQueries({ queryKey: ['admin-catalog'] });
    },
  });

  const retryJobMutation = useMutation({
    mutationFn: (jobId: string) => apiFetch(`/jobs/${jobId}/retry`, { method: 'POST' }),
    onSuccess: () => {
      flash('Job requeued safely.');
      queryClient.invalidateQueries({ queryKey: ['admin-jobs'] });
      queryClient.invalidateQueries({ queryKey: ['admin-summary'] });
    },
  });

  const initAndCompleteUploadMutation = useMutation({
    mutationFn: async () => {
      const idemKey = `ui-upl-${Date.now()}`;
      const init = await apiFetch<{ asset: { id: string } }>('/assets/uploads/initiate', {
        method: 'POST',
        body: JSON.stringify({ ...uploadForm, fileSizeBytes: Number(uploadForm.fileSizeBytes), idempotencyKey: idemKey }),
      });
      await apiFetch(`/assets/${init.data.asset.id}/complete`, {
        method: 'POST',
        body: JSON.stringify({ durationSeconds: 1800 }),
      });
      return init.data.asset.id;
    },
    onSuccess: () => {
      flash('Upload initiated, verified, and FastAPI transcoding job dispatched!');
      queryClient.invalidateQueries({ queryKey: ['admin-jobs'] });
      queryClient.invalidateQueries({ queryKey: ['admin-uploads'] });
    },
    onError: (e) => setErrNotice(e instanceof ApiError ? e.message : 'Upload failed'),
  });

  const reconcileMutation = useMutation({
    mutationFn: (userId: string) => apiFetch(`/subscriptions/support/users/${userId}/reconcile`, { method: 'POST' }),
    onSuccess: () => {
      flash('User entitlements reconciled atomically with subscription state.');
      queryClient.invalidateQueries({ queryKey: ['support-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-audit'] });
    },
    onError: (e) => setErrNotice(e instanceof ApiError ? e.message : 'Reconcile failed'),
  });

  if (!hydrated) {
    return <div className="mx-auto max-w-6xl px-4 py-16 text-slate-400">Verifying RBAC session...</div>;
  }

  if (!isStaff) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-20 text-center">
        <ShieldAlert className="mx-auto h-12 w-12 text-amber-400" />
        <h1 className="text-2xl font-bold text-white">Staff Access Required</h1>
        <p className="text-sm text-slate-400">
          This console is strictly enforced server-side via RBAC (`content_editor`, `media_ops`,
          `subscription_support`, or `admin`).
        </p>
        <Link href="/login" className="inline-block rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white">
          Sign In with Staff Account
        </Link>
      </div>
    );
  }

  const summary = summaryQuery.data?.data;
  const titles = catalogQuery.data?.data ?? [];
  const jobs = jobsQuery.data?.data ?? [];
  const uploads = uploadsQuery.data?.data ?? [];
  const supportUsers = supportUsersQuery.data?.data ?? [];
  const audits = auditQuery.data?.data ?? [];

  const tabBtn = (id: Tab, label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setTab(id)}
      className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
        tab === id ? 'bg-red-600 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-3xl font-bold text-white">Studio & Media Operations</h1>
        <p className="text-slate-400">
          Role: <span className="font-semibold text-amber-300">{role}</span> — Server-enforced RBAC console.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-xl border border-white/10 bg-[#111520] p-1">
        {tabBtn('overview', 'Overview')}
        {canCatalog && tabBtn('catalog', 'Catalog Studio')}
        {canJobs && tabBtn('jobs', 'Media & Jobs')}
        {canSupport && tabBtn('support', 'Support & Billing')}
        {canAudit && tabBtn('audit', 'Audit Logs')}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4" /> {notice}
        </div>
      )}
      {errNotice && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">
          {errNotice}
        </div>
      )}

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
            <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400"><Users className="h-4 w-4 text-sky-400" /> Total Users</p>
            <p className="mt-2 text-3xl font-bold text-white">{summary?.totalUsers ?? 0}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
            <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400"><DollarSign className="h-4 w-4 text-emerald-400" /> Sandbox Revenue</p>
            <p className="mt-2 text-3xl font-bold text-white">{formatCurrencyCents(summary?.totalRevenueCents ?? 0)}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
            <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400"><Activity className="h-4 w-4 text-amber-400" /> Active Streams</p>
            <p className="mt-2 text-3xl font-bold text-white">{summary?.activePlaybackSessions ?? 0}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
            <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400"><FileVideo className="h-4 w-4 text-red-400" /> Published Titles</p>
            <p className="mt-2 text-3xl font-bold text-white">
              {summary?.titlesByStatus?.find((t: any) => t.status === 'published')?.count ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
            <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400"><Cpu className="h-4 w-4 text-sky-400" /> Ready Assets</p>
            <p className="mt-2 text-3xl font-bold text-white">
              {summary?.assetsByStatus?.find((a: any) => a.status === 'ready')?.count ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
            <p className="flex items-center gap-1.5 text-xs uppercase text-slate-400"><ShieldAlert className="h-4 w-4 text-red-400" /> Dead-Letter Jobs</p>
            <p className="mt-2 text-3xl font-bold text-white">
              {summary?.jobsByStatus?.find((j: any) => j.status === 'dead_letter')?.count ?? 0}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
            <p className="text-xs uppercase text-slate-400">Total Watch Time</p>
            <p className="mt-2 text-3xl font-bold text-white">{summary?.totalWatchMinutes ?? 0}m</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#111520] p-5">
            <p className="text-xs uppercase text-slate-400">Avg Completion</p>
            <p className="mt-2 text-3xl font-bold text-white">{summary?.averageCompletionPct ?? 0}%</p>
          </div>
        </div>
      )}

      {tab === 'catalog' && canCatalog && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createTitleMutation.mutate();
            }}
            className="grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-[#111520] p-5 md:grid-cols-3"
          >
            <h2 className="md:col-span-3 flex items-center gap-2 text-lg font-semibold text-white">
              <Plus className="h-5 w-5 text-red-500" /> Create Draft Content Title
            </h2>
            <input required placeholder="Slug (e.g. solar-drift)" value={newTitle.slug} onChange={(e) => setNewTitle({ ...newTitle, slug: e.target.value })} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white" />
            <input required placeholder="Display Title" value={newTitle.title} onChange={(e) => setNewTitle({ ...newTitle, title: e.target.value })} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white" />
            <select value={newTitle.requiredPlanCode} onChange={(e) => setNewTitle({ ...newTitle, requiredPlanCode: e.target.value })} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white">
              <option value="free">Plan: Free</option>
              <option value="basic">Plan: Basic HD</option>
              <option value="premium">Plan: Premium 4K</option>
            </select>
            <input required placeholder="Synopsis (min 10 chars)" value={newTitle.synopsis} onChange={(e) => setNewTitle({ ...newTitle, synopsis: e.target.value })} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white md:col-span-2" />
            <button type="submit" disabled={createTitleMutation.isPending} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500">
              Create Draft
            </button>
          </form>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#111520]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
                <tr><th className="px-4 py-3">Title</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Ver</th><th className="px-4 py-3">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {titles.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 font-medium text-white">{t.title}</td>
                    <td className="px-4 py-3"><span className="rounded bg-white/10 px-2 py-0.5 text-xs">{t.status}</span></td>
                    <td className="px-4 py-3 text-xs uppercase text-amber-300">{t.required_plan_code}</td>
                    <td className="px-4 py-3 text-xs text-slate-400">v{t.metadata_version}</td>
                    <td className="px-4 py-3 space-x-2">
                      {t.status !== 'published' && (
                        <button type="button" onClick={() => publishMutation.mutate(t.id)} className="rounded bg-emerald-600/20 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-600 hover:text-white">Publish</button>
                      )}
                      {t.status !== 'archived' && (
                        <button type="button" onClick={() => archiveMutation.mutate(t.id)} className="rounded bg-white/10 px-2.5 py-1 text-xs text-slate-300 hover:bg-red-600 hover:text-white">Archive</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'jobs' && canJobs && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (uploadForm.contentId) initAndCompleteUploadMutation.mutate();
            }}
            className="grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-[#111520] p-5 md:grid-cols-4"
          >
            <h2 className="md:col-span-4 flex items-center gap-2 text-lg font-semibold text-white">
              <Upload className="h-5 w-5 text-sky-400" /> Initiate Sandbox Upload & Dispatch FastAPI Job
            </h2>
            <select required value={uploadForm.contentId} onChange={(e) => setUploadForm({ ...uploadForm, contentId: e.target.value })} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white">
              <option value="">Select title...</option>
              {titles.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
            <input value={uploadForm.originalFilename} onChange={(e) => setUploadForm({ ...uploadForm, originalFilename: e.target.value })} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white" />
            <select value={uploadForm.mimeType} onChange={(e) => setUploadForm({ ...uploadForm, mimeType: e.target.value })} className="rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white">
              <option value="video/mp4">video/mp4</option>
              <option value="video/webm">video/webm</option>
              <option value="application/x-msdownload">Invalid MIME (test block)</option>
            </select>
            <button type="submit" disabled={initAndCompleteUploadMutation.isPending} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500">
              Upload & Process
            </button>
          </form>

          <section className="space-y-2">
            <h3 className="text-lg font-semibold text-white">Processing & Transcoding Jobs</h3>
            <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#111520]">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
                  <tr><th className="px-4 py-3">Content</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Attempts</th><th className="px-4 py-3">Error</th><th className="px-4 py-3">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {jobs.map((job) => (
                    <tr key={job.id}>
                      <td className="px-4 py-3 font-medium text-white">{job.content_title}</td>
                      <td className="px-4 py-3">
                        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${job.status === 'succeeded' ? 'bg-emerald-500/20 text-emerald-300' : job.status === 'failed' || job.status === 'dead_letter' ? 'bg-red-500/20 text-red-300' : 'bg-sky-500/20 text-sky-300'}`}>
                          {job.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-400">{job.attempts}/{job.max_attempts}</td>
                      <td className="px-4 py-3 text-xs text-slate-400">{job.error_code ?? '-'}</td>
                      <td className="px-4 py-3">
                        {['failed', 'dead_letter'].includes(job.status) && (
                          <button type="button" onClick={() => retryJobMutation.mutate(job.id)} className="inline-flex items-center gap-1 rounded bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-red-600">
                            <RotateCcw className="h-3 w-3" /> Retry
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-lg font-semibold text-white">Uploads Ledger ({uploads.length})</h3>
            <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#111520]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 uppercase text-slate-400">
                  <tr><th className="px-4 py-3">File</th><th className="px-4 py-3">Content</th><th className="px-4 py-3">MIME</th><th className="px-4 py-3">Status</th></tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {uploads.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-2.5 font-mono text-white">{u.original_filename}</td>
                      <td className="px-4 py-2.5 text-slate-300">{u.content_title}</td>
                      <td className="px-4 py-2.5 text-slate-400">{u.mime_type}</td>
                      <td className="px-4 py-2.5 text-emerald-300">{u.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === 'support' && canSupport && (
        <div className="space-y-4">
          <input
            type="search"
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
            placeholder="Search accounts by email or display name..."
            className="w-full max-w-md rounded-lg border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white"
          />
          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#111520]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
                <tr><th className="px-4 py-3">Email</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Plan / Sub</th><th className="px-4 py-3">Entitlement</th><th className="px-4 py-3">Action</th></tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {supportUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 text-white">{u.email}</td>
                    <td className="px-4 py-3 text-xs text-slate-400">{u.role}</td>
                    <td className="px-4 py-3 text-xs">{u.plan_code ?? '-'} ({u.subscription_status ?? 'none'})</td>
                    <td className="px-4 py-3 text-xs">
                      {u.mismatchDetected ? (
                        <span className="rounded bg-red-500/20 px-2 py-0.5 text-red-300">MISMATCH</span>
                      ) : (
                        <span className="text-emerald-300">OK (rank {u.ent_tier_rank ?? 'none'})</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => reconcileMutation.mutate(u.id)} className="rounded bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-red-600">
                        Reconcile
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && canAudit && (
        <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#111520]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 uppercase text-slate-400">
              <tr><th className="px-4 py-3">Time</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Actor</th><th className="px-4 py-3">Outcome</th><th className="px-4 py-3">Request ID</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {audits.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2.5 text-slate-400">{new Date(a.created_at).toLocaleString()}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-200">{a.action}</td>
                  <td className="px-4 py-2.5 text-slate-300">{a.actor_email ?? a.actor_role ?? 'system'}</td>
                  <td className="px-4 py-2.5"><span className={a.outcome === 'denied' || a.outcome === 'failed' ? 'text-red-400' : 'text-emerald-400'}>{a.outcome}</span></td>
                  <td className="px-4 py-2.5 font-mono text-slate-500">{a.request_id?.slice(0, 12) ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
