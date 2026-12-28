'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Lock,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
} from 'lucide-react';
import { apiFetch, ApiError, getStoredSession, formatDuration } from '@/lib/api';
import type { PlaybackAuthResponse } from '@/lib/types';

export default function WatchPage() {
  const params = useParams<{ id: string }>();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [authData, setAuthData] = useState<PlaybackAuthResponse | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState('Initializing secure session...');
  const [verifyMsg, setVerifyMsg] = useState('');

  // Custom player control state
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);

  const authorizePlayback = async () => {
    setLoading(true);
    setError(null);
    setVerifyMsg('');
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
      setSyncStatus(`Authorized (${res.data.maxResolution.toUpperCase()}) • Token active`);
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

  const syncProgressNow = async (sessionId: string) => {
    const video = videoRef.current;
    const pos = Math.floor(video?.currentTime ?? currentTime ?? 0);
    const dur = Math.max(60, Math.floor(video?.duration || duration || 600));
    try {
      const res = await apiFetch<{ refreshedToken: string; tokenExpiresAt: string }>(
        `/playback/sessions/${sessionId}/heartbeat`,
        {
          method: 'POST',
          body: JSON.stringify({ positionSeconds: pos, durationSeconds: dur }),
        },
      );
      setAuthData((prev) =>
        prev ? { ...prev, playbackToken: res.data.refreshedToken, tokenExpiresAt: res.data.tokenExpiresAt } : prev,
      );
      setSyncStatus(`Synced at ${pos}s • Token refreshed until ${new Date(res.data.tokenExpiresAt).toLocaleTimeString()}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        video?.pause();
        setError({ code: err.code, message: err.message });
        setAuthData(null);
      } else {
        setSyncStatus('Heartbeat retrying...');
      }
    }
  };

  useEffect(() => {
    authorizePlayback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  // Periodic heartbeat + clean session teardown
  useEffect(() => {
    if (!authData) return;
    const sid = authData.sessionId;
    const interval = setInterval(() => syncProgressNow(sid), 15_000);
    return () => {
      clearInterval(interval);
      apiFetch(`/playback/sessions/${sid}/end`, { method: 'POST' }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authData?.sessionId]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  const handleSeek = (val: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = val;
    setCurrentTime(val);
  };

  const handleVolume = (val: number) => {
    const v = videoRef.current;
    setVolume(val);
    setMuted(val === 0);
    if (v) {
      v.volume = val;
      v.muted = val === 0;
    }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    const next = !muted;
    setMuted(next);
    if (v) v.muted = next;
  };

  const changeRate = (nextRate: number) => {
    setRate(nextRate);
    if (videoRef.current) videoRef.current.playbackRate = nextRate;
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else containerRef.current.requestFullscreen().catch(() => {});
  };

  const verifyTokenLive = async () => {
    if (!authData) return;
    setVerifyMsg('Checking live entitlement & JTI blacklist...');
    try {
      const res = await apiFetch<{ valid: boolean; maxResolution: string }>('/playback/verify-token', {
        method: 'POST',
        body: JSON.stringify({ token: authData.playbackToken }),
      });
      setVerifyMsg(`Server verified: VALID (${res.data.maxResolution.toUpperCase()})`);
    } catch (err) {
      setVerifyMsg(err instanceof ApiError ? `Blocked (${err.status}): ${err.code}` : 'Verification failed');
    }
  };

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
          <div ref={containerRef} className="overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl">
            <video
              ref={videoRef}
              className="aspect-video w-full cursor-pointer"
              src={authData.sandboxMediaUrl}
              onClick={togglePlay}
              onPlay={() => setPlaying(true)}
              onPause={() => {
                setPlaying(false);
                syncProgressNow(authData.sessionId);
              }}
              onEnded={() => {
                setPlaying(false);
                syncProgressNow(authData.sessionId);
              }}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration || 0;
                setDuration(dur);
                if (authData.resumePositionSeconds > 0 && dur > authData.resumePositionSeconds) {
                  e.currentTarget.currentTime = authData.resumePositionSeconds;
                  setCurrentTime(authData.resumePositionSeconds);
                }
              }}
            >
              Your browser does not support HTML5 video playback.
            </video>

            {/* Enhanced accessible player controls */}
            <div className="space-y-2 border-t border-white/10 bg-[#0d111a] px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="w-12 text-xs font-mono text-slate-400">
                  {Math.floor(currentTime / 60)}:{String(Math.floor(currentTime % 60)).padStart(2, '0')}
                </span>
                <input
                  type="range"
                  aria-label="Seek timeline"
                  min={0}
                  max={Math.max(1, duration)}
                  step={1}
                  value={currentTime}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  className="h-1.5 flex-1 cursor-pointer accent-red-600"
                />
                <span className="w-14 text-right text-xs font-mono text-slate-400">
                  {duration > 0 ? formatDuration(Math.floor(duration)) : '0m'}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={playing ? 'Pause' : 'Play'}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-500"
                  >
                    {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5 fill-current" />}
                  </button>
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
                  >
                    {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                  <input
                    type="range"
                    aria-label="Volume"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => handleVolume(Number(e.target.value))}
                    className="w-20 accent-red-500"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <select
                    aria-label="Playback speed"
                    value={rate}
                    onChange={(e) => changeRate(Number(e.target.value))}
                    className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-xs text-white"
                  >
                    <option value={0.75}>0.75x</option>
                    <option value={1}>1.0x</option>
                    <option value={1.25}>1.25x</option>
                    <option value={1.5}>1.5x</option>
                    <option value={2}>2.0x</option>
                  </select>
                  <span className="rounded bg-emerald-500/15 px-2 py-1 text-xs font-semibold text-emerald-300">
                    {authData.maxResolution.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label="Fullscreen"
                    className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
                  >
                    <Maximize className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/10 bg-[#111520] p-4 text-xs text-slate-300 md:grid-cols-4">
            <div>
              <p className="text-slate-500">Title</p>
              <p className="font-semibold text-white">{authData.title}</p>
            </div>
            <div>
              <p className="text-slate-500">Session ID</p>
              <p className="truncate font-mono text-white">{authData.sessionId}</p>
            </div>
            <div>
              <p className="text-slate-500">Signed Token Expiry</p>
              <p className="font-mono text-white">{new Date(authData.tokenExpiresAt).toLocaleTimeString()}</p>
            </div>
            <div className="flex flex-col items-start justify-between gap-1">
              <button
                type="button"
                onClick={verifyTokenLive}
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
              >
                Verify Token Server-Side
              </button>
              {verifyMsg && <span className="text-[11px] text-slate-300">{verifyMsg}</span>}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
