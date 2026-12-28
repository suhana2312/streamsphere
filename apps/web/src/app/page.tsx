'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Play, Info, Sparkles, Clock } from 'lucide-react';
import { apiFetch, getStoredSession, formatDuration, formatPlanLabel } from '@/lib/api';
import { TitleCard } from '@/components/TitleCard';
import type { ContentTitle, WatchProgressItem } from '@/lib/types';

export default function HomePage() {
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    const sync = () => setHasSession(Boolean(getStoredSession()));
    sync();
    window.addEventListener('ss-auth-changed', sync);
    return () => window.removeEventListener('ss-auth-changed', sync);
  }, []);

  const catalogQuery = useQuery({
    queryKey: ['catalog', 'home'],
    queryFn: () => apiFetch<ContentTitle[]>('/catalog?limit=12'),
  });

  const recsQuery = useQuery({
    queryKey: ['recommendations', hasSession],
    queryFn: () => apiFetch<ContentTitle[]>('/analytics/recommendations?limit=6'),
  });

  const historyQuery = useQuery({
    queryKey: ['watch-history', hasSession],
    queryFn: () => apiFetch<WatchProgressItem[]>('/watch-history'),
    enabled: hasSession,
  });

  const titles = catalogQuery.data?.data ?? [];
  const hero = titles.find((t) => t.featured) ?? titles[0];
  const recs = recsQuery.data?.data ?? [];
  const recStrategy = recsQuery.data?.meta?.strategy as string | undefined;
  const continueWatching = (historyQuery.data?.data ?? []).filter((h) => !h.completed).slice(0, 4);

  return (
    <div className="space-y-12 pb-8">
      {/* Hero Banner */}
      <section className="relative flex min-h-[460px] items-end overflow-hidden border-b border-white/10">
        {hero?.backdrop_url && (
          <img
            src={hero.backdrop_url}
            alt={hero.title}
            className="absolute inset-0 h-full w-full object-cover opacity-55"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#090b10] via-[#090b10]/55 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#090b10] via-[#090b10]/60 to-transparent" />

        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 pb-12 pt-20 sm:px-6 lg:px-8">
          {hero ? (
            <div className="max-w-2xl space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/40 px-3 py-1 text-xs font-medium text-amber-300 backdrop-blur">
                <span>FEATURED</span>
                <span>•</span>
                <span>{formatPlanLabel(hero.required_plan_code)}</span>
                <span>•</span>
                <span>{hero.maturity_rating}</span>
              </div>
              <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
                {hero.title}
              </h1>
              <p className="text-base leading-relaxed text-slate-300 line-clamp-2 sm:text-lg">
                {hero.synopsis}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href={`/watch/${hero.id}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Watch Now
                </Link>
                <Link
                  href={`/titles/${hero.slug}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20"
                >
                  <Info className="h-4 w-4" />
                  More Info
                </Link>
                <span className="ml-2 text-xs text-slate-400">
                  {hero.release_year} • {formatDuration(hero.duration_seconds)}
                </span>
              </div>
            </div>
          ) : (
            <div className="max-w-xl space-y-4">
              <h1 className="text-4xl font-extrabold text-white">StreamSphere</h1>
              <p className="text-slate-300">
                {catalogQuery.isError
                  ? 'Catalog API is currently unreachable. Start the Express API and PostgreSQL database to browse titles.'
                  : 'Loading curated catalog...'}
              </p>
              <Link
                href="/catalog"
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white"
              >
                Open Catalog
              </Link>
            </div>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-12 px-4 sm:px-6 lg:px-8">
        {/* Continue Watching */}
        {continueWatching.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-red-500" />
              <h2 className="text-xl font-bold text-white">Continue Watching</h2>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {continueWatching.map((item) => (
                <TitleCard
                  key={item.content_id}
                  progressPct={Number(item.completion_pct)}
                  badgeText={`${Math.round(Number(item.completion_pct))}% watched`}
                  title={{
                    id: item.content_id ?? '',
                    slug: item.slug ?? '',
                    title: item.title ?? 'Untitled',
                    synopsis: '',
                    content_type: 'movie',
                    release_year: 2025,
                    duration_seconds: item.duration_seconds,
                    maturity_rating: 'PG-13',
                    required_plan_code: 'basic',
                    status: 'published',
                    featured: false,
                    poster_url: item.poster_url,
                  }}
                />
              ))}
            </div>
          </section>
        )}

        {/* Personalized Recommendations */}
        {recs.length > 0 && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-amber-400" />
                <h2 className="text-xl font-bold text-white">Recommended For You</h2>
              </div>
              {recStrategy && (
                <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
                  Engine: {recStrategy.replace(/_/g, ' ')}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {recs.map((t) => (
                <TitleCard
                  key={t.id}
                  title={t}
                  badgeText={t.recommendationReason?.replace(/_/g, ' ')}
                />
              ))}
            </div>
          </section>
        )}

        {/* Full Discovery Grid */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-white">Trending Now</h2>
            <Link href="/catalog" className="text-sm font-medium text-red-400 hover:text-red-300">
              View all →
            </Link>
          </div>
          {catalogQuery.isLoading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-56 animate-pulse rounded-xl bg-white/5" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {titles.slice(0, 8).map((t) => (
                <TitleCard key={t.id} title={t} />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
