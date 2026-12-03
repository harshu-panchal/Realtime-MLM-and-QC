import React, { useEffect, useState } from "react";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, Search } from "lucide-react";
import { customerApi } from "../services/customerApi";
import { CategoryCard } from "../components/home/QuickHeaderCategorySections";

/**
 * Quick Commerce category drill-down (data from DB):
 *   /quick/browse/:headerId              -> main categories of that header
 *   /quick/browse/:headerId/:categoryId  -> subcategories of that main category
 * After the last level the existing flow continues: /category/:headerId/sellers.
 * If a level has nothing inside, it goes straight to that existing flow.
 */
const QuickCategoryBrowsePage = () => {
  const { headerId, categoryId } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const title = state?.categoryName || "";

  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const goToSellers = (name, replace = false) =>
    navigate(`/category/${headerId}/sellers`, { state: { categoryName: name }, replace });

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    customerApi
      .getCategories({
        type: categoryId ? "subcategory" : "category",
        parentId: categoryId || headerId,
        page: 1,
        limit: 100,
      })
      .then((res) => {
        if (cancelled) return;
        const result = res.data?.result;
        const list = Array.isArray(result?.items)
          ? result.items
          : Array.isArray(res.data?.results)
            ? res.data.results
            : [];
        const active = list
          .filter((c) => c && (c.status === undefined || c.status === "active"))
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name)));
        if (!active.length) {
          goToSellers(title, true);
          return;
        }
        setItems(active);
      })
      .catch(() => {
        if (!cancelled) goToSellers(title, true);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headerId, categoryId]);

  const handleClick = (item) => {
    if (!categoryId) {
      navigate(`/quick/browse/${headerId}/${item._id}`, { state: { categoryName: item.name } });
    } else {
      goToSellers(item.name);
    }
  };

  return (
    <div className="min-h-screen bg-white pb-16 md:pt-[80px] font-sans">
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur px-4 py-3 flex items-center justify-between gap-2 border-b border-slate-100">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => navigate(-1)}
            className="p-1 -ml-1 hover:bg-slate-50 rounded-full transition-all shrink-0"
          >
            <ChevronLeft size={24} className="text-gray-900" />
          </button>
          <h1 className="text-[18px] font-black text-gray-900 tracking-tight truncate">
            {title || "Categories"}
          </h1>
        </div>
        <button
          onClick={() => navigate("/search")}
          className="p-1.5 hover:bg-slate-50 rounded-full transition-all shrink-0"
        >
          <Search size={22} className="text-gray-900" strokeWidth={2.5} />
        </button>
      </div>

      <div className="max-w-5xl mx-auto px-4 pt-4">
        {isLoading ? (
          <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-x-3 gap-y-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex flex-col items-center gap-2">
                <div className="w-full aspect-square rounded-2xl bg-slate-100 animate-pulse" />
                <div className="h-3 w-3/4 rounded bg-slate-100 animate-pulse" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-x-3 gap-y-5">
            {items.map((item) => (
              <CategoryCard key={item._id} name={item.name} image={item.image} onClick={() => handleClick(item)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default QuickCategoryBrowsePage;
