import React from 'react';
import Link from 'next/link';

export function Footer() {
  return (
    <footer className="mt-16 border-t border-white/10 bg-[#07090d] py-8 text-sm text-slate-400">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6 lg:px-8">
        <div>
          <span className="font-semibold text-white">StreamSphere</span>{' '}
          <span className="text-slate-500">• Sandbox OTT Platform (Synthetic Media & Payments)</span>
        </div>
        <div className="flex items-center gap-5">
          <Link href="/catalog" className="hover:text-white">Catalog</Link>
          <Link href="/account" className="hover:text-white">Subscriptions</Link>
          <Link href="/admin" className="hover:text-white">Operations</Link>
        </div>
      </div>
    </footer>
  );
}
