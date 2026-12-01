export const LAUNDRY_PRICING_UNIT_OPTIONS = [
  { value: "per_piece", label: "Per Piece", suffix: "/ pc" },
  { value: "per_kg", label: "Per Kg", suffix: "/ kg" },
  { value: "per_pair", label: "Per Pair", suffix: "/ pair" },
  { value: "flat", label: "Flat Rate", suffix: "flat" },
];

export function getPricingUnitSuffix(pricingUnit) {
  return (
    LAUNDRY_PRICING_UNIT_OPTIONS.find((opt) => opt.value === pricingUnit)?.suffix ||
    "/ pc"
  );
}

export function formatLaundryPrice(price, pricingUnit) {
  const num = Number(price);
  if (!Number.isFinite(num) || num <= 0) return "";
  const formatted = num.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return `₹${formatted} ${getPricingUnitSuffix(pricingUnit)}`;
}
