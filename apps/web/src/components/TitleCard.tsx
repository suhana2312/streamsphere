'use client';

import React from 'react';
import Link from 'next/link';
import { Play, Lock } from 'lucide-react';
import { formatDuration, formatPlanLabel } from '@/lib/api';
import type { ContentTitle } from '@/lib/types';

interface TitleCardProps {
  title: ContentTitle;
  progressPct?: number;
  badgeText?: string;
}

export function TitleCard({ title, progressPct, badgeText }: TitleCardProps) {
  const isPremium = title.required_plan_code === 'premium';
  const isBasic = title.required_plan_code === 'basic';

  return (
    <Link
      href={`/titles/${title.slug}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#111520] transition duration-300 hover:-translate-y-1 hover:border-white/25 hover:shadow-2xl hover:shadow-black/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-900">
        {title.poster_url ? (
          <img
            src={title.poster_url}
            alt={title.title}
            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
            loading="lazy"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 text-xs text-slate-400">
            No Artwork
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#111520] via-transparent to-black/30" />

        <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide backdrop-blur ${
              isPremium
                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40'
                : isBasic
                  ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/40'
                  : 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
            }`}
          >
            {(isPremium || isBasic) && <Lock className="h-2.5 w-2.5" />}
            {formatPlanLabel(title.required_plan_code)}
          </span>
          {badgeText && (
            <span className="rounded-md bg-black/65 px-2 py-0.5 text-[10px] font-medium text-slate-200 backdrop-blur">
              {badgeText}
            </span>
          )}
        </div>

        <span className="absolute right-2.5 top-2.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 backdrop-blur">
          {title.maturity_rating}
        </span>

        <div className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-600/95 text-white shadow-lg shadow-red-600/40">
            <Play className="h-5 w-5 translate-x-0.5 fill-current" />
          </span>
        </div>

        {typeof progressPct === 'number' && progressPct > 0 && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
            <div
              className="h-full bg-red-500 transition-all"
              style={{ width: `${Math.min(100, Math.max(2, progressPct))}%` }}
            />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1 p-3.5">
        <h3 className="truncate text-sm font-semibold text-white group-hover:text-red-400">
          {title.title}
        </h3>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="capitalize">{title.content_type}</span>
          <span>•</span>
          <span>{title.release_year}</span>
          <span>•</span>
          <span>{formatDuration(title.duration_seconds)}</span>
        </div>
      </div>
    </Link>
  );
}
