import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@production-tracker/shared-types"],
  outputFileTracingExcludes: {
    "/*": ["C:/Users/**/Application Data/**", "C:/Users/**/AppData/**"],
  },
};

export default nextConfig;
