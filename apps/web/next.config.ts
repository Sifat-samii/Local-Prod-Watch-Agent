import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

const nextConfig: NextConfig = {
  transpilePackages: ["@production-tracker/shared-types"],
  outputFileTracingExcludes: {
    "/*": ["C:/Users/**/Application Data/**", "C:/Users/**/AppData/**"],
  },
};

export default withBundleAnalyzer(nextConfig);
