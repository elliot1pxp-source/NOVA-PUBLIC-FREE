import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { IBM_Plex_Mono, Source_Serif_4 } from "next/font/google";
import { isAdminAuthorizedFromHeaders } from "@/lib/admin-auth";
import AdminConsole from "./admin-console";

export const dynamic = "force-dynamic";

const adminMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-admin-mono",
});

const adminSerif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-admin-serif",
});

/**
 * Server-side gate for the admin control room.
 *
 * The console used to be an unguarded client component: the full UI shipped to
 * every visitor and authenticated in the browser after mount, so the pathname
 * was the only thing protecting it. This wrapper verifies the signed admin
 * session cookie on the server, before any of the console's JS is sent.
 *
 * The API routes under /api/admin/* are gated independently by
 * isAdminAuthorized(), so this is defense in depth rather than the sole check.
 */
export default async function AdminGatePage() {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);

  const merged = new Headers();
  for (const [key, value] of headerList.entries()) merged.set(key, value);
  for (const cookie of cookieStore.getAll()) {
    merged.append("cookie", `${cookie.name}=${cookie.value}`);
  }

  if (!isAdminAuthorizedFromHeaders(merged)) {
    redirect("/gihreheiedjvdkvhdkjpp1/login");
  }

  return (
    <div className={`${adminMono.variable} ${adminSerif.variable}`}>
      <AdminConsole />
    </div>
  );
}
