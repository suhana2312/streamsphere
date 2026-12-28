'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { apiFetch, ApiError, saveSession } from '@/lib/api';

const LoginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password is required'),
});

type LoginForm = z.infer<typeof LoginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const [serverError, setServerError] = useState('');
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({ resolver: zodResolver(LoginSchema) });

  const onSubmit = async (values: LoginForm) => {
    setServerError('');
    try {
      const res = await apiFetch<{
        user: unknown;
        deviceId: string;
        tokens: { accessToken: string; refreshToken: string };
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ ...values, deviceKey: 'web-browser-player', deviceName: 'Web Browser', deviceType: 'web' }),
      });
      saveSession(res.data.tokens.accessToken, res.data.tokens.refreshToken, res.data.user, res.data.deviceId);
      router.push('/');
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Sign-in failed. Check API availability.');
    }
  };

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-16">
      <div className="space-y-6 rounded-2xl border border-white/10 bg-[#111520] p-8 shadow-2xl">
        <div className="space-y-1 text-center">
          <h1 className="text-2xl font-bold text-white">Sign in to StreamSphere</h1>
          <p className="text-sm text-slate-400">Access personalized picks, playlists, and HD playback.</p>
        </div>

        {serverError && (
          <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label htmlFor="email" className="mb-1 block text-xs font-medium text-slate-300">Email</label>
            <input
              id="email"
              type="email"
              {...register('email')}
              className="w-full rounded-lg border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-white focus:border-red-500 focus:outline-none"
            />
            {errors.email && <p className="mt-1 text-xs text-red-400">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="password" className="mb-1 block text-xs font-medium text-slate-300">Password</label>
            <input
              id="password"
              type="password"
              {...register('password')}
              className="w-full rounded-lg border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-white focus:border-red-500 focus:outline-none"
            />
            {errors.password && <p className="mt-1 text-xs text-red-400">{errors.password.message}</p>}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-red-600 py-2.5 text-sm font-semibold text-white transition hover:bg-red-500 disabled:opacity-50"
          >
            {isSubmitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="space-y-2 border-t border-white/10 pt-4 text-xs text-slate-400">
          <p className="font-medium text-slate-300">Local sandbox demo accounts (password from seed env):</p>
          <div className="flex flex-wrap gap-2">
            {[
              ['Viewer (Basic)', 'viewer@streamsphere.example'],
              ['Expired Sub', 'expired@streamsphere.example'],
              ['Admin', 'admin@streamsphere.example'],
            ].map(([label, email]) => (
              <button
                key={email}
                type="button"
                onClick={() => {
                  setValue('email', email);
                  setValue('password', 'StreamSphere#2026!');
                }}
                className="rounded border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300 hover:bg-white/10"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <p className="text-center text-sm text-slate-400">
          New here?{' '}
          <Link href="/register" className="font-medium text-red-400 hover:underline">
            Create a free account
          </Link>
        </p>
      </div>
    </div>
  );
}
