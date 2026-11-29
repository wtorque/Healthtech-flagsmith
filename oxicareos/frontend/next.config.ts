import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // OxiCareOS embeds MedVi; nothing may embed OxiCareOS (clickjacking on the admin switches).
  headers: async () => [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" }] }],
  // Pin the workspace root: a stray lockfile in the home folder otherwise makes Turbopack
  // treat the whole home directory as the project (slow first compile, hung dev server).
  turbopack: { root: __dirname },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "ui-avatars.com" },
    ],
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts"],
  },
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1",
    NEXT_PUBLIC_SOCKET_URL: process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:5000",
  },
};

export default nextConfig;
