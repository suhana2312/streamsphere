'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Trash2, ListVideo, Play } from 'lucide-react';
import { apiFetch, formatDuration, getStoredSession } from '@/lib/api';
import type { Playlist } from '@/lib/types';

const CreateSchema = z.object({
  name: z.string().min(2, 'Playlist name must be at least 2 characters').max(120),
  description: z.string().max(300).optional(),
});

type CreateForm = z.infer<typeof CreateSchema>;

export default function PlaylistsPage() {
  const queryClient = useQueryClient();
  const [authReady] = useState(() => typeof window !== 'undefined' && Boolean(getStoredSession()));

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateForm>({ resolver: zodResolver(CreateSchema) });

  const playlistsQuery = useQuery({
    queryKey: ['playlists'],
    queryFn: () => apiFetch<Playlist[]>('/playlists'),
    enabled: authReady,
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

  if (!authReady) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <ListVideo className="mx-auto h-10 w-10 text-slate-500" />
        <h1 className="mt-4 text-2xl font-bold text-white">Sign in to manage playlists</h1>
        <Link href="/login" className="mt-4 inline-block rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white">
          Sign In
        </Link>
      </div>
    );
  }

  const playlists = playlistsQuery.data?.data ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="text-3xl font-bold text-white">My Playlists</h1>
        <p className="text-slate-400">Organize your private watch queues with resource-level ownership.</p>
      </div>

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
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {pl.items.map((item) => (
                    <div
                      key={item.content_id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-3"
                    >
                      <div className="min-w-0">
                        <Link href={`/titles/${item.slug}`} className="truncate text-sm font-medium text-white hover:text-red-400">
                          {item.title}
                        </Link>
                        <p className="text-xs text-slate-400">{formatDuration(item.duration_seconds)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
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
    </div>
  );
}
