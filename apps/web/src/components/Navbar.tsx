'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Film, Search, ListVideo, ShieldCheck, User, LogOut, Menu, X } from 'lucide-react';
import { clearSession, getStoredSession, apiFetch } from '@/lib/api';
import { useAuthSession } from '@/lib/useAuthSession';

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuthSession();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    try {
      const s = getStoredSession();
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: s?.refreshToken }),
      }, false);
    } catch {
      // Clear local session regardless of network state
    }
    clearSession();
    setMobileOpen(false);
    router.push('/');
  };

  const isStaff = user && ['content_editor', 'media_ops', 'subscription_support', 'admin'].includes(user.role);

  const navLink = (href: string, label: string, Icon: React.ComponentType<{ className?: string }>, mobile = false) => {
    const active = pathname === href;
    return (
      <Link
        href={href}
        onClick={() => mobile && setMobileOpen(false)}
        className={`flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium transition ${
          active ? 'bg-white/15 text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white'
        }`}
      >
        <Icon className="h-4 w-4" />
        <span>{label}</span>
      </Link>
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#090b10]/90 backdrop-blur-xl">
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
            {user && navLink('/playlists', 'My List & Playlists', ListVideo)}
            {isStaff && navLink('/admin', 'Studio & Ops', ShieldCheck)}
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {user ? (
            <>
              <Link
                href="/account"
                className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-slate-200 transition hover:bg-white/10"
              >
                <User className="h-4 w-4 text-red-400" />
                <span className="hidden sm:inline">{user.displayName}</span>
                <span className="hidden rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-slate-300 lg:inline">
                  {user.role.replace('_', ' ')}
                </span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign out"
                className="hidden rounded-full p-2 text-slate-400 transition hover:bg-white/10 hover:text-white md:inline-flex"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </>
          ) : (
            <div className="hidden items-center gap-2 md:flex">
              <Link href="/login" className="rounded-full px-4 py-1.5 text-sm font-medium text-slate-200 hover:text-white">
                Sign in
              </Link>
              <Link
                href="/register"
                className="rounded-full bg-red-600 px-4 py-1.5 text-sm font-semibold text-white shadow-md shadow-red-600/25 hover:bg-red-500"
              >
                Start Free
              </Link>
            </div>
          )}

          <button
            type="button"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex rounded-lg border border-white/10 p-2 text-slate-200 hover:bg-white/10 md:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Responsive mobile drawer */}
      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="space-y-1 border-t border-white/10 bg-[#0d1018] px-4 py-3 md:hidden"
        >
          {navLink('/catalog', 'Browse Catalog', Search, true)}
          {user && navLink('/playlists', 'My List & Playlists', ListVideo, true)}
          {user && navLink('/account', 'Account & Subscriptions', User, true)}
          {isStaff && navLink('/admin', 'Studio & Ops', ShieldCheck, true)}
          {user ? (
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-2 rounded-full px-3.5 py-2 text-left text-sm font-medium text-red-300 hover:bg-red-500/10"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          ) : (
            <div className="flex gap-2 pt-2">
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="flex-1 rounded-lg border border-white/15 py-2 text-center text-sm text-white"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                onClick={() => setMobileOpen(false)}
                className="flex-1 rounded-lg bg-red-600 py-2 text-center text-sm font-semibold text-white"
              >
                Start Free
              </Link>
            </div>
          )}
        </nav>
      )}
    </header>
  );
}
