import React, { useMemo } from "react";
import { CategoryNavColumn } from "../shared/MainLocationHeader";

/**
 * E-commerce home (below the header categories), data from DB:
 *   - selected header -> its main categories ("ALL" selected -> all main categories)
 *   - main categories as cards (icon + name inside), 4 per row (like Quick)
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
    <div className="px-3 sm:px-4 md:px-8 lg:px-[50px] pt-3 pb-4">
      {/* Main categories as cards (image + name inside), 4 per row. The card opens its products page,
          where the subcategories show in a row at the top. */}
      <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 items-start gap-2 sm:gap-3">
        {sections.map(({ cat }) => (
          <CategoryNavColumn
            key={idOf(cat)}
            cat={{ ...cat, image: cat.image || FALLBACK_IMG }}
            isActive={false}
            onCategorySelect={() => onCategoryClick && onCategoryClick(cat)}
            card
            cardWide
          />
        ))}
      </div>
    </div>
  );
};

export default EcomHeaderCategorySections;
