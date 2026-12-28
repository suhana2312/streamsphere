'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, ListPlus, Check, Lock, Film, Clock, Shield, Bookmark, BookmarkCheck, Globe } from 'lucide-react';
import { apiFetch, formatDuration, formatPlanLabel } from '@/lib/api';
import { useAuthSession } from '@/lib/useAuthSession';
import type { ContentTitle, Playlist } from '@/lib/types';

export default function TitleDetailPage() {
  const params = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { user } = useAuthSession();
  const hasSession = Boolean(user);
  const [selectedPlaylist, setSelectedPlaylist] = useState('');
  const [addedMsg, setAddedMsg] = useState('');

  const titleQuery = useQuery({
    queryKey: ['title', params.id],
    queryFn: () => apiFetch<ContentTitle>(`/catalog/${params.id}`),
  });

  const playlistsQuery = useQuery({
    queryKey: ['playlists', user?.id],
    queryFn: () => apiFetch<Playlist[]>('/playlists'),
    enabled: hasSession,
  });

  const watchlistQuery = useQuery({
    queryKey: ['watchlist', user?.id],
    queryFn: () => apiFetch<ContentTitle[]>('/watchlist'),
    enabled: hasSession,
  });

  const addMutation = useMutation({
    mutationFn: ({ playlistId, contentId }: { playlistId: string; contentId: string }) =>
      apiFetch(`/playlists/${playlistId}/items`, { method: 'POST', body: JSON.stringify({ contentId }) }),
    onSuccess: () => {
      setAddedMsg('Added!');
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      setTimeout(() => setAddedMsg(''), 3000);
    },
  });

  const toggleWatchlistMutation = useMutation({
    mutationFn: ({ contentId, saved }: { contentId: string; saved: boolean }) =>
      apiFetch(`/watchlist/${contentId}`, { method: saved ? 'DELETE' : 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['watchlist'] }),
  });

  if (titleQuery.isLoading) {
    return <div className="mx-auto max-w-6xl px-4 py-16 text-slate-400">Loading title details...</div>;
  }
  const title = titleQuery.data?.data;
  if (!title) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-white">Title not found</h1>
        <Link href="/catalog" className="mt-4 inline-block text-red-400 hover:underline">
          ← Back to Catalog
        </Link>
      </div>
    );
  }

  const renditions = title.assets?.[0]?.renditions ?? [];
  const resumePct = title.watchProgress ? Number(title.watchProgress.completion_pct) : 0;
  const inWatchlist = (watchlistQuery.data?.data ?? []).some((w) => w.id === title.id);

  return (
    <div className="space-y-10 pb-12">
      <div className="relative min-h-[420px] overflow-hidden border-b border-white/10">
        {title.backdrop_url && (
          <img src={title.backdrop_url} alt={title.title} className="absolute inset-0 h-full w-full object-cover opacity-45" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#090b10] via-[#090b10]/70 to-transparent" />

        <div className="relative z-10 mx-auto flex max-w-7xl flex-col gap-8 px-4 pb-12 pt-16 sm:px-6 md:flex-row lg:px-8">
          {title.poster_url && (
            <img
              src={title.poster_url}
              alt={title.title}
              className="hidden h-72 w-48 shrink-0 rounded-xl border border-white/15 object-cover shadow-2xl md:block"
            />
          )}
          <div className="flex-1 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2.5 py-1 font-semibold uppercase text-amber-300 ring-1 ring-amber-400/30">
                {title.required_plan_code !== 'free' && <Lock className="h-3 w-3" />}
                {formatPlanLabel(title.required_plan_code)}
              </span>
              <span className="rounded bg-white/10 px-2 py-1 text-slate-200">{title.maturity_rating}</span>
              <span className="rounded bg-white/10 px-2 py-1 capitalize text-slate-200">{title.content_type}</span>
              <span className="inline-flex items-center gap-1 text-slate-300">
                <Globe className="h-3.5 w-3.5" /> {(title.language ?? 'en').toUpperCase()}
              </span>
              <span className="text-slate-300">{title.release_year}</span>
              <span className="inline-flex items-center gap-1 text-slate-300">
                <Clock className="h-3.5 w-3.5" /> {formatDuration(title.duration_seconds)}
              </span>
            </div>

            <h1 className="text-4xl font-extrabold text-white">{title.title}</h1>
            <p className="max-w-3xl text-base leading-relaxed text-slate-300">{title.synopsis}</p>

            {resumePct > 0 && (
              <div className="max-w-sm space-y-1">
                <div className="flex justify-between text-xs text-slate-400">
                  <span>Progress</span>
                  <span>{Math.round(resumePct)}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div className="h-full bg-red-500" style={{ width: `${Math.min(100, resumePct)}%` }} />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href={`/watch/${title.id}`}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500"
              >
                <Play className="h-4 w-4 fill-current" />
                {resumePct > 0 ? 'Resume Watching' : 'Play Title'}
              </Link>

              {hasSession && (
                <button
                  type="button"
                  disabled={toggleWatchlistMutation.isPending}
                  onClick={() => toggleWatchlistMutation.mutate({ contentId: title.id, saved: inWatchlist })}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-3 text-sm font-medium transition ${
                    inWatchlist
                      ? 'border-sky-400/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                      : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {inWatchlist ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
                  {inWatchlist ? 'In Watchlist' : 'Add to Watchlist'}
                </button>
              )}

              {hasSession && (playlistsQuery.data?.data?.length ?? 0) > 0 && (
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Choose playlist"
                    value={selectedPlaylist}
                    onChange={(e) => setSelectedPlaylist(e.target.value)}
                    className="rounded-lg border border-white/15 bg-black/50 px-3 py-2.5 text-sm text-white"
                  >
                    <option value="">Add to playlist...</option>
                    {playlistsQuery.data?.data.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedPlaylist || addMutation.isPending}
                    onClick={() => addMutation.mutate({ playlistId: selectedPlaylist, contentId: title.id })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/20 disabled:opacity-40"
                  >
                    {addedMsg ? <Check className="h-4 w-4 text-emerald-400" /> : <ListPlus className="h-4 w-4" />}
                    {addedMsg || 'Add'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 sm:px-6 md:grid-cols-3 lg:px-8">
        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#111520] p-6 md:col-span-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Film className="h-5 w-5 text-red-500" /> Cast, Genres & Metadata
          </h2>
          {title.cast_members && title.cast_members.length > 0 && (
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-500">Cast</p>
              <p className="mt-1 text-sm text-slate-200">{title.cast_members.join(', ')}</p>
            </div>
          )}
          {title.categories && title.categories.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {title.categories.map((c) => (
                <Link
                  key={c.slug}
                  href={`/catalog?category=${encodeURIComponent(c.slug)}`}
                  className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-200 hover:bg-white/10"
                >
                  {c.name}
                </Link>
              ))}
            </div>
          )}
          {title.tags && title.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-2">
              {title.tags.map((tag) => (
                <Link
                  key={tag}
                  href={`/catalog?q=${encodeURIComponent(tag)}`}
                  className="rounded bg-black/40 px-2 py-0.5 text-xs text-slate-400 hover:text-white"
                >
                  #{tag}
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#111520] p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Shield className="h-5 w-5 text-emerald-400" /> Playback Security & ABR
          </h2>
          <p className="text-xs leading-relaxed text-slate-400">
            Playback URLs are HMAC-SHA256 signed server-side with a 120s TTL and verified against
            your live subscription entitlement, device ID, and JTI revocation blacklist.
          </p>
          <div className="space-y-2 pt-1">
            {renditions.length === 0 ? (
              <p className="text-xs text-slate-500">No transcoded renditions available yet.</p>
            ) : (
              renditions.map((r) => (
                <div
                  key={r.profile}
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-white">{r.profile.toUpperCase()}</span>
                  <span className="text-slate-400">
                    {r.format.toUpperCase()} • {r.bitrate_kbps} kbps
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
