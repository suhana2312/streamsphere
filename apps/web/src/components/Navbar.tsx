'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Film, Search, ListVideo, ShieldCheck, User, LogOut } from 'lucide-react';
import { clearSession, getStoredSession, apiFetch } from '@/lib/api';
import type { AuthUser } from '@/lib/types';

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    const sync = () => {
      const s = getStoredSession();
      setUser(s?.user ?? null);
    };
    sync();
    window.addEventListener('ss-auth-changed', sync);
    return () => window.removeEventListener('ss-auth-changed', sync);
  }, []);

  const handleLogout = async () => {
    try {
      const s = getStoredSession();
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: s?.refreshToken }),
      });
    } catch {
      // Clear local session regardless of network state
    }
    clearSession();
    router.push('/');
  };

  const isStaff = user && ['content_editor', 'media_ops', 'subscription_support', 'admin'].includes(user.role);

  const navLink = (href: string, label: string, Icon: React.ComponentType<{ className?: string }>) => {
    const active = pathname === href;
    return (
      <Link
        href={href}
        className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
          active
            ? 'bg-white/15 text-white'
            : 'text-slate-300 hover:bg-white/5 hover:text-white'
        }`}
      >
        <Icon className="h-4 w-4" />
        <span>{label}</span>
      </Link>
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#090b10]/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-white">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 shadow-lg shadow-red-600/30">
              <Film className="h-4 w-4 text-white" />
            </span>
            <span>StreamSphere</span>
          </Link>
          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {navLink('/catalog', 'Browse', Search)}
            {user && navLink('/playlists', 'Playlists', ListVideo)}
            {isStaff && navLink('/admin', 'Studio & Ops', ShieldCheck)}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <Link
                href="/account"
                className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-slate-200 transition hover:bg-white/10"
              >
                <User className="h-4 w-4 text-red-400" />
                <span className="hidden sm:inline">{user.displayName}</span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-slate-300">
                  {user.role.replace('_', ' ')}
                </span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign out"
                className="rounded-full p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="rounded-full px-4 py-1.5 text-sm font-medium text-slate-200 transition hover:text-white"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="rounded-full bg-red-600 px-4 py-1.5 text-sm font-semibold text-white shadow-md shadow-red-600/25 transition hover:bg-red-500"
              >
                Start Free
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
