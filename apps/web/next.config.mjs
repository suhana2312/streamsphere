/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: process.env.VERCEL ? undefined : 'standalone',
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
