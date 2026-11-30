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
 */
const FALLBACK_IMG = "https://cdn-icons-png.flaticon.com/128/2321/2321831.png";

const Card = ({ name, image, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex flex-col items-center gap-2 cursor-pointer group active:scale-95 transition-transform min-w-0"
  >
    <div className="w-full aspect-square rounded-2xl bg-[#FDF3E7] flex items-center justify-center overflow-hidden p-2 transition-shadow group-hover:shadow-md">
      <img
        src={applyCloudinaryTransform(image || FALLBACK_IMG, "f_auto,q_auto,w_300")}
        alt={name}
        loading="lazy"
        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
      />
    </div>
    <span className="w-full text-center text-[13px] sm:text-sm font-medium text-slate-800 leading-snug line-clamp-2 break-words px-0.5">
      {name}
    </span>
  </button>
);

const QuickHeaderCategorySections = ({ headers = [], categoryMap = {}, onSelect }) => {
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

  if (!sections.length) return null;

  return (
    <div className="px-4 pt-3 space-y-7">
      {sections.map(({ header, children }) => (
        <section key={header._id || header.id}>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight mb-3">{header.name}</h2>
          <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-x-3 gap-y-5">
            {children.length > 0 ? (
              children.map((cat) => (
                <Card key={cat._id} name={cat.name} image={cat.image} onClick={() => onSelect && onSelect(header, cat)} />
              ))
            ) : (
              <Card
                name={header.name}
                image={typeof header.image === "string" ? header.image : null}
                onClick={() => onSelect && onSelect(header)}
              />
            )}
          </div>
        </section>
      ))}
    </div>
  );
};

export default QuickHeaderCategorySections;
