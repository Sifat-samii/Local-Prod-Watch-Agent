import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

const allowedDevOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  transpilePackages: ["@production-tracker/shared-types"],
  ...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
  outputFileTracingExcludes: {
    "/*": ["C:/Users/**/Application Data/**", "C:/Users/**/AppData/**"],
  },
};

export default withBundleAnalyzer(nextConfig);
