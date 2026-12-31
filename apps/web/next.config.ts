import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@krafta/api-client"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
      },
    ],
  },
};

export default nextConfig;
