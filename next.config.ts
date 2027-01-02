import type { NextConfig } from "next";

const useMock = process.env.API_MOCK === "1";

const nextConfig: NextConfig = {
  rewrites: async () => ({
    // Before the app's own routes, so the mock also wins once they exist.
    beforeFiles: useMock
      ? [{ source: "/api/:path*", destination: "http://localhost:4010/:path*" }]
      : [],
  }),
};

export default nextConfig;
