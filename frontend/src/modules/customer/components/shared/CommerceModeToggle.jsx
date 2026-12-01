import React from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { COMMERCE_MODES } from "../../context/CommerceModeContext";

const COMMERCE_MODE_OPTIONS = [
  {
    value: COMMERCE_MODES.QUICK,
    label: "Q-Ecom",
    pillClass: "border-emerald-500/30",
    textClass: "text-emerald-700",
  },
  {
    value: COMMERCE_MODES.SHOP_ALL,
    label: "Ecom",
    pillClass: "border-orange-500/30",
    textClass: "text-orange-700",
  },
  {
    value: COMMERCE_MODES.LAUNDRY,
    label: "Laundry",
    pillClass: "border-blue-500/30",
    textClass: "text-blue-700",
  },
];

function CommerceModeToggle({ mode, setMode, size = "sm", fullWidth = false, layoutId = "commerce-mode-pill" }) {
  const slideTransition = { stiffness: 500, damping: 38, mass: 0.75 };
  const isSmall = size === "sm";

  return (
    <div
      className={cn(
        "relative inline-flex items-center bg-slate-100/90 border border-slate-200/90 rounded-full p-[1.5px] shadow-3xs select-none",
        isSmall ? "gap-0.5" : "gap-0.5 p-1",
        fullWidth ? "w-full" : "shrink-0",
      )}
      role="tablist"
      aria-label="Commerce Mode Toggle"
    >
      {COMMERCE_MODE_OPTIONS.map((option) => {
        const isSelected = mode === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => setMode(option.value)}
            className={cn(
              "relative flex items-center justify-center rounded-full cursor-pointer transition-colors z-10",
              isSmall ? "px-1.5 py-0.5" : "px-3 py-1.5",
              fullWidth ? "flex-1" : "",
            )}
          >
            {isSelected && (
              <motion.div
                layoutId={layoutId}
                transition={slideTransition}
                className={cn(
                  "absolute inset-0 rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.15)] border",
                  option.pillClass,
                )}
              />
            )}
            <span
              className={cn(
                "relative z-10 font-black uppercase tracking-tight leading-none transition-colors",
                isSmall ? "text-[8.5px]" : "text-[10px]",
                isSelected ? option.textClass : "text-slate-500",
              )}
            >
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default CommerceModeToggle;
