import React, { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";

/**
 * E-commerce home (below the header categories), data from DB:
 *   - selected header -> its main categories ("ALL" selected -> all main categories)
 *   - under every main category NAME its subcategories (image + name) are shown
 *     right away, 4 per row on phones (more per row on bigger screens); no tap
 *     on the main category is needed
 * Clicks follow the existing flow:
 *   subcategory                         -> /category/:categoryId with state.activeSubcategoryId
 *   main category with no subcategories -> /category/:categoryId
 */
const FALLBACK_IMG = "https://cdn-icons-png.flaticon.com/128/2321/2321801.png";
const idOf = (v) => String(v?._id || v?.id || v || "");

const EcomHeaderCategorySections = ({ header, categoryMap = {}, subcategoryMap = {}, onCategoryClick, onSubcategoryClick }) => {
  const hid = idOf(header);
  const isAll = !hid || hid === "all";

  const sections = useMemo(() => {
    const sortFn = (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name));
    const subs = Object.values(subcategoryMap || {}).filter(Boolean);
    return Object.values(categoryMap || {})
      .filter(
        (c) =>
          c &&
          c.type === "category" &&
          idOf(c) !== "all" &&
          String(c.name || "").toLowerCase() !== "all" &&
          (isAll || idOf(c.parentId) === hid),
      )
      .sort(sortFn)
      .map((cat) => ({
        cat,
        subs: subs.filter((s) => idOf(s.parentId) === idOf(cat)).sort(sortFn),
      }));
  }, [hid, isAll, categoryMap, subcategoryMap]);

  if (!sections.length) return null;

  return (
    <div className="px-3 sm:px-4 md:px-8 lg:px-[50px] pt-3 pb-4 space-y-4 sm:space-y-6">
      {sections.map(({ cat, subs }) => {
        const cid = idOf(cat);

        // Main category without subcategories: the name itself opens its products.
        if (!subs.length) {
          return (
            <section key={cid}>
              <button
                type="button"
                onClick={() => onCategoryClick && onCategoryClick(cat)}
                className="w-full flex items-center justify-between gap-2 text-left"
              >
                <span className="text-[17px] sm:text-[19px] font-bold text-slate-900 truncate">{cat.name}</span>
                <ChevronRight size={18} className="shrink-0 text-slate-500" />
              </button>
            </section>
          );
        }

        return (
          <section key={cid}>
            <h3 className="text-[17px] sm:text-[19px] font-bold text-slate-900 truncate mb-2.5 sm:mb-3">{cat.name}</h3>
            <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-2 sm:gap-3">
              {subs.map((sub) => (
                <button
                  key={idOf(sub)}
                  type="button"
                  onClick={() => onSubcategoryClick && onSubcategoryClick(cat, sub)}
                  className="min-w-0 flex flex-col items-center rounded-xl sm:rounded-2xl bg-gradient-to-b from-[#FFFBF5] to-[#FDF1E2] border border-[#F3E6D3] shadow-[0_2px_6px_rgba(120,90,40,0.10)] px-1.5 pt-2 pb-1.5 sm:px-2 sm:pt-3 sm:pb-2 group active:scale-95 transition-all hover:shadow-md"
                >
                  <div className="w-full aspect-[4/3] flex items-center justify-center overflow-hidden">
                    <img
                      src={applyCloudinaryTransform(sub.image || FALLBACK_IMG, "f_auto,q_auto,w_300")}
                      alt={sub.name}
                      loading="lazy"
                      className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <span className="w-full mt-1 sm:mt-1.5 min-h-[2.5em] text-center text-[11px] sm:text-[13px] font-medium text-slate-800 leading-tight line-clamp-2 break-words">
                    {sub.name}
                  </span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
};

export default EcomHeaderCategorySections;
