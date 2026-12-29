import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  pageExtensions: ["ts", "tsx", "mdx"],
  images: {
    formats: ["image/avif", "image/webp"],
  },
  // The page of Apex is plain files, in public/apex.
  rewrites: async () => [{ source: "/apex", destination: "/apex/index.html" }],
  // Its downloads are the files of the latest release, and what installs them
  // is kept with Apex.
  redirects: async () => [
    {
      source: "/apex/:file((?:windows|macos|linux)[^/]*\\.(?:zip|gz))",
      destination: "https://github.com/shivajreddy/apex/releases/latest/download/apex-:file",
      permanent: false,
    },
    {
      source: "/apex/install.:kind(sh|ps1)",
      destination: "https://raw.githubusercontent.com/shivajreddy/apex/main/install.:kind",
      permanent: false,
    },
  ],
};

export default nextConfig;
