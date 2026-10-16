import { NextResponse } from "next/server";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";
import { DEFAULT_THINKING_EFFORT } from "@/lib/llm-providers";
import { DEFAULT_WELCOME } from "@/lib/welcome";

export const dynamic = "force-dynamic";
export const revalidate = 0;


export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const clientId = searchParams.get("clientId") || "";
  const chatId = searchParams.get("chatId") || "";
  const clientVersion = searchParams.get("version") || "";

  try {
    
    const currentVersion = await readData<string>(STORAGE_KEYS.SETTINGS_VERSION, "");

    
    if (clientVersion && clientVersion === currentVersion) {
      return new NextResponse(null, { status: 304 });
    }

    const settings = await readData<{
      welcomeSubtitle?: string;
      showWelcomeSubtitle?: boolean;
      showThinkingContext?: boolean;
      requireThinkingExpert?: boolean;
      thinkEffortDefaults?: Record<string, string>;
      freeTierMessageLimit?: number;
      maintenanceMode?: boolean;
      maintenanceMessage?: string;
    }>(STORAGE_KEYS.GLOBAL_SETTINGS, {});

    
    const welcome = {
      welcomeSubtitle:
        typeof settings?.welcomeSubtitle === "string" ? settings.welcomeSubtitle : "",
      showWelcomeSubtitle: Boolean(settings?.showWelcomeSubtitle),
      showThinkingContext: Boolean(settings?.showThinkingContext),
    };

    
    const VALID = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
    type Effort = (typeof VALID)[number];
    const effortOut: Record<string, Effort> = {};
    if (settings?.thinkEffortDefaults && typeof settings.thinkEffortDefaults === "object") {
      for (const [key, value] of Object.entries(settings.thinkEffortDefaults)) {
        const v = String(value).trim().toLowerCase();
        if ((VALID as readonly string[]).includes(v)) effortOut[key] = v as Effort;
      }
    }
    const thinkEffortDefaults = Object.keys(effortOut).length > 0 ? effortOut : DEFAULT_THINKING_EFFORT;

    
    const rawLimit = settings?.freeTierMessageLimit;
    const freeTierLimit = typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit >= 0
      ? Math.floor(rawLimit)
      : 20;

    
    const maintenance = {
      mode: Boolean(settings?.maintenanceMode),
      message: typeof settings?.maintenanceMessage === "string" ? settings.maintenanceMessage : "",
    };

    return NextResponse.json(
      {
        version: currentVersion,
        welcome,
        thinkEffortDefaults,
        freeTierLimit,
        maintenance,
        requireThinkingExpert: settings?.requireThinkingExpert ?? true,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    console.error("GET /api/status error:", err);
    return NextResponse.json(
      {
        version: "",
        welcome: DEFAULT_WELCOME,
        thinkEffortDefaults: DEFAULT_THINKING_EFFORT,
        freeTierLimit: 20,
        maintenance: { mode: false, message: "" },
        requireThinkingExpert: true,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
