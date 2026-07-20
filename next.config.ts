import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Include docs/ in the serverless bundle so lib/companion/corpus.ts can
  // read DevSignal_Case_Studies.md at runtime. Without this Vercel's file
  // tracer ignores runtime fs.readFile paths and the file is absent in
  // production, breaking every companion card request with ENOENT.
  outputFileTracingIncludes: {
    "/api/companion": ["./docs/**"],
  },
};

export default nextConfig;
