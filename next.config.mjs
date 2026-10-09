
const nextConfig = {
  images: {
    unoptimized: true,
  },
  env: {
    /* Developer mode is a build-time constant, so it has to reach the browser
       bundle by name. `lib/developer-mode.ts` derives the client-side value
       from this mirrored copy of DEVELOPER_MODE. */
    NEXT_PUBLIC_DEVELOPER_MODE: process.env.DEVELOPER_MODE ?? "",
  },
}

export default nextConfig
