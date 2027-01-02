import React, { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  ChevronLeft,
  Store,
  MapPin,
  Star,
  Clock,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { customerApi } from "../services/customerApi";
import SellerBannerCarousel from "../components/shared/SellerBannerCarousel";
import { CategoryNavColumn } from "../components/shared/MainLocationHeader";

const SUB_FALLBACK_IMG = "https://cdn-icons-png.flaticon.com/128/2321/2321801.png";

const FALLBACK_BANNERS = [
  "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1000&q=80",
  "https://images.unsplash.com/photo-1506617420156-8e4536971650?auto=format&fit=crop&w=1000&q=80",
  "https://images.unsplash.com/photo-1578916171728-46686eac8d58?auto=format&fit=crop&w=1000&q=80",
];

// Quick tab seller storefront: shows the store info and its categories as a
// grid of cards. Tapping a category navigates to SellerCategoryProductsPage,
// which shows that category's subcategory sidebar + product grid.
const SellerStorefrontPage = () => {
  const { sellerId } = useParams();
  const navigate = useNavigate();

  const [seller, setSeller] = useState(null);
  const [categories, setCategories] = useState([]);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingMeta(true);
    customerApi
      .getSellerStorefrontMeta(sellerId)
      .then((res) => {
        if (cancelled) return;
        const result = res.data?.result || {};
        setSeller(result.seller || null);
        const cats = Array.isArray(result.categories) ? result.categories : [];
        setCategories(cats);
      })
      .catch(() => {
        if (!cancelled) {
          setSeller(null);
          setCategories([]);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sellerId]);

  // Quick category list (from DB): tells which header category each main category belongs to.
  const [quickCats, setQuickCats] = useState([]);
  useEffect(() => {
    let cancelled = false;
    customerApi
      .getCategories({ businessType: "quick_commerce" })
      .then((res) => {
        if (cancelled) return;
        const list = res.data?.results || res.data?.result || [];
        setQuickCats(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim()) return categories;
    const query = searchQuery.toLowerCase();
    return categories.filter((c) => c.name?.toLowerCase().includes(query));
  }, [categories, searchQuery]);

  // Store categories grouped by their header category; the header's name shows once above its group.
  const categoryGroups = useMemo(() => {
    const idOf = (v) => String(v?._id || v || "");
    const byId = new Map(quickCats.map((c) => [idOf(c), c]));
    const headers = quickCats
      .filter((c) => c.type === "header")
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name)));
    const order = headers.map(idOf);
    const groups = new Map();
    filteredCategories.forEach((cat) => {
      const pid = idOf(byId.get(idOf(cat))?.parentId);
      if (!groups.has(pid)) groups.set(pid, []);
      groups.get(pid).push(cat);
    });
    const rank = (pid) => (order.indexOf(pid) === -1 ? order.length : order.indexOf(pid));
    return [...groups.entries()]
      .sort((a, b) => rank(a[0]) - rank(b[0]))
      .map(([pid, cats]) => ({ pid, name: byId.get(pid)?.name || "", cats }));
  }, [filteredCategories, quickCats]);

  const handleCategoryClick = (cat) => {
    navigate(`/quick/seller/${sellerId}/category/${cat._id}`, {
      state: { categoryName: cat.name, shopName: seller?.shopName },
    });
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: seller?.shopName || "Storefront",
          url: window.location.href,
        });
      } catch (err) {}
    } else {
      navigator.clipboard.writeText(window.location.href);
      alert("Store link copied to clipboard!");
    }
  };

  const bannerImages =
    Array.isArray(seller?.bannerImages) && seller.bannerImages.length > 0
      ? seller.bannerImages
      : seller?.bannerImage
      ? [seller.bannerImage]
      : seller?.shopBanner
      ? [seller.shopBanner]
      : FALLBACK_BANNERS;

  const logoUrl = seller?.logo || seller?.shopLogo;
  const rating = seller?.rating || "4.3";
  const estTime = seller?.deliveryTime || "15-25 mins";

  return (
    <div className="bg-slate-50 min-h-screen w-full max-w-lg md:max-w-4xl lg:max-w-6xl mx-auto relative font-sans pb-28">
      {/* Sticky Top Header Bar */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200/60 h-16 flex items-center justify-between px-3 sm:px-4 transition-all">
        <button
          onClick={() => navigate(-1)}
          className="p-2 hover:bg-slate-100 rounded-full transition-colors flex items-center justify-center text-slate-800"
        >
          <ChevronLeft size={22} className="stroke-[2.5]" />
        </button>

        <div className="flex-1 text-center min-w-0 px-2">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight leading-tight truncate">
            {seller?.shopName || "Store"}
          </h1>
          {seller?.address && (
            <p className="mt-0.5 flex items-center justify-center gap-1 text-[11px] sm:text-xs font-medium text-slate-600 min-w-0">
              <MapPin size={12} className="shrink-0 text-blue-700" />
              <span className="truncate">{seller.address}</span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setIsSearching(!isSearching)}
            className={cn(
              "p-2 rounded-full transition-colors flex items-center justify-center text-slate-700",
              isSearching ? "bg-slate-100 text-primary" : "hover:bg-slate-100"
            )}
          >
            <Search size={20} />
          </button>
        </div>
      </header>

      {!isLoadingMeta && !seller ? (
        <div className="w-full flex-1 py-24 px-8 flex flex-col items-center justify-center text-center">
          <div className="w-20 h-20 rounded-3xl bg-slate-100 flex items-center justify-center mb-4 text-slate-400">
            <Store size={44} />
          </div>
          <h3 className="text-xl font-black text-slate-800 mb-1">Store not found</h3>
          <p className="text-slate-500 font-bold text-sm max-w-[280px]">
            This store may no longer be active or available in your area.
          </p>
          <button
            onClick={() => navigate("/")}
            className="mt-6 px-6 py-2.5 bg-primary text-white font-black text-xs rounded-xl shadow-md"
          >
            Go to Home
          </button>
        </div>
      ) : (
        <div>
          {/* Cover Banner Header (carousel when the seller has multiple) */}
          <div className="px-3 sm:px-4 pt-3">
          <div className="relative h-48 sm:h-60 md:h-72 lg:h-80 w-full overflow-hidden rounded-2xl bg-slate-100">
            <SellerBannerCarousel images={bannerImages} alt={seller?.shopName} className="absolute inset-0" />
            {/* Subtle Gradient Overlay for badge contrast */}
            <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-transparent pointer-events-none" />

            {/* Banner Top Badges */}
            <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
              <span className="bg-emerald-700/95 backdrop-blur-md text-white text-[11px] sm:text-xs font-bold px-2.5 py-1 rounded-full shadow-sm flex items-center gap-1">
                <Clock size={11} className="stroke-[2.5]" />
                {estTime}
              </span>
              <span className="bg-black/70 backdrop-blur-md text-white text-[11px] sm:text-xs font-bold px-2.5 py-1 rounded-full border border-white/20 shadow-sm flex items-center gap-1">
                <MapPin size={11} className="text-amber-400 stroke-[2.5]" />
                {seller?.serviceRadius || 5} km radius
              </span>
            </div>
          </div>
          </div>

          {/* Store card: overlaps the bottom of the banner */}
          <div className="-mt-10 mx-3 sm:mx-4 relative z-20 bg-white rounded-2xl p-3 sm:p-4 shadow-[0_6px_20px_rgba(15,23,42,0.10)] border border-slate-100">
            <div className="flex items-start gap-3">
              {/* Shop logo */}
              <div className="-mt-6 w-16 h-16 sm:w-20 sm:h-20 shrink-0 rounded-xl border-2 border-white bg-white shadow-md flex items-center justify-center overflow-hidden">
                {logoUrl ? (
                  <img src={logoUrl} alt={seller?.shopName} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center text-white font-black text-2xl">
                    {seller?.shopName?.charAt(0).toUpperCase() || <Store size={26} />}
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <h2 className="text-lg sm:text-2xl font-bold text-slate-900 leading-tight truncate">
                  {seller?.shopName}
                </h2>
                <p className="mt-0.5 flex items-center gap-1 text-[11px] sm:text-sm font-medium text-slate-600 min-w-0">
                  <Sparkles size={13} className="text-orange-500 shrink-0" />
                  <span className="truncate">{seller?.category || "Quick Commerce Store"} • Express Delivery</span>
                </p>
              </div>

              {/* Rating */}
              <div className="shrink-0 mt-1 flex items-center gap-1 bg-emerald-600 text-white text-xs sm:text-sm font-bold px-2.5 py-1 rounded-full">
                <span>{rating}</span>
                <Star size={12} className="fill-white stroke-none" />
              </div>
            </div>

            {/* Address */}
            <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-slate-100 px-3 py-2 text-xs sm:text-sm font-medium text-slate-800">
              <MapPin size={16} className="text-blue-900 shrink-0" />
              <span className="min-w-0 line-clamp-2 break-words leading-snug">
                {seller?.address || seller?.locality || seller?.city || "Nearby location"}
              </span>
            </div>
          </div>

          {/* In-Store Search Bar (Collapsible / Dynamic) */}
          {isSearching && (
            <div className="mx-3 sm:mx-4 mt-3 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="relative flex items-center bg-white border border-slate-200 rounded-2xl shadow-sm px-3.5 h-11">
                <Search size={16} className="text-slate-400 mr-2 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search in ${seller?.shopName || "store"}...`}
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

          {/* Categories Grid — tap a category to see its products */}
          <div className="px-3 sm:px-4 pt-4">
            {categories.length === 0 ? (
              !isLoadingMeta && (
                <div className="w-full py-16 flex flex-col items-center justify-center text-center">
                  <div className="w-16 h-16 rounded-3xl bg-slate-100 flex items-center justify-center mb-4 text-slate-400">
                    <Store size={30} />
                  </div>
                  <p className="text-slate-700 font-extrabold text-sm">No categories available in this store</p>
                </div>
              )
            ) : (
              // Main categories as cards (image + name inside), 4 per row. Tapping one opens its
              // products; its subcategories show there in a row at the top.
              // Each group: the header category name only, then its main categories.
              <div className="pb-4 space-y-4 sm:space-y-6">
                {categoryGroups.map(({ pid, name, cats }) => (
                  <section key={pid || "none"}>
                    {name && (
                      <h3 className="text-[16px] sm:text-[18px] md:text-[20px] font-bold text-slate-900 truncate mb-2 sm:mb-3">{name}</h3>
                    )}
                    <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 items-start gap-2 sm:gap-3">
                      {cats.map((cat) => (
                        <CategoryNavColumn
                          key={String(cat._id)}
                          cat={{ ...cat, image: cat.image || SUB_FALLBACK_IMG }}
                          isActive={false}
                          onCategorySelect={() => handleCategoryClick(cat)}
                          card
                          cardWide
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SellerStorefrontPage;
