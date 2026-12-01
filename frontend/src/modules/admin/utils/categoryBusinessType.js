export {
  LAUNDRY_PRICING_UNIT_OPTIONS,
  getPricingUnitSuffix,
  formatLaundryPrice,
} from "@shared/constants/laundryPricing";

export const STOREFRONT_TYPE_OPTIONS = [
  {
    value: "quick_commerce",
    label: "Quick Commerce",
    shortLabel: "Quick",
    badgeClass: "bg-amber-50 text-amber-700 border border-amber-200",
    pillClass: "bg-amber-100 text-amber-700",
  },
  {
    value: "ecommerce",
    label: "E-commerce",
    shortLabel: "E-Com",
    badgeClass: "bg-purple-50 text-purple-700 border border-purple-200",
    pillClass: "bg-purple-100 text-purple-700",
  },
];

const LEGACY_LAUNDRY_META = {
  value: "laundry",
  label: "Laundry",
  shortLabel: "Laundry",
  badgeClass: "bg-blue-50 text-blue-700 border border-blue-200",
  pillClass: "bg-blue-100 text-blue-700",
};

const BOTH_META = {
  value: "both",
  label: "Both",
  shortLabel: "Both",
  badgeClass: "bg-slate-100 text-slate-700 border border-slate-200",
  pillClass: "bg-slate-200 text-slate-700",
};

export function getStorefrontMeta(businessType) {
  const match = STOREFRONT_TYPE_OPTIONS.find((opt) => opt.value === businessType);
  if (match) return match;
  if (businessType === "laundry") return LEGACY_LAUNDRY_META;
  if (businessType === "both") return BOTH_META;
  return BOTH_META;
}
