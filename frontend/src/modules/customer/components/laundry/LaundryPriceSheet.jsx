import React from "react";
import { X, Clock } from "lucide-react";
import LocalLaundryServiceOutlinedIcon from "@mui/icons-material/LocalLaundryServiceOutlined";
import DryCleaningOutlinedIcon from "@mui/icons-material/DryCleaningOutlined";
import IronOutlinedIcon from "@mui/icons-material/IronOutlined";
import StarBorderRoundedIcon from "@mui/icons-material/StarBorderRounded";
import { CATEGORY_ICON_EMOJIS, getIconSvg } from "@shared/constants/categoryIcons";
import { formatLaundryPrice } from "@shared/constants/laundryPricing";
import { cn } from "@/lib/utils";

const MUI_ICON_MAP = {
  laundry: LocalLaundryServiceOutlinedIcon,
  wash: LocalLaundryServiceOutlinedIcon,
  "dry-clean": DryCleaningOutlinedIcon,
  ironing: IronOutlinedIcon,
  "laundry-premium": StarBorderRoundedIcon,
  premium: StarBorderRoundedIcon,
};

export const LaundryCategoryIcon = ({ category, size = "md" }) => {
  const imgClass = size === "sm" ? "h-8 w-8 rounded-lg object-cover" : "h-10 w-10 rounded-xl object-cover";
  const muiSize = size === "sm" ? 22 : 28;

  if (category?.image) {
    return (
      <img
        src={category.image}
        alt={category.name || "Laundry service"}
        className={imgClass}
      />
    );
  }

  const MuiIcon = category?.Icon || MUI_ICON_MAP[category?.iconId];
  if (MuiIcon) {
    return <MuiIcon sx={{ fontSize: muiSize, color: "#0b4fe8" }} />;
  }

  if (category?.iconId && CATEGORY_ICON_EMOJIS[category.iconId]) {
    return (
      <span className={size === "sm" ? "text-xl leading-none" : "text-2xl leading-none"}>
        {CATEGORY_ICON_EMOJIS[category.iconId]}
      </span>
    );
  }

  const svg = category?.iconId ? getIconSvg(category.iconId) : null;
  if (svg) {
    return (
      <span
        className={cn("inline-block text-[#0b4fe8]", size === "sm" ? "w-5 h-5" : "w-7 h-7")}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    );
  }

  return <LocalLaundryServiceOutlinedIcon sx={{ fontSize: muiSize, color: "#0b4fe8" }} />;
};

const LaundryPriceSheet = ({
  isOpen,
  onClose,
  categories = [],
  selectedCategoryId = "all",
  onSelectCategoryId,
}) => {
  if (!isOpen) return null;

  const visibleHeaders =
    selectedCategoryId && selectedCategoryId !== "all"
      ? categories.filter((c) => String(c._id || c.id) === String(selectedCategoryId))
      : categories;

  return (
    <div
      className="fixed inset-0 z-[600] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white max-h-[85dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Laundry Services &amp; Price List
            </h3>
            <p className="text-xs font-medium text-slate-500 mt-0.5">
              Browse categories and rates configured by admin
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close price list"
            className="p-2 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Category Filter Pills */}
        {categories.length > 1 && (
          <div className="flex items-center gap-2 px-5 py-3 border-b border-slate-100 overflow-x-auto no-scrollbar shrink-0">
            <button
              type="button"
              onClick={() => onSelectCategoryId?.("all")}
              className={cn(
                "px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors",
                selectedCategoryId === "all"
                  ? "bg-[#0b4fe8] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200",
              )}
            >
              All
            </button>
            {categories.map((cat) => {
              const cid = String(cat._id || cat.id);
              const active = String(selectedCategoryId) === cid;
              return (
                <button
                  key={cid}
                  type="button"
                  onClick={() => onSelectCategoryId?.(cid)}
                  className={cn(
                    "px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors",
                    active
                      ? "bg-[#0b4fe8] text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                  )}
                >
                  {cat.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto flex-1 min-h-0">
          {visibleHeaders.map((header) => {
            const headerPrice = formatLaundryPrice(header.price, header.pricingUnit);
            const subItems = Array.isArray(header.children) ? header.children : [];

            return (
              <div
                key={header._id || header.id}
                className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 border border-blue-100">
                      <LaundryCategoryIcon category={header} size="sm" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-extrabold text-slate-900 truncate">
                        {header.name}
                      </h4>
                      {header.description && (
                        <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                          {header.description}
                        </p>
                      )}
                      {header.turnaroundTime && (
                        <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0b4fe8]">
                          <Clock size={11} />
                          {header.turnaroundTime}
                        </span>
                      )}
                    </div>
                  </div>
                  {headerPrice && (
                    <span className="shrink-0 rounded-lg bg-[#0b4fe8]/10 px-2.5 py-1 text-xs font-extrabold text-[#0b4fe8]">
                      {headerPrice}
                    </span>
                  )}
                </div>

                {subItems.length > 0 && (
                  <div className="divide-y divide-slate-200/60 rounded-xl bg-white border border-slate-100 px-3">
                    {subItems.map((cat) => {
                      const catPrice = formatLaundryPrice(cat.price, cat.pricingUnit);
                      const level3 = Array.isArray(cat.children) ? cat.children : [];

                      return (
                        <div key={cat._id || cat.id} className="py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {cat.image && (
                                <img
                                  src={cat.image}
                                  alt={cat.name}
                                  className="h-8 w-8 rounded-lg object-cover shrink-0 border border-slate-100"
                                />
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-800 truncate">
                                  {cat.name}
                                </p>
                                {cat.description && (
                                  <p className="text-[11px] text-slate-500 truncate">
                                    {cat.description}
                                  </p>
                                )}
                              </div>
                            </div>
                            <span className="text-xs font-extrabold text-slate-900 shrink-0">
                              {catPrice || "Rate on request"}
                            </span>
                          </div>

                          {level3.length > 0 && (
                            <div className="mt-2 ml-3 pl-3 border-l-2 border-blue-100 space-y-1.5">
                              {level3.map((sub) => {
                                const subPrice = formatLaundryPrice(sub.price, sub.pricingUnit);
                                return (
                                  <div
                                    key={sub._id || sub.id}
                                    className="flex items-center justify-between gap-2 text-[11px]"
                                  >
                                    <span className="font-medium text-slate-600 truncate">
                                      {sub.name}
                                    </span>
                                    <span className="font-bold text-slate-800 shrink-0">
                                      {subPrice || "—"}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default LaundryPriceSheet;
