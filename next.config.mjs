/**
 * When STATIC_EXPORT=1, produce a fully static build (`out/`) that can be
 * served by any static file server (used by scripts/build-static.mjs).
 */
const isStaticExport = process.env.STATIC_EXPORT === "1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(isStaticExport ? { output: "export" } : {}),
  images: {
    // Static export has no image optimization server; serve originals as-is.
    ...(isStaticExport ? { unoptimized: true } : {}),
    remotePatterns: [
      {
        protocol: "https",
        hostname: "2rvfpvdxbmcw4ua7.public.blob.vercel-storage.com",
      },
    ],
  },
};

export default nextConfig;
