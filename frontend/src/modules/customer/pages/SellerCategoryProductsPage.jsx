import React, { useEffect, useState, useMemo, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { ChevronLeft, Search, X, Flame, Store, ArrowLeft, LayoutGrid } from "lucide-react";
import { cn } from "@/lib/utils";
import { customerApi } from "../services/customerApi";
import { useLocation as useAppLocation } from "../context/LocationContext";
import ProductCard from "../components/shared/ProductCard";
import ProductDetailSheet from "../components/shared/ProductDetailSheet";
import MiniCart from "../components/shared/MiniCart";
import Lottie from "lottie-react";

const formatProduct = (p) => ({
  ...p,
  id: p._id,
  image:
    p.mainImage ||
    p.image ||
    "https://images.unsplash.com/photo-1550989460-0adf9ea622e2?auto=format&fit=crop&q=80&w=400&h=400",
  price: p.salePrice || p.price,
  originalPrice: p.price,
  weight: p.weight || "1 unit",
  deliveryTime: "8-15 mins",
});

// Products for a single category of a seller's storefront — subcategory
// sidebar on the left, product grid on the right. Reached by tapping a
// category card on SellerStorefrontPage.
const SellerCategoryProductsPage = () => {
  const { sellerId, categoryId } = useParams();
  const navigate = useNavigate();
  const routerLocation = useLocation();
  const { currentLocation } = useAppLocation();

  const [categoryName, setCategoryName] = useState(routerLocation.state?.categoryName || "");
  const [shopName, setShopName] = useState(routerLocation.state?.shopName || "");
  const [subcategories, setSubcategories] = useState([]);
  const [activeSubcategoryId, setActiveSubcategoryId] = useState(routerLocation.state?.activeSubcategoryId || null);
  // Products pane scrolls on its own; show the top when another subcategory is picked.
  const productsPaneRef = useRef(null);
  useEffect(() => {
    if (productsPaneRef.current) productsPaneRef.current.scrollTop = 0;
  }, [activeSubcategoryId]);
  const [productsByKey, setProductsByKey] = useState({});
  const [isLoadingMeta, setIsLoadingMeta] = useState(!routerLocation.state?.categoryName);
  const [isLoadingSubcategories, setIsLoadingSubcategories] = useState(true);
  const [isLoadingProducts, setIsLoadingProducts] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [noServiceData, setNoServiceData] = useState(null);

  useEffect(() => {
    import("@/assets/lottie/animation.json")
      .then((m) => setNoServiceData(m.default))
      .catch(() => {});
  }, []);

  // Only needed as a fallback when the category name wasn't passed via
  // router state (e.g. direct link / page refresh).
  useEffect(() => {
    if (categoryName && shopName) return;
    let cancelled = false;
    setIsLoadingMeta(true);
    customerApi
      .getSellerStorefrontMeta(sellerId)
      .then((res) => {
        if (cancelled) return;
        const result = res.data?.result || {};
        setShopName((prev) => prev || result.seller?.shopName || "Store");
        const cats = Array.isArray(result.categories) ? result.categories : [];
        const match = cats.find((c) => c._id === categoryId);
        if (match) setCategoryName((prev) => prev || match.name);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sellerId, categoryId, categoryName, shopName]);

  // Subcategories of this category — shown in the left sidebar.
  useEffect(() => {
    if (!categoryId) return;
    let cancelled = false;
    setIsLoadingSubcategories(true);
    setActiveSubcategoryId(routerLocation.state?.activeSubcategoryId || null);
    customerApi
      .getCategories({
        type: "subcategory",
        parentId: categoryId,
        page: 1,
        limit: 100,
      })
      .then((res) => {
        if (cancelled) return;
        const result = res.data?.result;
        const items = Array.isArray(result?.items) ? result.items : [];
        setSubcategories(items);
      })
      .catch(() => {
        if (!cancelled) setSubcategories([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSubcategories(false);
      });
    return () => {
      cancelled = true;
    };
  }, [categoryId]);

  const productsKey = `${categoryId || ""}::${activeSubcategoryId || "all"}`;

  useEffect(() => {
    if (!categoryId) return;
    if (productsByKey[productsKey]) return;

    const hasValidLocation =
      Number.isFinite(currentLocation?.latitude) &&
      Number.isFinite(currentLocation?.longitude);
    if (!hasValidLocation) return;

    let cancelled = false;
    setIsLoadingProducts(true);
    const params = {
      sellerId,
      categoryId,
      mode: "quick",
      lat: currentLocation.latitude,
      lng: currentLocation.longitude,
    };
    if (activeSubcategoryId) params.subcategoryId = activeSubcategoryId;

    customerApi
      .getProducts(params)
      .then((res) => {
        if (cancelled) return;
        const result = res.data?.result;
        const items = Array.isArray(result?.items) ? result.items : [];
        setProductsByKey((prev) => ({
          ...prev,
          [productsKey]: items.map(formatProduct),
        }));
      })
      .catch(() => {
        if (!cancelled) {
          setProductsByKey((prev) => ({ ...prev, [productsKey]: [] }));
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingProducts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [categoryId, activeSubcategoryId, productsKey, sellerId, currentLocation?.latitude, currentLocation?.longitude]);

  const rawActiveProducts = productsByKey[productsKey] || [];

  const filteredProducts = useMemo(() => {
    if (!searchQuery.trim()) return rawActiveProducts;
    const query = searchQuery.toLowerCase();
    return rawActiveProducts.filter(
      (p) =>
        p.name?.toLowerCase().includes(query) ||
        p.description?.toLowerCase().includes(query),
    );
  }, [rawActiveProducts, searchQuery]);

  const isLoading = isLoadingMeta || (isLoadingProducts && rawActiveProducts.length === 0);

  return (
    <div className="bg-gradient-to-b from-sky-50 to-blue-50/60 w-full max-w-lg md:max-w-5xl lg:max-w-6xl mx-auto relative font-sans flex flex-col overflow-hidden h-[calc(100dvh-4.5rem-var(--app-safe-bottom,0px))] md:h-[100dvh]">
      {/* Sticky Top Header Bar */}
      <header className="shrink-0 z-50 mx-2 sm:mx-3 mt-2 rounded-2xl bg-white/80 backdrop-blur-md border border-white shadow-sm h-16 flex items-center justify-between gap-2 px-2.5 sm:px-4 transition-all">
        <button
          onClick={() => navigate(-1)}
          className="h-10 w-10 shrink-0 bg-white shadow-sm border border-slate-100 hover:bg-slate-50 rounded-full transition-colors flex items-center justify-center text-slate-800"
        >
          <ArrowLeft size={20} className="stroke-[2.5]" />
        </button>

        <div className="flex-1 text-left min-w-0 px-1">
          <h1 className="text-[15px] sm:text-lg font-bold text-slate-900 tracking-tight truncate leading-tight">
            {categoryName || "Category"}
          </h1>
          {shopName && (
            <p className="text-xs sm:text-[13px] font-medium text-slate-500 truncate flex items-center gap-1.5">
              <Store size={14} className="shrink-0" /> {shopName}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setIsSearching(!isSearching)}
            className={cn(
              "h-10 w-10 rounded-full transition-colors flex items-center justify-center text-slate-800 bg-white shadow-sm border border-slate-100",
              isSearching ? "text-primary bg-slate-50" : "hover:bg-slate-50"
            )}
          >
            <Search size={18} />
          </button>
        </div>
      </header>

      {/* In-Store Search Bar (Collapsible / Dynamic) */}
      {isSearching && (
        <div className="shrink-0 mx-4 mt-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="relative flex items-center bg-white border border-slate-200 rounded-2xl shadow-sm px-3.5 h-11">
            <Search size={16} className="text-slate-400 mr-2 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search in ${categoryName || "category"}...`}
              autoFocus
              className="w-full bg-transparent text-xs font-bold text-slate-800 placeholder:text-slate-400 outline-none"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery("")} className="text-slate-400 p-1">
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Subcategory Sidebar + Products Grid (two-pane, Blinkit style) */}
      {/* Sidebar and products scroll independently */}
      <div className="flex flex-1 min-h-0 mt-2">
        {subcategories.length > 0 && (
          <div className="w-[78px] sm:w-24 md:w-32 shrink-0 h-full overflow-y-auto overscroll-contain hide-scrollbar pl-2 pr-1 sm:pl-3 pt-1 pb-24 space-y-2">
            <button
              onClick={() => setActiveSubcategoryId(null)}
              className={cn(
                "relative w-full flex flex-col items-center gap-1 px-1 py-2.5 text-center transition-colors rounded-2xl shadow-sm",
                activeSubcategoryId === null ? "bg-blue-600 text-white" : "bg-white hover:bg-sky-50 text-slate-700"
              )}
            >
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl overflow-hidden flex items-center justify-center shrink-0">
                <LayoutGrid size={22} className={activeSubcategoryId === null ? "text-white" : "text-slate-700"} />
              </div>
              <span
                className={cn(
                  "text-[10px] sm:text-[11px] leading-tight",
                  activeSubcategoryId === null ? "font-bold text-white" : "font-semibold text-slate-600"
                )}
              >
                All
              </span>
            </button>

            {subcategories.map((sub) => {
              const isActive = activeSubcategoryId === sub._id;
              return (
                <button
                  key={sub._id}
                  onClick={() => setActiveSubcategoryId(sub._id)}
                  className={cn(
                    "relative w-full flex flex-col items-center gap-1 px-1 py-2.5 text-center transition-colors rounded-2xl shadow-sm",
                    isActive ? "bg-blue-600" : "bg-white hover:bg-sky-50"
                  )}
                >
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl overflow-hidden flex items-center justify-center shrink-0">
                    {sub.image ? (
                      <img src={sub.image} alt={sub.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-lg">🛒</span>
                    )}
                  </div>
                  <span
                    className={cn(
                      "text-[10px] sm:text-[11px] leading-tight line-clamp-2 break-words",
                      isActive ? "font-bold text-white" : "font-semibold text-slate-600"
                    )}
                  >
                    {sub.name}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Products List Section */}
        <div ref={productsPaneRef} className="flex-1 min-w-0 h-full overflow-y-auto overscroll-contain hide-scrollbar px-1.5 sm:px-3 pt-1 pb-28">
          {isLoading ? (
            <div className="grid grid-cols-2 gap-1.5 pt-2">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="rounded-2xl bg-white border border-slate-200/60 p-2.5 animate-pulse">
                  <div className="w-full aspect-square bg-slate-100 rounded-xl" />
                  <div className="space-y-2 mt-2">
                    <div className="h-3.5 bg-slate-100 rounded-lg w-3/4" />
                    <div className="h-3 bg-slate-100 rounded-lg w-1/2" />
                    <div className="h-3.5 bg-slate-100 rounded-lg w-1/3 mt-2" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="w-full py-16 px-4 flex flex-col items-center justify-center text-center">
              <div className="w-40 h-40 mb-3">
                {noServiceData ? (
                  <Lottie animationData={noServiceData} loop />
                ) : (
                  <div className="w-40 h-40 bg-slate-100 rounded-full" />
                )}
              </div>
              <p className="text-slate-700 font-extrabold text-sm">
                {searchQuery ? `No items matching "${searchQuery}"` : "No products available in this category"}
              </p>
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="mt-2 text-xs font-black text-primary hover:underline"
                >
                  Clear search filter
                </button>
              )}
            </div>
          ) : (
            <div className="pt-1">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 md:gap-3">
                {filteredProducts.map((product) => (
                  <ProductCard key={product.id} product={product} layout="storefront" />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <MiniCart />
      <ProductDetailSheet />

      <style
        dangerouslySetInnerHTML={{
          __html: `
            .hide-scrollbar::-webkit-scrollbar {
              display: none;
            }
            .hide-scrollbar {
              -ms-overflow-style: none;
              scrollbar-width: none;
            }
          `,
        }}
      />
    </div>
  );
};

export default SellerCategoryProductsPage;
