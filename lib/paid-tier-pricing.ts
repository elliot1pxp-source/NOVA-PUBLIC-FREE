export type PaidTierPrices = {
  sevenDay: number;
  thirtyDay: number;
};

export const DEFAULT_PAID_TIER_PRICES: Readonly<PaidTierPrices> = {
  sevenDay: 10,
  thirtyDay: 25,
} as const;

export function formatPaidTierPrice(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(amount);
}
