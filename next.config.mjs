/** @type {import('next').NextConfig} */

const nextConfig = {
  // Meme Booth reads only these two reference folders from public at runtime.
  outputFileTracingExcludes: {
    '/api/booth/generate': ['public/!(starter-pack-refs|wojak-refs)/**'],
  },
  async redirects() {
    return [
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
