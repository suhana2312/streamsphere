'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Lock, ShieldCheck, AlertTriangle, RefreshCw } from 'lucide-react';
import { apiFetch, ApiError, getStoredSession } from '@/lib/api';
import type { PlaybackAuthResponse } from '@/lib/types';

export default function WatchPage() {
  const params = useParams<{ id: string }>();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [authData, setAuthData] = useState<PlaybackAuthResponse | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<string>('Initializing secure session...');

  const authorizePlayback = async () => {
    setLoading(true);
    setError(null);
    const session = getStoredSession();
    if (!session) {
      setError({ code: 'AUTH_REQUIRED', message: 'Please sign in to verify your playback entitlement.' });
      setLoading(false);
      return;
    }

    try {
      const res = await apiFetch<PlaybackAuthResponse>('/playback/authorize', {
        method: 'POST',
        body: JSON.stringify({
          contentId: params.id,
          deviceId: session.deviceId ?? undefined,
          deviceKey: 'web-browser-player',
          deviceName: 'StreamSphere Web Player',
          deviceType: 'web',
        }),
      });
      setAuthData(res.data);
      setSyncStatus(`Authorized (${res.data.maxResolution}) • Token active`);
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({ code: 'PLAYBACK_ERROR', message: 'Failed to authorize playback session.' });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    authorizePlayback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  // Periodic heartbeat progress sync + live entitlement verification
  useEffect(() => {
    if (!authData) return;
    const interval = setInterval(async () => {
      const video = videoRef.current;
      const pos = Math.floor(video?.currentTime ?? 0);
      const dur = Math.max(60, Math.floor(video?.duration || 600));
      try {
        const res = await apiFetch<{ tokenExpiresAt: string }>(`/playback/sessions/${authData.sessionId}/heartbeat`, {
          method: 'POST',
          body: JSON.stringify({ positionSeconds: pos, durationSeconds: dur }),
        });
        setSyncStatus(`Progress synced at ${pos}s • Token refreshed until ${new Date(res.data.tokenExpiresAt).toLocaleTimeString()}`);
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          video?.pause();
          setError({ code: err.code, message: err.message });
          setAuthData(null);
        } else {
          setSyncStatus('Heartbeat retrying...');
        }
      }
    }, 15_000);

    return () => {
      clearInterval(interval);
      apiFetch(`/playback/sessions/${authData.sessionId}/end`, { method: 'POST' }).catch(() => {});
    };
  }, [authData]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/catalog" className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Back to Catalog
        </Link>
        {authData && (
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{syncStatus}</span>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex aspect-video w-full items-center justify-center rounded-2xl border border-white/10 bg-[#111520] text-slate-400">
          Authorizing subscription entitlement and issuing signed playback URL...
        </div>
      ) : error ? (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-4 rounded-2xl border border-red-500/30 bg-[#140d10] p-8 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/15 text-red-400">
            {error.code.includes('PLAN') || error.code.includes('SUBSCRIPTION') || error.code === 'AUTH_REQUIRED' ? (
              <Lock className="h-7 w-7" />
            ) : (
              <AlertTriangle className="h-7 w-7" />
            )}
          </div>
          <div className="space-y-1">
            <p className="text-xs font-mono uppercase tracking-wider text-red-400">{error.code}</p>
            <h1 className="text-xl font-bold text-white">Playback Blocked Server-Side</h1>
            <p className="max-w-md text-sm text-slate-300">{error.message}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {error.code === 'AUTH_REQUIRED' ? (
              <Link href="/login" className="rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white">
                Sign In
              </Link>
            ) : (
              <Link href="/account" className="rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white">
                Manage Subscription & Devices
              </Link>
            )}
            <button
              type="button"
              onClick={authorizePlayback}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white hover:bg-white/10"
            >
              <RefreshCw className="h-4 w-4" /> Retry
            </button>
          </div>
        </div>
      ) : authData ? (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl">
            <video
              ref={videoRef}
              controls
              autoPlay
              className="aspect-video w-full"
              src={authData.sandboxMediaUrl}
              onLoadedMetadata={(e) => {
                if (authData.resumePositionSeconds > 0 && e.currentTarget.duration > authData.resumePositionSeconds) {
                  e.currentTarget.currentTime = authData.resumePositionSeconds;
                }
              }}
            >
              Your browser does not support HTML5 video playback.
            </video>
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/10 bg-[#111520] p-4 text-xs text-slate-300 md:grid-cols-3">
            <div>
              <p className="text-slate-500">Session ID</p>
              <p className="font-mono text-white">{authData.sessionId}</p>
            </div>
            <div>
              <p className="text-slate-500">Authorized Quality</p>
              <p className="font-semibold text-emerald-400">{authData.maxResolution.toUpperCase()}</p>
            </div>
            <div>
              <p className="text-slate-500">Signed Token Expiry</p>
              <p className="font-mono text-white">{new Date(authData.tokenExpiresAt).toLocaleTimeString()}</p>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
