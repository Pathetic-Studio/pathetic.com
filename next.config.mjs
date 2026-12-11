// Both image generators read only these two reference folders from public.
const otherPublicAssets = ['public/!(starter-pack-refs|wojak-refs)/**'];

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingExcludes: {
    '/api/booth/generate': otherPublicAssets,
    '/api/starter-pack': otherPublicAssets,
  },
  async redirects() {
    return [
      {
        source: '/jobs-breakout',
        destination: '/jobs',
        permanent: true,
      },
      {
        source: '/jobs-breakout/:path+',
        destination: '/jobs/:path+',
        permanent: true,
      },
      {
        source: '/case-study/:path*',
        destination: '/work/:path*',
        permanent: true,
      },
      {
        source: '/index',
        destination: '/',
        permanent: true,
      },
    ]
  },
  images: {
    unoptimized: true,
    qualities: [100],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.sanity.io",
      },
    ],
  },
};

export default nextConfig;
