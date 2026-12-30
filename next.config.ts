import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  pageExtensions: ["ts", "tsx", "mdx"],
  images: {
    formats: ["image/avif", "image/webp"],
  },
  // Not a 308: Windows PowerShell, which runs its install line, does not follow one.
  redirects: async () => [
    { source: "/apex/:path*", destination: "https://geolo.gy/apex/:path*", statusCode: 301 },
  ],
};

export default nextConfig;
