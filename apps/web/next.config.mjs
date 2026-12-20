import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["postgres", "ioredis", "bullmq"],
  transpilePackages: ["@triage/db", "@triage/queue", "@triage/shared"],
  webpack: (config) => {
    // Explicit '@' alias so Vercel / webpack always resolves '@/...' to src/.
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      "@": path.resolve(__dirname, "src"),
    };
    // Workspaces use NodeNext-style ".js" imports of sibling ".ts" files.
    // Webpack doesn't do that remap by default.
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
};
export default nextConfig;
