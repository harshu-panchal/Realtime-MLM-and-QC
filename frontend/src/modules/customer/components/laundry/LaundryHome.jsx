import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Tag, ChevronRight } from "lucide-react";
import LocalLaundryServiceOutlinedIcon from "@mui/icons-material/LocalLaundryServiceOutlined";
import DryCleaningOutlinedIcon from "@mui/icons-material/DryCleaningOutlined";
import IronOutlinedIcon from "@mui/icons-material/IronOutlined";
import StarBorderRoundedIcon from "@mui/icons-material/StarBorderRounded";
import { useAuth } from "@core/context/AuthContext";
import { useSettings } from "@core/context/SettingsContext";
import { cn } from "@/lib/utils";
import { customerApi } from "../../services/customerApi";
import { formatLaundryPrice } from "@shared/constants/laundryPricing";
import LaundryBasket from "./LaundryBasket";
import LaundryPriceSheet, { LaundryCategoryIcon } from "./LaundryPriceSheet";
import { shareApp } from "./shareApp";

// Fallback services used only until admin adds Laundry categories.
const FALLBACK_SERVICES = [
  { id: "wash", name: "Wash", Icon: LocalLaundryServiceOutlinedIcon },
  { id: "dry-clean", name: "Dry clean", Icon: DryCleaningOutlinedIcon },
  { id: "ironing", name: "Ironing", Icon: IronOutlinedIcon },
  { id: "premium", name: "Premium", Icon: StarBorderRoundedIcon },
];

// SAMPLE offer taken from the design: the code is not redeemable.
const SAMPLE_OFFER = {
  code: "FRESH40",
  title: "₹40 off your laundry",
  subtitle: "On orders of ₹200 or more",
};

const PROMOS = [
  { id: "offer", badge: `Code ${SAMPLE_OFFER.code}`, title: SAMPLE_OFFER.title, subtitle: SAMPLE_OFFER.subtitle, Icon: LocalLaundryServiceOutlinedIcon },
  { id: "dry-clean", badge: "Coming soon", title: "Dry cleaning", subtitle: "For delicate and formal wear", Icon: DryCleaningOutlinedIcon },
  { id: "ironing", badge: "Coming soon", title: "Steam ironing", subtitle: "Crisp, wrinkle-free finish", Icon: IronOutlinedIcon },
];

const showComingSoon = (feature) => toast.info(`${feature} is coming soon`);

