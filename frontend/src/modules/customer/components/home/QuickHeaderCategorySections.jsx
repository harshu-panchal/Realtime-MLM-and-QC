import React, { useMemo } from "react";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";

/**
 * Quick Commerce home: "Shop by Category" grid of HEADER categories (from DB).
 * Peach rounded card, image, name below in up to 2 lines. Responsive: 4 per
 * row on phones, more on bigger screens. Tapping a header opens its main
 * categories (QuickCategoryBrowsePage).
 *
 * Props:
 *   headers       – header categories (displayCategories); "All" is skipped
 *   onSelect(header) – tap handler
 *   extraCards    – other services shown as tiles after the categories:
 *                   [{ key, name, icon, onClick }]
 */
const FALLBACK_IMG = "https://cdn-icons-png.flaticon.com/128/2321/2321831.png";

export const CategoryCard = ({ name, image, icon, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex flex-col items-center gap-2 cursor-pointer group active:scale-95 transition-transform min-w-0"
  >
    <div className="w-full aspect-square rounded-2xl bg-[#FDF3E7] flex items-center justify-center overflow-hidden p-2 transition-shadow group-hover:shadow-md">
      {icon || (
        <img
          src={applyCloudinaryTransform(image || FALLBACK_IMG, "f_auto,q_auto,w_300")}
          alt={name}
          loading="lazy"
          className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
        />
      )}
    </div>
    <span className="w-full text-center text-[13px] sm:text-sm font-medium text-slate-800 leading-snug line-clamp-2 break-words px-0.5">
      {name}
    </span>
  </button>
);

const QuickHeaderCategorySections = ({ headers = [], onSelect, extraCards = [], title = "Shop by Header Category" }) => {
  const list = useMemo(
    () =>
      headers.filter((h) => {
        const id = String(h?._id || h?.id || "");
        return id && id !== "all" && String(h.name || "").toLowerCase() !== "all";
      }),
    [headers],
  );

  if (!list.length && !extraCards.length) return null;

  return (
    <div className="px-4 pt-3">
      <section>
        <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight mb-3">{title}</h2>
        <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-x-3 gap-y-5">
          {list.map((h) => (
            <CategoryCard
              key={h._id || h.id}
              name={h.name}
              image={typeof h.image === "string" ? h.image : null}
              onClick={() => onSelect && onSelect(h)}
            />
          ))}
          {extraCards.map(({ key, ...card }) => (
            <CategoryCard key={key} {...card} />
          ))}
        </div>
      </section>
    </div>
  );
};

export default QuickHeaderCategorySections;
