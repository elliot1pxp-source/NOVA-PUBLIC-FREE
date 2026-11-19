
const nextConfig = {
  images: {
    unoptimized: true,
  },
  async headers() {
    const headers = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), geolocation=()" },
      { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
      {
        key: "Content-Security-Policy",
        value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
      },
    ];

    if (process.env.NODE_ENV === "production") {
      headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000" });
    }

    return [{ source: "/:path*{/}?", headers }];
  },
  env: {
    /* Developer mode is a build-time constant, so it has to reach the browser
       bundle by name. `lib/developer-mode.ts` derives the client-side value
       from this mirrored copy of DEVELOPER_MODE. */
    NEXT_PUBLIC_DEVELOPER_MODE: process.env.DEVELOPER_MODE ?? "",
    /* Local mode is also a build-time constant and must be mirrored for the
       client bundle when the app is self-hosted on a personal machine. */
    NEXT_PUBLIC_LOCAL: process.env.LOCAL ?? process.env.local ?? "",
  },
}

export default nextConfig
