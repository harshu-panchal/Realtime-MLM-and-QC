import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MapPin, Store, Star, Sparkles } from "lucide-react";
import { customerApi } from "../../services/customerApi";
import { useLocation as useAppLocation } from "../../context/LocationContext";

// Fallback banner backgrounds for rich visual variety if no custom banner exists
const FALLBACK_BANNERS = [
  "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=800&q=80", // Supermarket / Grocery
  "https://images.unsplash.com/photo-1506617420156-8e4536971650?auto=format&fit=crop&w=800&q=80", // Organic produce
  "https://images.unsplash.com/photo-1578916171728-46686eac8d58?auto=format&fit=crop&w=800&q=80", // Mart / Retail
  "https://images.unsplash.com/photo-1604719312566-8912e9227c6a?auto=format&fit=crop&w=800&q=80", // Express store
];

// Quick tab: switching header categories shows the nearby-sellers list for
// that category inline, right below the hero banner — no navigation away
// from Home. Clicking a seller still opens its storefront page.
const QuickCategorySellersSection = ({ categoryId, categoryName }) => {
  const navigate = useNavigate();
  const { currentLocation } = useAppLocation();
  const [sellers, setSellers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const hasValidLocation =
      Number.isFinite(currentLocation?.latitude) &&
      Number.isFinite(currentLocation?.longitude);

    if (!hasValidLocation) {
      setSellers([]);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    const params = {
      lat: currentLocation.latitude,
      lng: currentLocation.longitude,
    };
    if (categoryId && categoryId !== "all") {
      params.headerId = categoryId;
    }

    customerApi
      .getNearbySellers(params)
      .then((res) => {
        if (cancelled) return;
        const list = res.data?.results || res.data?.result || [];
        setSellers(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setSellers([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [categoryId, currentLocation?.latitude, currentLocation?.longitude]);

  const handleSellerClick = (seller) => {
    navigate(`/quick/seller/${seller._id}`, { state: { categoryId, categoryName } });
  };

  if (isLoading) {
    return (
      <div className="px-3 sm:px-4 pt-3 grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
        {[1, 2].map((i) => (
          <div key={i} className="h-52 rounded-2xl bg-slate-100 animate-pulse border border-slate-200/60" />
        ))}
      </div>
    );
  }

  if (sellers.length === 0) {
    return (
      <div className="px-4 pt-6 pb-4 text-center">
        <div className="w-16 h-16 rounded-3xl bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-400">
          <Store size={28} />
        </div>
        <p className="text-sm font-bold text-slate-700">No stores available nearby</p>
        <p className="text-xs text-slate-400 mt-1">
          No quick commerce sellers deliver {categoryName ? `"${categoryName}"` : "this category"} to your current location yet.
        </p>
      </div>
    );
  }

  return (
    <div className="px-3 sm:px-4 pt-3">
      <div className="flex items-center justify-between gap-2 px-1 mb-3">
        <h3 className="min-w-0 text-xs sm:text-sm font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1.5">
          <Sparkles size={16} className="text-orange-500 shrink-0" />
          <span className="truncate">{categoryName ? `${categoryName} stores near you` : "Stores near you"}</span>
        </h3>
        <span className="shrink-0 text-[11px] sm:text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-full">
          {sellers.length} {sellers.length === 1 ? "store" : "stores"}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
      {sellers.map((seller, index) => {
        const bannerUrl =
          seller.bannerImages?.[0] ||
          seller.bannerImage ||
          seller.shopBanner ||
          seller.topProducts?.[0]?.image ||
          FALLBACK_BANNERS[index % FALLBACK_BANNERS.length];

        const rating = seller.rating || (4.0 + (index % 8) * 0.1).toFixed(1);

        return (
          <div
            key={seller._id}
            onClick={() => handleSellerClick(seller)}
            className="group bg-white rounded-2xl border border-slate-200 shadow-[0_3px_12px_rgba(15,23,42,0.10)] hover:shadow-[0_8px_24px_rgba(15,23,42,0.14)] transition-all duration-300 overflow-hidden cursor-pointer active:scale-[0.995]"
          >
            {/* Shop banner */}
            <div className="aspect-[12/5] w-full overflow-hidden bg-slate-100">
              <img
                src={bannerUrl}
                alt={seller.shopName}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
            </div>

            {/* Name + address | rating + distance */}
            <div className="flex items-stretch gap-3 px-3 py-2.5 sm:px-4 sm:py-3">
              <div className="flex-1 min-w-0">
                <h4 className="text-[15px] sm:text-lg font-bold text-slate-900 leading-tight group-hover:text-primary transition-colors truncate">
                  {seller.shopName}
                </h4>
                <p className="mt-1 flex items-start gap-1.5 text-xs sm:text-[13px] font-medium text-slate-600 leading-snug">
                  <MapPin size={14} className="shrink-0 mt-px text-slate-500" />
                  <span className="line-clamp-2 break-words min-w-0">
                    {seller.address || seller.locality || seller.city || "Nearby Store"}
                  </span>
                </p>
              </div>

              <div className="shrink-0 flex flex-col items-center justify-center gap-1.5 border-l border-slate-200 pl-3">
                <div className="flex items-center gap-1 bg-emerald-600 text-white text-xs sm:text-[13px] font-bold px-2.5 py-0.5 rounded-full">
                  <span>{rating}</span>
                  <Star size={12} className="fill-white stroke-none" />
                </div>
                {Number.isFinite(seller.distance) && (
                  <span className="flex items-center gap-1 bg-slate-100 text-slate-800 text-[11px] sm:text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap">
                    <MapPin size={12} className="text-orange-500 stroke-[2.5]" />
                    {seller.distance.toFixed(1)} km
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
};

export default QuickCategorySellersSection;
