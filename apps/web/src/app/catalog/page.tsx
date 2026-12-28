'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, SlidersHorizontal } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { TitleCard } from '@/components/TitleCard';
import type { Category, ContentTitle } from '@/lib/types';

export default function CatalogPage() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [type, setType] = useState('');
  const [plan, setPlan] = useState('');
  const [page, setPage] = useState(1);

  const catsQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetch<Category[]>('/catalog/categories'),
  });

  const queryParams = new URLSearchParams();
  queryParams.set('page', String(page));
  queryParams.set('limit', '12');
  if (q.trim()) queryParams.set('q', q.trim());
  if (category) queryParams.set('category', category);
  if (type) queryParams.set('type', type);
  if (plan) queryParams.set('plan', plan);

  const catalogQuery = useQuery({
    queryKey: ['catalog', q, category, type, plan, page],
    queryFn: () => apiFetch<ContentTitle[]>(`/catalog?${queryParams.toString()}`),
  });

  const titles = catalogQuery.data?.data ?? [];
  const pagination = catalogQuery.data?.meta?.pagination as
    | { page: number; totalPages: number; total: number }
    | undefined;

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold text-white">Browse Catalog</h1>
        <p className="text-slate-400">
          Search movies, series, documentaries, shorts, and engineering talks filtered by plan tier.
        </p>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-[#111520] p-4 md:grid-cols-4">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search titles or keywords..."
            className="w-full rounded-lg border border-white/10 bg-black/40 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-red-500 focus:outline-none"
          />
        </label>

        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
        >
          <option value="">All Categories</option>
          {(catsQuery.data?.data ?? []).map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by format"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
        >
          <option value="">All Formats</option>
          <option value="movie">Movies</option>
          <option value="series">Series</option>
          <option value="documentary">Documentaries</option>
          <option value="animation">Animation</option>
          <option value="short">Shorts</option>
        </select>

        <select
          aria-label="Filter by plan tier"
          value={plan}
          onChange={(e) => {
            setPlan(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
        >
          <option value="">All Plans</option>
          <option value="free">Free</option>
          <option value="basic">Basic HD</option>
          <option value="premium">Premium 4K</option>
        </select>
      </div>

      {/* Results */}
      {catalogQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-56 animate-pulse rounded-xl bg-white/5" />
          ))}
        </div>
      ) : catalogQuery.isError ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-red-200">
          Could not load catalog. Please verify the API server is running.
        </div>
      ) : titles.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-[#111520] p-12 text-center">
          <SlidersHorizontal className="h-8 w-8 text-slate-500" />
          <p className="text-lg font-medium text-white">No titles match your filters</p>
          <button
            type="button"
            onClick={() => {
              setQ('');
              setCategory('');
              setType('');
              setPlan('');
              setPage(1);
            }}
            className="mt-2 rounded-lg bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/20"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {titles.map((t) => (
              <TitleCard key={t.id} title={t} />
            ))}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-4">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-sm text-slate-400">
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} titles)
              </span>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
