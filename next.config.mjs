/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Standalone output is only needed for the Docker image (NEXT_OUTPUT=standalone);
  // local `next build` / `next dev` keep the default behaviour.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // Allow a build to a separate directory so it never fights a running
  // `next dev`, which holds `.next` open on Windows.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  images: {
    remotePatterns: [],
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  async rewrites() {
    // The browser always calls same-origin `/api/*`; the Next server proxies to
    // Express. Inside Docker `localhost` is the frontend container itself, so the
    // destination must be the Compose service name. Default stays unchanged for
    // local development. Evaluated at build time (baked into the route manifest),
    // hence a build ARG in Dockerfile.frontend.
    const backend = process.env.BACKEND_INTERNAL_URL || "http://localhost:5000";
    return [
      {
        source: "/api/:path*",
        destination: `${backend}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
