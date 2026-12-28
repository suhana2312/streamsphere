'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Play, Info, Sparkles, Clock, Bookmark } from 'lucide-react';
import { apiFetch, formatDuration, formatPlanLabel } from '@/lib/api';
import { useAuthSession } from '@/lib/useAuthSession';
import { TitleCard } from '@/components/TitleCard';
import type { Category, ContentTitle, WatchProgressItem } from '@/lib/types';

export default function HomePage() {
  const { user } = useAuthSession();
  const hasSession = Boolean(user);

  const catalogQuery = useQuery({
    queryKey: ['catalog', 'home'],
    queryFn: () => apiFetch<ContentTitle[]>('/catalog?limit=24'),
  });

  const catsQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetch<Category[]>('/catalog/categories'),
  });

  const recsQuery = useQuery({
    queryKey: ['recommendations', hasSession, user?.id],
    queryFn: () => apiFetch<ContentTitle[]>('/analytics/recommendations?limit=6'),
  });

  const historyQuery = useQuery({
    queryKey: ['watch-history', user?.id],
    queryFn: () => apiFetch<WatchProgressItem[]>('/watch-history'),
    enabled: hasSession,
  });

  const watchlistQuery = useQuery({
    queryKey: ['watchlist', user?.id],
    queryFn: () => apiFetch<ContentTitle[]>('/watchlist'),
    enabled: hasSession,
  });

  const titles = catalogQuery.data?.data ?? [];
  const hero = titles.find((t) => t.featured) ?? titles[0];
  const recs = recsQuery.data?.data ?? [];
  const recStrategy = recsQuery.data?.meta?.strategy as string | undefined;
  const continueWatching = (historyQuery.data?.data ?? []).filter((h) => !h.completed).slice(0, 4);
  const watchlist = (watchlistQuery.data?.data ?? []).slice(0, 4);
  const categories = catsQuery.data?.data ?? [];
  const movies = titles.filter((t) => t.content_type === 'movie').slice(0, 4);
  const docs = titles.filter((t) => t.content_type === 'documentary').slice(0, 4);
  const seriesAndShorts = titles.filter((t) => t.content_type === 'series' || t.content_type === 'short').slice(0, 4);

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
              <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">{hero.title}</h1>
              <p className="text-base leading-relaxed text-slate-300 line-clamp-2 sm:text-lg">{hero.synopsis}</p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href={`/watch/${hero.id}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500"
                >
                  <Play className="h-4 w-4 fill-current" /> Watch Now
                </Link>
                <Link
                  href={`/titles/${hero.slug}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20"
                >
                  <Info className="h-4 w-4" /> More Info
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
                  ? 'Catalog API is currently unreachable. Please try again shortly.'
                  : 'Loading curated catalog...'}
              </p>
            </div>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-12 px-4 sm:px-6 lg:px-8">
        {/* Category Quick Chips */}
        {categories.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Explore:</span>
            {categories.map((c) => (
              <Link
                key={c.slug}
                href={`/catalog?category=${encodeURIComponent(c.slug)}`}
                className="rounded-full border border-white/10 bg-[#111520] px-4 py-1.5 text-xs font-medium text-slate-200 transition hover:border-red-500/60 hover:bg-white/10 hover:text-white"
              >
                {c.name}
              </Link>
            ))}
          </div>
        )}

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

        {/* My Watchlist */}
        {watchlist.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bookmark className="h-5 w-5 text-sky-400" />
                <h2 className="text-xl font-bold text-white">My Watchlist</h2>
              </div>
              <Link href="/playlists?tab=watchlist" className="text-sm font-medium text-red-400 hover:text-red-300">
                Manage →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {watchlist.map((t) => (
                <TitleCard key={t.id} title={t} />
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
                <TitleCard key={t.id} title={t} badgeText={t.recommendationReason?.replace(/_/g, ' ')} />
              ))}
            </div>
          </section>
        )}

        {/* Movies Row */}
        {movies.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-white">Featured Movies</h2>
              <Link href="/catalog?type=movie" className="text-sm font-medium text-red-400 hover:text-red-300">
                All Movies →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {movies.map((t) => (
                <TitleCard key={t.id} title={t} />
              ))}
            </div>
          </section>
        )}

        {/* Documentaries Row */}
        {docs.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-white">Documentaries</h2>
              <Link href="/catalog?type=documentary" className="text-sm font-medium text-red-400 hover:text-red-300">
                All Documentaries →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {docs.map((t) => (
                <TitleCard key={t.id} title={t} />
              ))}
            </div>
          </section>
        )}

        {/* Series & Shorts Row */}
        {seriesAndShorts.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-white">Series & Engineering Shorts</h2>
              <Link href="/catalog?type=short" className="text-sm font-medium text-red-400 hover:text-red-300">
                Browse All →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {seriesAndShorts.map((t) => (
                <TitleCard key={t.id} title={t} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
