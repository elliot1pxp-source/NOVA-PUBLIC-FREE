
const nextConfig = {
  images: {
    unoptimized: true,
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
