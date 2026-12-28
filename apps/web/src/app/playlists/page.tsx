'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Trash2, ListVideo, Play, ArrowUp, ArrowDown, Bookmark } from 'lucide-react';
import { apiFetch, formatDuration } from '@/lib/api';
import { useAuthSession } from '@/lib/useAuthSession';
import { TitleCard } from '@/components/TitleCard';
import type { ContentTitle, Playlist } from '@/lib/types';

const CreateSchema = z.object({
  name: z.string().min(2, 'Playlist name must be at least 2 characters').max(120),
  description: z.string().max(300).optional(),
});

type CreateForm = z.infer<typeof CreateSchema>;

function PlaylistsInner() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { user, hydrated } = useAuthSession();
  const [tab, setTab] = useState<'playlists' | 'watchlist'>(
    searchParams.get('tab') === 'watchlist' ? 'watchlist' : 'playlists',
  );

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateForm>({ resolver: zodResolver(CreateSchema) });

  const playlistsQuery = useQuery({
    queryKey: ['playlists', user?.id],
    queryFn: () => apiFetch<Playlist[]>('/playlists'),
    enabled: Boolean(user),
  });

  const watchlistQuery = useQuery({
    queryKey: ['watchlist', user?.id],
    queryFn: () => apiFetch<ContentTitle[]>('/watchlist'),
    enabled: Boolean(user),
  });

  const createMutation = useMutation({
    mutationFn: (data: CreateForm) =>
      apiFetch<Playlist>('/playlists', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      reset();
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/playlists/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['playlists'] }),
  });

  const removeItemMutation = useMutation({
    mutationFn: ({ playlistId, contentId }: { playlistId: string; contentId: string }) =>
      apiFetch(`/playlists/${playlistId}/items/${contentId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['playlists'] }),
  });

  const reorderMutation = useMutation({
    mutationFn: ({ playlistId, contentIds }: { playlistId: string; contentIds: string[] }) =>
      apiFetch(`/playlists/${playlistId}/reorder`, {
        method: 'POST',
        body: JSON.stringify({ contentIds }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['playlists'] }),
  });

  const removeWatchlistMutation = useMutation({
    mutationFn: (contentId: string) => apiFetch(`/watchlist/${contentId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['watchlist'] }),
  });

  if (!hydrated) {
    return <div className="mx-auto max-w-6xl px-4 py-16 text-slate-400">Loading your library...</div>;
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <ListVideo className="mx-auto h-10 w-10 text-slate-500" />
        <h1 className="mt-4 text-2xl font-bold text-white">Sign in to manage your watchlist & playlists</h1>
        <Link href="/login" className="mt-4 inline-block rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white">
          Sign In
        </Link>
      </div>
    );
  }

  const playlists = playlistsQuery.data?.data ?? [];
  const watchlist = watchlistQuery.data?.data ?? [];

  const moveItem = (pl: Playlist, index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= pl.items.length) return;
    const ids = pl.items.map((i) => i.content_id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    reorderMutation.mutate({ playlistId: pl.id, contentIds: ids });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-white">My List & Playlists</h1>
          <p className="text-slate-400">Saved watchlist items and custom ordered queues protected by account ownership.</p>
        </div>
        <div className="flex rounded-xl border border-white/10 bg-[#111520] p-1 text-sm">
          <button
            type="button"
            onClick={() => setTab('playlists')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 font-medium transition ${
              tab === 'playlists' ? 'bg-red-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <ListVideo className="h-4 w-4" /> Playlists ({playlists.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('watchlist')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 font-medium transition ${
              tab === 'watchlist' ? 'bg-red-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Bookmark className="h-4 w-4" /> Watchlist ({watchlist.length})
          </button>
        </div>
      </div>

      {tab === 'watchlist' ? (
        watchlist.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#111520] p-12 text-center text-slate-400">
            Your watchlist is empty. Click &ldquo;Add to Watchlist&rdquo; on any title detail page.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {watchlist.map((t) => (
              <div key={t.id} className="space-y-2">
                <TitleCard title={t} />
                <button
                  type="button"
                  onClick={() => removeWatchlistMutation.mutate(t.id)}
                  className="w-full rounded-lg border border-white/10 py-1.5 text-xs text-slate-400 hover:bg-red-500/15 hover:text-red-300"
                >
                  Remove from Watchlist
                </button>
              </div>
            ))}
          </div>
        )
      ) : (
        <>
          <form
            onSubmit={handleSubmit((data) => createMutation.mutate(data))}
            className="grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-[#111520] p-5 md:grid-cols-3"
          >
            <div>
              <input
                {...register('name')}
                placeholder="New playlist name"
                className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white focus:border-red-500 focus:outline-none"
              />
              {errors.name && <p className="mt-1 text-xs text-red-400">{errors.name.message}</p>}
            </div>
            <input
              {...register('description')}
              placeholder="Optional description"
              className="rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white focus:border-red-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" /> Create Playlist
            </button>
          </form>

          {playlists.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#111520] p-12 text-center text-slate-400">
              No playlists yet. Create one above, then add titles from any detail page.
            </div>
          ) : (
            <div className="space-y-6">
              {playlists.map((pl) => (
                <section key={pl.id} className="rounded-2xl border border-white/10 bg-[#111520] p-6">
                  <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
                    <div>
                      <h2 className="text-xl font-semibold text-white">{pl.name}</h2>
                      {pl.description && <p className="text-sm text-slate-400">{pl.description}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(pl.id)}
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                      aria-label={`Delete ${pl.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {pl.items.length === 0 ? (
                    <p className="pt-4 text-sm text-slate-500">Empty playlist — browse the catalog to add titles.</p>
                  ) : (
                    <div className="mt-4 space-y-2">
                      {pl.items.map((item, idx) => (
                        <div
                          key={item.content_id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-3"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="w-6 text-center text-xs font-mono text-slate-500">{idx + 1}</span>
                            <div className="min-w-0">
                              <Link href={`/titles/${item.slug}`} className="truncate text-sm font-medium text-white hover:text-red-400">
                                {item.title}
                              </Link>
                              <p className="text-xs text-slate-400">{formatDuration(item.duration_seconds)}</p>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0 || reorderMutation.isPending}
                              onClick={() => moveItem(pl, idx, -1)}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-30"
                              aria-label="Move up"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === pl.items.length - 1 || reorderMutation.isPending}
                              onClick={() => moveItem(pl, idx, 1)}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-30"
                              aria-label="Move down"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <Link
                              href={`/watch/${item.content_id}`}
                              className="rounded-md bg-red-600/20 p-1.5 text-red-400 hover:bg-red-600 hover:text-white"
                              aria-label={`Play ${item.title}`}
                            >
                              <Play className="h-3.5 w-3.5 fill-current" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => removeItemMutation.mutate({ playlistId: pl.id, contentId: item.content_id })}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                              aria-label={`Remove ${item.title}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function PlaylistsPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-6xl px-4 py-12 text-slate-400">Loading library...</div>}>
      <PlaylistsInner />
    </Suspense>
  );
}