const formatAmount = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const PromoCarousel = () => {
  const trackRef = useRef(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const goTo = (index) => {
    const track = trackRef.current;
    if (track) track.scrollTo({ left: index * track.clientWidth, behavior: "smooth" });
  };

  // Restarts after every slide change, including manual swipes.
  useEffect(() => {
    const timer = setTimeout(() => goTo((activeIndex + 1) % PROMOS.length), 4000);
    return () => clearTimeout(timer);
  }, [activeIndex]);

  const handleScroll = () => {
    const track = trackRef.current;
    if (track?.clientWidth) setActiveIndex(Math.round(track.scrollLeft / track.clientWidth));
  };

  return (
    <div>
      <div
        ref={trackRef}
        onScroll={handleScroll}
        className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar rounded-3xl"
      >
        {PROMOS.map(({ id, badge, title, subtitle, Icon }) => (
          <div
            key={id}
            className="w-full shrink-0 snap-center flex items-center justify-between gap-3 rounded-3xl bg-gradient-to-br from-[#0636c4] via-[#0b4fe8] to-[#2f7bff] p-5 text-white"
          >
            <div className="min-w-0">
              <span className="inline-block rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold">
                {badge}
              </span>
              <h3 className="mt-2.5 text-lg font-extrabold leading-tight">{title}</h3>
              <p className="mt-1 text-xs font-semibold text-white/80">{subtitle}</p>
            </div>
            <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full bg-white/15">
              <Icon sx={{ fontSize: 40 }} />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-center gap-2">
        {PROMOS.map((promo, index) => (
          <button
            key={promo.id}
            type="button"
            aria-label={`Show promotion ${index + 1}`}
            onClick={() => goTo(index)}
            className={cn(
              "h-1.5 rounded-full transition-all",
              index === activeIndex ? "w-5 bg-[#0b4fe8]" : "w-1.5 bg-slate-200",
            )}
          />
        ))}
      </div>
    </div>
  );
};

const LaundryHome = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, refreshUser } = useAuth();
  const { settings } = useSettings();
  const [laundryCategories, setLaundryCategories] = useState([]);
  const [isLoadingCategories, setIsLoadingCategories] = useState(true);
  const preselectedCategoryId = location.state?.selectedLaundryCategoryId;
  const [isPriceSheetOpen, setIsPriceSheetOpen] = useState(() =>
    Boolean(preselectedCategoryId),
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState(() =>
    preselectedCategoryId ? String(preselectedCategoryId) : "all",
  );

  // Keep wallet balance and earnings current.
  useEffect(() => {
    refreshUser();
  }, []);

  useEffect(() => {
    let cancelled = false;
    customerApi
      .getLaundryCategories({ tree: true })
      .then((res) => {
        if (cancelled) return;
        const list = res.data?.results || res.data?.result || [];
        setLaundryCategories(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setLaundryCategories([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCategories(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const hasDynamicCategories = laundryCategories.length > 0;
  const displayedServices = hasDynamicCategories ? laundryCategories : FALLBACK_SERVICES;

  const handleOpenCategory = (service) => {
    if (!hasDynamicCategories) {
      showComingSoon(`${service.name} booking`);
      return;
    }
    setSelectedCategoryId(String(service._id || service.id));
    setIsPriceSheetOpen(true);
  };

  const handleOpenPriceList = () => {
    if (!hasDynamicCategories) {
      showComingSoon("Price list");
      return;
    }
    setSelectedCategoryId("all");
    setIsPriceSheetOpen(true);
  };

  const firstName = user?.name?.trim().split(/\s+/)[0] || "there";

  return (
    <div className="mx-auto max-w-lg pb-6">
      {/* Greeting and pickup booking */}
      <div className="mx-4 mt-2 rounded-[24px] bg-gradient-to-br from-[#0636c4] via-[#0b4fe8] to-[#2f7bff] p-4 text-white shadow-[0_10px_25px_rgba(11,79,232,0.25)]">
        <h1 className="truncate text-[22px] font-extrabold leading-tight">Hi, {firstName}</h1>

        <button
          type="button"
          onClick={() => showComingSoon("Pickup booking")}
          className="mt-4 flex w-full items-center justify-between gap-2 rounded-3xl bg-white py-4 pl-4 pr-3 text-left active:scale-[0.99] transition-transform"
        >
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold text-[#0b4fe8]">No active orders</span>
            <span className="mt-1.5 flex items-center text-[17px] font-extrabold text-slate-900">
              Book your next pickup <ChevronRight size={18} strokeWidth={3} className="shrink-0" />
            </span>
          </span>
          <LaundryBasket className="h-20 w-20 shrink-0" />
        </button>
      </div>

      <div className="space-y-5 px-4 pt-4">
        {/* Services */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-extrabold text-slate-900">Book a service</h2>
            <button type="button" onClick={handleOpenPriceList} className="text-[13px] font-bold text-[#0b4fe8]">
              Price list
            </button>
          </div>
          {isLoadingCategories && laundryCategories.length === 0 ? (
            <div className="grid grid-cols-4 gap-2.5">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="h-[88px] rounded-2xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2.5">
              {displayedServices.map((service) => {
                const sid = service._id || service.id;
                const priceBadge = hasDynamicCategories
                  ? formatLaundryPrice(service.price, service.pricingUnit)
                  : "";
                return (
                  <button
                    key={sid}
                    type="button"
                    onClick={() => handleOpenCategory(service)}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-slate-100 px-1.5 py-3.5 active:scale-95 transition-transform"
                  >
                    <LaundryCategoryIcon category={service} />
                    <span className="text-xs font-bold text-slate-800 line-clamp-1">
                      {service.name}
                    </span>
                    {priceBadge && (
                      <span className="text-[10px] font-bold text-[#0b4fe8] line-clamp-1">
                        {priceBadge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <PromoCarousel />

        {/* Offers */}
        <button
          type="button"
          onClick={() => showComingSoon("Laundry offers")}
          className="flex w-full items-center gap-3 rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 to-green-50 p-3.5 text-left"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0b4fe8] text-white">
            <Tag size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-extrabold text-slate-900">Offers &amp; Coupons</span>
            <span className="block truncate text-xs font-medium text-slate-500">
              1 active offer available · Try {SAMPLE_OFFER.code}
            </span>
          </span>
          <span className="flex shrink-0 items-center text-[13px] font-bold text-[#0b4fe8]">
            View <ChevronRight size={15} />
          </span>
        </button>

        {/* Wallet and earnings */}
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" onClick={() => navigate("/wallet")} className="rounded-2xl bg-slate-100 p-3.5 text-left">
            <span className="block text-xs font-medium text-slate-500">Wallet balance</span>
            <span className="mt-1 block truncate text-xl font-extrabold text-slate-900">
              {formatAmount(user?.walletBalance)}
            </span>
            <span className="mt-1 flex items-center text-xs font-bold text-[#0b4fe8]">
              Withdraw <ChevronRight size={14} />
            </span>
          </button>
          <button type="button" onClick={() => navigate("/wallet")} className="rounded-2xl bg-slate-100 p-3.5 text-left">
            <span className="block text-xs font-medium text-slate-500">Total earnings</span>
            <span className="mt-1 block truncate text-xl font-extrabold text-green-700">
              {formatAmount(user?.mlmInfo?.totalEarning)}
            </span>
            <span className="mt-1 flex items-center text-xs font-bold text-[#0b4fe8]">
              This week {formatAmount(user?.mlmInfo?.weeklyAccumulatedIncome)} <ChevronRight size={14} />
            </span>
          </button>
        </div>

        {/* Invite */}
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-blue-50 p-4">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900">Invite friends</h3>
            <p className="text-xs font-medium text-slate-500">Share the app with your friends</p>
          </div>
          <button
            type="button"
            onClick={() => shareApp(settings?.appName)}
            className="shrink-0 rounded-2xl bg-slate-950 px-5 py-3 text-[13px] font-bold text-white active:scale-95 transition-transform"
          >
            Share
          </button>
        </div>
      </div>

      <LaundryPriceSheet
        isOpen={hasDynamicCategories && isPriceSheetOpen}
        onClose={() => setIsPriceSheetOpen(false)}
        categories={laundryCategories}
        selectedCategoryId={selectedCategoryId}
        onSelectCategoryId={setSelectedCategoryId}
      />
    </div>
  );
};

export default LaundryHome;
