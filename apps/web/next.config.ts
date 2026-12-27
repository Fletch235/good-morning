import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Both settings are needed to stop `next dev` writing AGENTS.md. The second
  // also turns off Next's upgrade and security reminders.
  agentRules: false,
  experimental: { agentUpgrade: false },
  images: {
    // Google profile pictures (user_metadata.avatar_url) are served from here.
    remotePatterns: [{ protocol: "https", hostname: "lh3.googleusercontent.com" }],
  },
};

export default nextConfig;
