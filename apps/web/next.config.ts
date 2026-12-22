import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Google profile pictures (user_metadata.avatar_url) are served from here.
    remotePatterns: [{ protocol: "https", hostname: "lh3.googleusercontent.com" }],
  },
};

export default nextConfig;
