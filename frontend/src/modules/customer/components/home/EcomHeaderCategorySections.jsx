import React, { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";

/**
 * E-commerce home (when a header category is selected), data from DB:
 * every main category of that header is shown as a heading, and below it
 * its subcategories (image + name) in a horizontal scroll row.
 * Clicks follow the existing flow:
 *   main category name  -> /category/:categoryId
 *   subcategory         -> /category/:categoryId with state.activeSubcategoryId
 */
const FALLBACK_IMG = "https://cdn-icons-png.flaticon.com/128/2321/2321801.png";
const idOf = (v) => String(v?._id || v?.id || v || "");

const EcomHeaderCategorySections = ({ header, categoryMap = {}, subcategoryMap = {}, onCategoryClick, onSubcategoryClick }) => {
  const sections = useMemo(() => {
    const hid = idOf(header);
    if (!hid || hid === "all") return [];
    const sortFn = (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name));
    const subs = Object.values(subcategoryMap || {}).filter(Boolean);
    return Object.values(categoryMap || {})
      .filter((c) => c && c.type === "category" && idOf(c.parentId) === hid)
      .sort(sortFn)
      .map((cat) => ({
        cat,
        subs: subs.filter((s) => idOf(s.parentId) === idOf(cat)).sort(sortFn),
      }));
  }, [header, categoryMap, subcategoryMap]);

  if (!sections.length) return null;

  return (
    <div className="px-4 pt-3 pb-2 space-y-6">
      {sections.map(({ cat, subs }) => (
        <section key={idOf(cat)}>
          <button
            type="button"
            onClick={() => onCategoryClick && onCategoryClick(cat)}
            className="w-full flex items-center justify-between mb-3 text-left"
          >
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight truncate">{cat.name}</h2>
            <ChevronRight size={20} className="text-slate-500 shrink-0" />
          </button>
          {subs.length > 0 ? (
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 snap-x">
              {subs.map((sub) => (
                <button
                  key={idOf(sub)}
                  type="button"
                  onClick={() => onSubcategoryClick && onSubcategoryClick(cat, sub)}
                  className="snap-start shrink-0 w-[76px] sm:w-[92px] md:w-[104px] flex flex-col items-center gap-2 group active:scale-95 transition-transform"
                >
                  <div className="w-full aspect-square rounded-2xl bg-[#FDF3E7] flex items-center justify-center overflow-hidden p-2 transition-shadow group-hover:shadow-md">
                    <img
                      src={applyCloudinaryTransform(sub.image || FALLBACK_IMG, "f_auto,q_auto,w_300")}
                      alt={sub.name}
                      loading="lazy"
                      className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <span className="w-full text-center text-[12px] sm:text-[13px] font-medium text-slate-800 leading-snug line-clamp-2 break-words">
                    {sub.name}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
};

export default EcomHeaderCategorySections;
