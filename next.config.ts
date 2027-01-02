import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [{source:"/:path*",headers:[
      {key:"X-Content-Type-Options",value:"nosniff"},
      {key:"X-Frame-Options",value:"DENY"},
      {key:"Referrer-Policy",value:"strict-origin-when-cross-origin"},
      {key:"Permissions-Policy",value:"camera=(self), microphone=(self), geolocation=()"},
    ]},{source:"/api/:path*",headers:[{key:"Cache-Control",value:"private, no-store"}]}];
  },
  serverExternalPackages: ["pdf-parse", "mammoth", "pdf-lib"],
  experimental: {
    serverActions: {
      bodySizeLimit: "25mb",
    },
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
