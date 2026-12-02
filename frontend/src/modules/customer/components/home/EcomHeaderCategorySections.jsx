import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";

/**
 * E-commerce home (below the header categories), data from DB:
 *   - selected header -> only the NAMES of its main categories
 *     ("ALL" selected -> names of all main categories)
 *   - tap a main category name -> below it, its subcategories (image + name)
 *     in a horizontal scroll row
 * Clicks follow the existing flow:
 *   subcategory                         -> /category/:categoryId with state.activeSubcategoryId
 *   main category with no subcategories -> /category/:categoryId
 */
const FALLBACK_IMG = "https://cdn-icons-png.flaticon.com/128/2321/2321801.png";
const idOf = (v) => String(v?._id || v?.id || v || "");

const EcomHeaderCategorySections = ({ header, categoryMap = {}, subcategoryMap = {}, onCategoryClick, onSubcategoryClick }) => {
  const hid = idOf(header);
  const isAll = !hid || hid === "all";
  const [openId, setOpenId] = useState(null);

  // New header selected -> close any opened main category
  useEffect(() => {
    setOpenId(null);
  }, [hid]);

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
    <div className="px-4 pt-3 pb-4">
      <div className="divide-y divide-slate-100 rounded-2xl border border-slate-100 bg-white">
        {sections.map(({ cat, subs }) => {
          const cid = idOf(cat);
          const isOpen = openId === cid;
          return (
            <section key={cid}>
              <button
                type="button"
                onClick={() => {
                  if (!subs.length) {
                    onCategoryClick && onCategoryClick(cat);
                    return;
                  }
                  setOpenId(isOpen ? null : cid);
                }}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-3 text-left"
              >
                <span className={`text-[15px] sm:text-base font-bold truncate ${isOpen ? "text-primary" : "text-slate-900"}`}>
                  {cat.name}
                </span>
                <ChevronDown
                  size={18}
                  className={`shrink-0 text-slate-500 transition-transform duration-200 ${isOpen ? "rotate-180" : subs.length ? "" : "-rotate-90"}`}
                />
              </button>

              {isOpen && (
                <div className="flex gap-3 overflow-x-auto no-scrollbar px-3.5 pb-3.5 snap-x animate-in fade-in slide-in-from-top-1 duration-200">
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
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};

export default EcomHeaderCategorySections;
