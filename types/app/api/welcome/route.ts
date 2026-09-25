import { NextResponse } from "next/server";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";
import { DEFAULT_WELCOME } from "@/lib/welcome";

export const dynamic = "force-dynamic";
export const revalidate = 0;


export async function GET() {
  try {
    const settings = await readData<{
      welcomeSubtitle?: string;
      showWelcomeSubtitle?: boolean;
      showThinkingContext?: boolean;
    }>(STORAGE_KEYS.GLOBAL_SETTINGS, {});

    return NextResponse.json(
      {
        welcomeSubtitle:
          typeof settings?.welcomeSubtitle === "string" ? settings.welcomeSubtitle : "",
        showWelcomeSubtitle: Boolean(settings?.showWelcomeSubtitle),
        showThinkingContext: Boolean(settings?.showThinkingContext),
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    console.error("GET /api/welcome error:", err);
    return NextResponse.json(DEFAULT_WELCOME, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  }
}
