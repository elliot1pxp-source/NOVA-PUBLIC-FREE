import { DEFAULT_PAID_TIER_PRICES } from "@/lib/paid-tier-pricing";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const settings = await readData<{
    paidTierSevenDayPrice?: number;
    paidTierThirtyDayPrice?: number;
  }>(STORAGE_KEYS.GLOBAL_SETTINGS, {}, { bypassCache: true });

  return NextResponse.json(
    {
      sevenDay: validPrice(settings.paidTierSevenDayPrice, DEFAULT_PAID_TIER_PRICES.sevenDay),
      thirtyDay: validPrice(settings.paidTierThirtyDayPrice, DEFAULT_PAID_TIER_PRICES.thirtyDay),
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

function validPrice(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}
