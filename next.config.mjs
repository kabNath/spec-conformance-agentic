// output: "standalone" → .next/standalone/server.js with only the traced dependencies (the container image).
// No Content-Security-Policy for scripts: Clerk loads its own, and a wrong list breaks sign-in without any test noticing.
const headers = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];
const nextConfig = { output: "standalone", poweredByHeader: false, serverExternalPackages: ["langsmith"], headers: async () => [{ source: "/:path*", headers }] };
export default nextConfig;
