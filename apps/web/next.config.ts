import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@production-tracker/shared-types"],
};

export default nextConfig;
