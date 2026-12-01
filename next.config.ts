import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["@neondatabase/serverless"],
  experimental: {
    agentUpgrade: "security",
  },
};

export default nextConfig;
