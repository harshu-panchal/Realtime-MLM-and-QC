import React, { useMemo } from "react";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";

/**
 * Quick Commerce home: one section per header category (from DB) —
 * heading = header name, then a grid of its categories (peach rounded card,
 * image, name below in up to 2 lines). Responsive: 4 per row on phones,
 * more on bigger screens. A header with no categories is shown as one card.
 *
 * Props:
 *   headers       – header categories (displayCategories); "All" is skipped
 *   categoryMap   – { id: category } (type "category", parentId = header id)
 *   onSelect(header, category?) – tap handler
 *   extraCards    – other services shown as tiles after the categories:
 *                   [{ key, name, icon, onClick }]
 */
const FALLBACK_IMG = "https://cdn-icons-png.flaticon.com/128/2321/2321831.png";

const Card = ({ name, image, icon, onClick }) => (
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

const QuickHeaderCategorySections = ({ headers = [], categoryMap = {}, onSelect, extraCards = [] }) => {
  const sections = useMemo(() => {
    const cats = Object.values(categoryMap || {}).filter((c) => c && c.type === "category");
    return headers
      .filter((h) => {
        const id = String(h?._id || h?.id || "");
        return id && id !== "all" && String(h.name || "").toLowerCase() !== "all";
      })
      .map((h) => {
        const hid = String(h._id || h.id);
        const children = cats
          .filter((c) => String(c.parentId?._id || c.parentId || "") === hid)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name)));
        return { header: h, children };
      });
  }, [headers, categoryMap]);

  // Headers with 2+ categories get their own heading + grid. Headers with 0 or 1
  // category are put side by side in ONE grid (horizontal), so single cards are
  // not stacked one below the other.
  const { bigSections, smallCards } = useMemo(() => {
    const big = [];
    const small = [];
    for (const s of sections) {
      if (s.children.length >= 2) {
        big.push(s);
      } else if (s.children.length === 1) {
        small.push({ key: s.children[0]._id, name: s.children[0].name, image: s.children[0].image, header: s.header, cat: s.children[0] });
      } else {
        small.push({ key: s.header._id || s.header.id, name: s.header.name, image: typeof s.header.image === "string" ? s.header.image : null, header: s.header, cat: null });
      }
    }
    return { bigSections: big, smallCards: small };
  }, [sections]);

  if (!sections.length && !extraCards.length) return null;

  const gridCls = "grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-x-3 gap-y-5";

  return (
    <div className="px-4 pt-3 space-y-7">
      {(smallCards.length > 0 || extraCards.length > 0) && (
        <section>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight mb-3">Shop by Category</h2>
          <div className={gridCls}>
            {smallCards.map((c) => (
              <Card key={c.key} name={c.name} image={c.image} onClick={() => onSelect && onSelect(c.header, c.cat || undefined)} />
            ))}
            {extraCards.map(({ key, ...card }) => (
              <Card key={key} {...card} />
            ))}
          </div>
        </section>
      )}

      {bigSections.map(({ header, children }) => (
        <section key={header._id || header.id}>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight mb-3">{header.name}</h2>
          <div className={gridCls}>
            {children.map((cat) => (
              <Card key={cat._id} name={cat.name} image={cat.image} onClick={() => onSelect && onSelect(header, cat)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};

export default QuickHeaderCategorySections;
