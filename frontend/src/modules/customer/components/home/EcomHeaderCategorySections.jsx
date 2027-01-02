import React, { useMemo } from "react";
import { CategoryNavColumn } from "../shared/MainLocationHeader";

/**
 * E-commerce home (below the header categories), data from DB:
 *   - selected header -> its main categories ("ALL" selected -> all main categories)
 *   - under every main category NAME its own icon + name tile (like Quick)
 * Tapping the tile opens /category/:categoryId, where its subcategories show in a row at the top.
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
      {sections.map(({ cat }) => {
        const cid = idOf(cat);

        // Like Quick: every main category shows its name, and below it the category's icon + name
        // (same tile as the Quick home grid). The tile opens its products page, where the
        // subcategories show in a row at the top.
        return (
          <section key={cid}>
            <h3 className="text-[17px] sm:text-[19px] font-bold text-slate-900 truncate mb-2.5 sm:mb-3">{cat.name}</h3>
            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 items-end justify-items-center gap-x-1 gap-y-3">
              <CategoryNavColumn
                cat={{ ...cat, image: cat.image || FALLBACK_IMG }}
                isActive={false}
                onCategorySelect={() => onCategoryClick && onCategoryClick(cat)}
              />
            </div>
          </section>
        );
      })}
    </div>
  );
};

export default EcomHeaderCategorySections;
