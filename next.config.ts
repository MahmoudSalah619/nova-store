import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  // The assistant reads these Markdown files at runtime, so deploy them with the chat route.
  outputFileTracingIncludes: { "/api/chat": ["./knowledge/**/*.md", "./lib/ai/skills/*.md"] },
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    // Product, category and brand images come from the store API.
    remotePatterns: [new URL("https://ecommerce.routemisr.com/**")],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
