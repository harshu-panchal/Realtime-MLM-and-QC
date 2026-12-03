import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useInViewAnimation } from "@/core/hooks/useInViewAnimation";
import { Sparkles, Heart, Snowflake, ChevronLeft, ChevronRight } from "lucide-react";

// MUI Icons (shared with admin & icon selector)
import HomeIcon from "@mui/icons-material/Home";
import DevicesIcon from "@mui/icons-material/Devices";
import LocalGroceryStoreIcon from "@mui/icons-material/LocalGroceryStore";
import KitchenIcon from "@mui/icons-material/Kitchen";
import ChildCareIcon from "@mui/icons-material/ChildCare";
import PetsIcon from "@mui/icons-material/Pets";
import SportsSoccerIcon from "@mui/icons-material/SportsSoccer";
import CardGiftcardIcon from "@mui/icons-material/CardGiftcard";
import VerifiedIcon from "@mui/icons-material/Verified";

import { motion, useScroll, useTransform } from "framer-motion";
import { isMobileOrWebView } from "@/core/utils/deviceUtils";
import { customerApi } from "../services/customerApi";
import { toast } from "sonner";
import ProductCard from "../components/shared/ProductCard";
import MainLocationHeader, { CategoryNavColumn } from "../components/shared/MainLocationHeader";
import { useProductDetail } from "../context/ProductDetailContext";
import { cn } from "@/lib/utils";
import CardBanner from "@/assets/CardBanner.jpg";
import SectionRenderer from "../components/experience/SectionRenderer";
import ExperienceBannerCarousel from "../components/experience/ExperienceBannerCarousel";
import { useLocation } from "../context/LocationContext";
import { useCommerceMode, COMMERCE_MODES } from "../context/CommerceModeContext";
import { useSettings } from "@core/context/SettingsContext";
import Lottie from "lottie-react";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";
import { getJSON, remove as removeStorage, STORAGE_KEYS } from "@core/utils/storage";
import { useTranslation } from "@core/context/LanguageContext";
import { usePageTranslation } from "@/core/hooks/usePageTranslation";
import { useDynamicTranslation } from "@/core/hooks/useDynamicTranslation";

import {
  MARQUEE_MESSAGES,
  ICON_COMPONENTS,
} from "../constants/homeConstants";
import PromoMarquee from "../components/home/PromoMarquee";
import CategoryGrid from "../components/home/CategoryGrid";
import QuickHeaderCategorySections from "../components/home/QuickHeaderCategorySections";
import EcomHeaderCategorySections from "../components/home/EcomHeaderCategorySections";
import QuickCategorySlider from "../components/home/QuickCategorySlider";
import LowestPriceSection from "../components/home/LowestPriceSection";
import OfferSections from "../components/home/OfferSections";
import BestsellersSection from "../components/home/BestsellersSection";
import CategoryShowcase from "../components/home/CategoryShowcase";
import FestivalDealsSection from "../components/home/FestivalDealsSection";
import LaundryBasket from "@modules/laundry-app/components/Basket";

const DEFAULT_CATEGORY_THEME = {
  gradient: "linear-gradient(to bottom, var(--primary), var(--brand-400))",
  shadow: "shadow-brand-500/20",
  accent: "text-[#1A1A1A]",
};

const CATEGORY_METADATA = {
  All: {
    icon: "🏪",
    theme: DEFAULT_CATEGORY_THEME,
    banner: {
      title: "HOUSEFULL",
      subtitle: "SALE",
      floatingElements: "sparkles",
    },
  },
  Grocery: {
    icon: "🛒",
    theme: {
      gradient: "linear-gradient(to bottom, #FF9F1C, #FFBF69)",
      shadow: "shadow-orange-500/20",
      accent: "text-orange-900",
    },
    banner: {
      title: "SUPERSAVER",
      subtitle: "FRESH & FAST",
      floatingElements: "leaves",
    },
  },
  Wedding: {
    icon: "💍",
    theme: {
      gradient: "linear-gradient(to bottom, #FF4D6D, #FF8FA3)",
      shadow: "shadow-rose-500/20",
      accent: "text-rose-900",
    },
    banner: { title: "WEDDING", subtitle: "BLISS", floatingElements: "hearts" },
  },
  "Home & Kitchen": {
    icon: "🍳",
    theme: {
      gradient: "linear-gradient(to bottom, #BC6C25, #DDA15E)",
      shadow: "shadow-amber-500/20",
      accent: "text-amber-900",
    },
    banner: { title: "HOME", subtitle: "KITCHEN", floatingElements: "smoke" },
  },
  Electronics: {
    icon: "📱",
    theme: {
      gradient: "linear-gradient(to bottom, #7209B7, #B5179E)",
      shadow: "shadow-purple-500/20",
      accent: "text-purple-900",
    },
    banner: {
      title: "TECH FEST",
      subtitle: "GADGETS",
      floatingElements: "tech",
    },
  },
  Kids: {
    icon: "🧸",
    theme: {
      gradient: "linear-gradient(to bottom, #4CC9F0, #A0E7E5)",
      shadow: "shadow-brand-500/20",
      accent: "text-brand-900",
    },
    banner: {
      title: "LITTLE ONE",
      subtitle: "CARE",
      floatingElements: "bubbles",
    },
  },
  "Pet Supplies": {
    icon: "🐾",
    theme: {
      gradient: "linear-gradient(to bottom, #FB8500, #FFB703)",
      shadow: "shadow-yellow-500/20",
      accent: "text-yellow-900",
    },
    banner: { title: "PAWSOME", subtitle: "DEALS", floatingElements: "bones" },
  },
  Sports: {
    icon: "⚽",
    theme: {
      gradient: "linear-gradient(to bottom, #4361EE, #4895EF)",
      shadow: "shadow-brand-500/20",
      accent: "text-brand-900",
    },
    banner: { title: "SPORTS", subtitle: "GEAR", floatingElements: "confetti" },
  },
};

const ALL_CATEGORY = {
  id: "all",
  _id: "all",
  name: "All",
  icon: "🌟",
  theme: DEFAULT_CATEGORY_THEME,
  headerColor: "#0e7490",
  headerFontColor: "#111111",
  headerIconColor: "#111111",
  banner: {
    title: "HOUSEFULL",
    subtitle: "SALE",
    floatingElements: "sparkles",
    textColor: "text-white",
  },
};

const EMPTY_HERO_CONFIG = {
  banners: { items: [] },
  categoryIds: [],
};

const homePageDataCache = new Map();
const headerSectionsMemoryCache = {};
const heroConfigMemoryCache = {};

const getHomePageDataCacheKey = (location, mode) => {
  // ShopAll has no location dependency — a single nationwide cache entry
  // covers every customer regardless of where they are.
  if (mode === COMMERCE_MODES.SHOP_ALL) return "home:shopAll:national";
  const lat = Number(location?.latitude);
  const lng = Number(location?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "home:quick:no-location";
  return `home:quick:${lat.toFixed(5)}:${lng.toFixed(5)}`;
};

const homeStaticTexts = [
  "Subcategories",
  "View All",
  "No subcategories found.",
  "Latest in",
  "Search"
];

const getCachedHomePageData = (location, mode) =>
  homePageDataCache.get(getHomePageDataCacheKey(location, mode)) || null;

const Home = () => {
  const { scrollY } = useScroll();
  const { isOpen: isProductDetailOpen } = useProductDetail();
  const { currentLocation } = useLocation();
  const { mode } = useCommerceMode();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const quickCatsRef = useRef(null);
  const cachedHomePageData = getCachedHomePageData(currentLocation, mode);

  const { language } = useTranslation();
  const { getTranslatedText } = usePageTranslation(homeStaticTexts);
  const { translateObject } = useDynamicTranslation();

  const { ref: particleContainerRef, isVisible: particlesVisible } = useInViewAnimation();
  const heroRef = useRef(null);
  const [heroVisible, setHeroVisible] = useState(true);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setHeroVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setHeroVisible(entry.isIntersecting), { rootMargin: "0px" });
    const el = heroRef.current;
    if (el) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const [categories, setCategories] = useState(() => cachedHomePageData?.categories || [ALL_CATEGORY]);
  const [activeCategory, setActiveCategory] = useState(() => cachedHomePageData?.activeCategory || ALL_CATEGORY);
  const [products, setProducts] = useState(() => cachedHomePageData?.products || []);
  const productsRef = useRef(cachedHomePageData?.products || []);
  const [quickCategories, setQuickCategories] = useState(() => cachedHomePageData?.quickCategories || []);
  const [isLoading, setIsLoading] = useState(() => !cachedHomePageData);
  const [experienceSections, setExperienceSections] = useState(() => cachedHomePageData?.experienceSections || []);
  const [headerSections, setHeaderSections] = useState([]);
  const [heroConfig, setHeroConfig] = useState(() => cachedHomePageData?.heroConfig || heroConfigMemoryCache.__home__ || EMPTY_HERO_CONFIG);
  const [mobileBannerIndex, setMobileBannerIndex] = useState(0);
  const [isInstantBannerJump, setIsInstantBannerJump] = useState(false);
  const [expandedCategoryId, setExpandedCategoryId] = useState(() => {
    return cachedHomePageData?.quickCategories?.[0]?.id || cachedHomePageData?.quickCategories?.[0]?._id || null;
  });
  const [categoryMap, setCategoryMap] = useState(() => cachedHomePageData?.categoryMap || {});
  const [subcategoryMap, setSubcategoryMap] = useState(() => cachedHomePageData?.subcategoryMap || {});
  const [pendingReturn, setPendingReturn] = useState(null);
  const [offerSections, setOfferSections] = useState(() => cachedHomePageData?.offerSections || []);
  const [bestsellerConfig, setBestsellerConfig] = useState(() => cachedHomePageData?.bestsellerConfig || null);
  const [noServiceData, setNoServiceData] = useState(null);

  const [displayCategories, setDisplayCategories] = useState(categories);
  const [displayProducts, setDisplayProducts] = useState(products);
  const [displayQuickCategories, setDisplayQuickCategories] = useState(quickCategories);
  const [displayCategoryMap, setDisplayCategoryMap] = useState(categoryMap);
  const [displaySubcategoryMap, setDisplaySubcategoryMap] = useState(subcategoryMap);
  const [displayOfferSections, setDisplayOfferSections] = useState(offerSections);
  const [displayExperienceSections, setDisplayExperienceSections] = useState(experienceSections);
  const [displayHeaderSections, setDisplayHeaderSections] = useState(headerSections);

  useEffect(() => {
    if (language === "en") {
      setDisplayCategories(categories);
      setDisplayProducts(products);
      setDisplayQuickCategories(quickCategories);
      setDisplayCategoryMap(categoryMap);
      setDisplaySubcategoryMap(subcategoryMap);
      setDisplayOfferSections(offerSections);
      setDisplayExperienceSections(experienceSections);
      setDisplayHeaderSections(headerSections);
      return;
    }

    let isMounted = true;
    const translateHomeContent = async () => {
      try {
        const txCategories = await translateObject(categories, ["name"]);
        const txProducts = await translateObject(products, ["name", "weight", "description"]);
        const txQuickCats = await translateObject(quickCategories, ["name"]);
        const txOfferSections = await translateObject(offerSections, ["title", "subtitle"]);
        const txExperienceSections = await translateObject(experienceSections, ["title", "subtitle"]);
        const txHeaderSections = await translateObject(headerSections, ["title", "subtitle"]);

        // Maps
        const catArray = Object.values(categoryMap);
        const txCatArray = await translateObject(catArray, ["name"]);
        const txCatMap = {};
        txCatArray.forEach((c) => { txCatMap[c._id] = c; });

        const subArray = Object.values(subcategoryMap);
        const txSubArray = await translateObject(subArray, ["name"]);
        const txSubcatMap = {};
        txSubArray.forEach((s) => { txSubcatMap[s._id] = s; });

        if (isMounted) {
          setDisplayCategories(txCategories);
          setDisplayProducts(txProducts);
          setDisplayQuickCategories(txQuickCats);
          setDisplayCategoryMap(txCatMap);
          setDisplaySubcategoryMap(txSubcatMap);
          setDisplayOfferSections(txOfferSections);
          setDisplayExperienceSections(txExperienceSections);
          setDisplayHeaderSections(txHeaderSections);
        }
      } catch (err) {
        console.error("Translation of home content failed:", err);
      }
    };

    translateHomeContent();
    return () => {
      isMounted = false;
    };
  }, [
    language,
    categories,
    products,
    quickCategories,
    categoryMap,
    subcategoryMap,
    offerSections,
    experienceSections,
    headerSections,
  ]);

  useEffect(() => {
    productsRef.current = products || [];
  }, [products]);

  useEffect(() => {
    if (products.length === 0 && !isLoading) {
      import("@/assets/lottie/animation.json").then((m) => setNoServiceData(m.default)).catch(() => { });
    }
  }, [products.length, isLoading]);

  const applyHomePageData = (data, { cacheKey, persist = true } = {}) => {
    if (!data) return;
    setCategoryMap(data.categoryMap || {});
    setSubcategoryMap(data.subcategoryMap || {});
    setCategories(data.categories || [ALL_CATEGORY]);
    setQuickCategories(data.quickCategories || []);
    setExpandedCategoryId(prev => {
      if (!prev && data.quickCategories?.length > 0) {
        return data.quickCategories[0].id || data.quickCategories[0]._id;
      }
      return prev;
    });
    setProducts(data.products || []);
    setExperienceSections(data.experienceSections || []);
    setOfferSections(data.offerSections || []);
    if (data.heroConfig) setHeroConfig(data.heroConfig);
    setActiveCategory((prev) => {
      const parsed = getJSON(STORAGE_KEYS.EXPERIENCE_RETURN, null, { storage: "session" });
      if (parsed?.headerId) {
        const match = (data.formattedHeaders || []).find((h) => h._id === parsed.headerId);
        if (match) return match;
      }
      if (!prev || prev._id === "all") return data.activeCategory || data.categories?.[0] || ALL_CATEGORY;
      return (data.categories || []).find((cat) => cat._id === prev._id) || data.activeCategory || prev;
    });
    if (persist && cacheKey) homePageDataCache.set(cacheKey, data);
  };

  const fetchData = async ({ forceRefresh = false } = {}) => {
    const cacheKey = getHomePageDataCacheKey(currentLocation, mode);
    if (!forceRefresh) {
      const cached = homePageDataCache.get(cacheKey);
      if (cached) {
        applyHomePageData(cached, { cacheKey, persist: false });
        setIsLoading(false);
        return;
      }
    }
    setIsLoading(true);
    try {
      const isShopAll = mode === COMMERCE_MODES.SHOP_ALL;
      // ShopAll (E-commerce) is nationwide — it never needs the customer's
      // coordinates. Quick (hyperlocal) keeps the existing lat/lng gate.
      const hasValidLocation = !isShopAll && Number.isFinite(currentLocation?.latitude) && Number.isFinite(currentLocation?.longitude);
      const shouldFetchProducts = isShopAll || hasValidLocation;
      const productParams = { limit: 20, mode: isShopAll ? "shopAll" : "quick" };
      if (hasValidLocation) {
        productParams.lat = currentLocation.latitude;
        productParams.lng = currentLocation.longitude;
      }
      const offerSectionParams = isShopAll
        ? { mode: "shopAll" }
        : hasValidLocation
          ? { lat: currentLocation.latitude, lng: currentLocation.longitude, mode: "quick" }
          : null;
      const [catRes, prodRes, expRes, sectionsRes] = await Promise.all([
        customerApi.getCategories({ businessType: isShopAll ? "ecommerce" : "quick_commerce" }),
        shouldFetchProducts ? customerApi.getProducts(productParams) : Promise.resolve({ data: { success: true, result: { items: [] } } }),
        customerApi.getExperienceSections({ pageType: "home" }).catch(() => null),
        offerSectionParams ? customerApi.getOfferSections(offerSectionParams).catch(() => ({ data: {} })) : Promise.resolve({ data: { results: [] } }),
      ]);
      const nextHomeData = {
        categories: [ALL_CATEGORY],
        activeCategory: ALL_CATEGORY,
        products: [],
        quickCategories: [],
        experienceSections: [],
        offerSections: [],
        categoryMap: {},
        subcategoryMap: {},
        formattedHeaders: [],
        heroConfig: heroConfigMemoryCache.__home__ || EMPTY_HERO_CONFIG,
      };
      if (catRes.data.success) {
        const dbCats = catRes.data.results || catRes.data.result || [];
        const catMap = {};
        const subMap = {};
        dbCats.forEach((c) => { if (c.type === "category") catMap[c._id] = c; else if (c.type === "subcategory") subMap[c._id] = c; });
        nextHomeData.categoryMap = catMap;
        nextHomeData.subcategoryMap = subMap;
        const formattedHeaders = dbCats.filter((cat) => cat.type === "header").map((cat) => {
          const catName = cat.name;
          const meta = CATEGORY_METADATA[catName] || CATEGORY_METADATA[catName.toUpperCase()] || { icon: "✨", theme: DEFAULT_CATEGORY_THEME, banner: { title: catName.toUpperCase(), subtitle: "TOP PICKS", floatingElements: "sparkles" } };
          const customImg = cat.image || cat.headerImage || cat.customImage;
          const IconComp = customImg || (cat.iconId && ICON_COMPONENTS[cat.iconId]) || cat.icon || meta.icon || "✨";
          return { ...cat, id: cat._id, image: customImg || cat.image, icon: IconComp, theme: meta.theme, banner: { ...meta.banner, textColor: "text-white" } };
        });
        nextHomeData.formattedHeaders = formattedHeaders;
        const allHeaderFromAdmin = formattedHeaders.find((h) => (h.slug?.toLowerCase() === "all") || (h.name?.toLowerCase() === "all"));
        const mergedAllCategory = allHeaderFromAdmin ? { ...ALL_CATEGORY, headerColor: allHeaderFromAdmin.headerColor || ALL_CATEGORY.headerColor, headerFontColor: allHeaderFromAdmin.headerFontColor || ALL_CATEGORY.headerFontColor, headerIconColor: allHeaderFromAdmin.headerIconColor || ALL_CATEGORY.headerIconColor, icon: allHeaderFromAdmin.image || allHeaderFromAdmin.icon || ALL_CATEGORY.icon, image: allHeaderFromAdmin.image } : ALL_CATEGORY;
        nextHomeData.categories = [mergedAllCategory, ...formattedHeaders.filter((h) => !((h.slug?.toLowerCase() === "all") || (h.name?.toLowerCase() === "all")))];
        nextHomeData.activeCategory = mergedAllCategory;
        nextHomeData.quickCategories = dbCats.filter((cat) => cat.type === "category").map((cat) => ({ id: cat._id, name: cat.name, image: cat.image || "https://cdn-icons-png.flaticon.com/128/2321/2321831.png" }));
      }
      if (prodRes.data.success) {
        const rawResult = prodRes.data.result;
        const dbProds = Array.isArray(prodRes.data.results) ? prodRes.data.results : Array.isArray(rawResult?.items) ? rawResult.items : Array.isArray(rawResult) ? rawResult : [];
        nextHomeData.products = dbProds.map((p) => ({ ...p, id: p._id, image: p.mainImage || (p.variants?.[0]?.images?.[0]) || p.image || "", price: p.salePrice || p.price, originalPrice: p.price, weight: p.weight || "1 unit", deliveryTime: "8-15 mins" }));
      }
      if (expRes?.data?.success) nextHomeData.experienceSections = Array.isArray(expRes.data.result || expRes.data.results) ? (expRes.data.result || expRes.data.results) : [];
      const sectionsList = sectionsRes?.data?.results || sectionsRes?.data?.result || sectionsRes?.data;
      nextHomeData.offerSections = Array.isArray(sectionsList) ? sectionsList : [];
      applyHomePageData(nextHomeData, { cacheKey });
    } catch (error) { console.error("Error:", error); } finally { setIsLoading(false); }
  };

  const hydrateSelectedSectionProducts = async (sections = []) => {
    const selectedProductIds = Array.from(new Set(sections.flatMap((s) => s?.displayType === "products" ? (s?.config?.products?.productIds || []) : []).map((id) => String(id || "").trim()).filter(Boolean)));
    if (!selectedProductIds.length) return;
    const existingIds = new Set(productsRef.current.map((p) => String(p?._id || p?.id || "").trim()));
    const missingIds = selectedProductIds.filter((id) => !existingIds.has(id));
    if (!missingIds.length) return;
    try {
      const locationParams = Number.isFinite(currentLocation?.latitude) ? { lat: currentLocation.latitude, lng: currentLocation.longitude } : undefined;
      const missingResults = await Promise.allSettled(missingIds.map((id) => customerApi.getProductById(id, locationParams)));
      const fetchedMissing = missingResults.filter((r) => r.status === "fulfilled").flatMap((r) => { const p = r.value?.data?.result || r.value?.data?.results; return Array.isArray(p) ? p : (p ? [p] : []); }).map((p) => ({ ...p, id: p._id, image: p.mainImage || (p.variants?.[0]?.images?.[0]) || p.image || "", price: p.salePrice || p.price, originalPrice: p.price, weight: p.weight || "1 unit", deliveryTime: "8-15 mins" }));
      if (fetchedMissing.length) setProducts((prev) => { const merged = [...prev]; const mergedIds = new Set(merged.map((p) => String(p?._id || p?.id || "").trim())); fetchedMissing.forEach((p) => { const key = String(p?._id || p?.id || "").trim(); if (!mergedIds.has(key)) { merged.push(p); mergedIds.add(key); } }); return merged; });
    } catch { /* non-blocking section hydration */ }
  };

  useEffect(() => { fetchData(); }, [currentLocation?.latitude, currentLocation?.longitude, mode]);
  const headerSectionsCache = useRef(headerSectionsMemoryCache);
  const heroConfigCache = useRef(heroConfigMemoryCache);

  useEffect(() => {
    const fetchHeaderSections = async () => {
      if (!activeCategory || activeCategory._id === "all") { setHeaderSections([]); return; }
      const cacheKey = activeCategory._id;
      if (headerSectionsCache.current[cacheKey]) { setHeaderSections(headerSectionsCache.current[cacheKey]); return; }
      try {
        const res = await customerApi.getExperienceSections({ pageType: "header", headerId: activeCategory._id });
        if (res.data.success) { const sections = Array.isArray(res.data.result || res.data.results) ? (res.data.result || res.data.results) : []; headerSectionsCache.current[cacheKey] = sections; setHeaderSections(sections); await hydrateSelectedSectionProducts(sections); }
        else setHeaderSections([]);
      } catch (e) { setHeaderSections([]); }
    };
    fetchHeaderSections();
  }, [activeCategory]);

  useEffect(() => {
    const fetchHeroConfig = async () => {
      try {
        const isHeader = activeCategory && activeCategory._id !== "all";
        const cacheKey = isHeader ? activeCategory._id : "__home__";
        if (heroConfigCache.current[cacheKey]) { setHeroConfig(heroConfigCache.current[cacheKey]); return; }
        let payload = null;
        if (isHeader) { const res = await customerApi.getHeroConfig({ pageType: "header", headerId: activeCategory._id }); if (res.data?.success && res.data?.result) payload = res.data.result; }
        if (!payload || (payload.banners?.items?.length === 0 && !payload.categoryIds?.length)) { const homeRes = await customerApi.getHeroConfig({ pageType: "home" }); if (homeRes.data?.success && homeRes.data?.result) payload = homeRes.data.result; }
        const resolved = payload && (payload.banners?.items?.length > 0 || payload.categoryIds?.length > 0) ? { banners: payload.banners || { items: [] }, categoryIds: payload.categoryIds || [] } : { banners: { items: [] }, categoryIds: [] };
        heroConfigCache.current[cacheKey] = resolved;
        if (cacheKey === "__home__") { const homeCacheKey = getHomePageDataCacheKey(currentLocation); const cachedHomeData = homePageDataCache.get(homeCacheKey); if (cachedHomeData) homePageDataCache.set(homeCacheKey, { ...cachedHomeData, heroConfig: resolved }); }
        setHeroConfig(resolved);
      } catch (e) { setHeroConfig(EMPTY_HERO_CONFIG); }
    };

    const fetchBestsellerConfig = async () => {
      try {
        const isHeader = activeCategory && activeCategory._id !== "all";
        let bestsellerPayload = null;
        if (isHeader) {
          const bRes = await customerApi.getBestsellerConfig(activeCategory._id);
          if (bRes.data?.success && bRes.data?.result) bestsellerPayload = bRes.data.result;
        }
        if (!bestsellerPayload || !bestsellerPayload.mainCategoryIds || bestsellerPayload.mainCategoryIds.length === 0) {
          const bHomeRes = await customerApi.getBestsellerConfig("all");
          if (bHomeRes.data?.success && bHomeRes.data?.result) bestsellerPayload = bHomeRes.data.result;
        }
        setBestsellerConfig(bestsellerPayload);
      } catch (e) { setBestsellerConfig(null); }
    };

    fetchHeroConfig();
    fetchBestsellerConfig();
  }, [activeCategory, currentLocation?.latitude, currentLocation?.longitude]);

  useEffect(() => {
    const firstUrl = heroConfig?.banners?.items?.[0]?.imageUrl;
    if (!firstUrl) return;
    const link = document.createElement("link");
    link.rel = "preload"; link.as = "image"; link.href = applyCloudinaryTransform(firstUrl, "f_auto,q_auto,c_scale,w_824");
    link.setAttribute("fetchpriority", "high"); document.head.appendChild(link);
    return () => { if (link.parentNode) link.parentNode.removeChild(link); };
  }, [heroConfig?.banners?.items?.[0]?.imageUrl]);

  useEffect(() => {
    const totalSlides = 3;
    const intervalId = setInterval(() => { setMobileBannerIndex((prev) => prev >= totalSlides - 1 ? prev : prev + 1); }, 3500);
    return () => clearInterval(intervalId);
  }, []);

  const handleBannerTransitionEnd = () => { if (mobileBannerIndex === 2) { setIsInstantBannerJump(true); setMobileBannerIndex(0); } };
  useEffect(() => { if (!isInstantBannerJump) return; const id = requestAnimationFrame(() => setIsInstantBannerJump(false)); return () => cancelAnimationFrame(id); }, [isInstantBannerJump]);

  const productsById = useMemo(() => { const map = {}; displayProducts.forEach((p) => { map[p._id || p.id] = p; }); return map; }, [displayProducts]);
  const effectiveQuickCategories = useMemo(() => {
    const ids = heroConfig.categoryIds || [];
    if (ids.length > 0) { const resolved = ids.map((id) => displayCategoryMap[id]).filter(Boolean).map((c) => ({ id: c._id, name: c.name, image: c.image || "https://cdn-icons-png.flaticon.com/128/2321/2321831.png" })); if (resolved.length > 0) return resolved; }
    return displayQuickCategories;
  }, [heroConfig.categoryIds, displayCategoryMap, displayQuickCategories]);

  useEffect(() => {
    if (activeCategory && activeCategory._id !== "all" && effectiveQuickCategories.length > 0) {
      setExpandedCategoryId(effectiveQuickCategories[0].id || effectiveQuickCategories[0]._id);
    } else if (activeCategory && activeCategory._id === "all") {
      setExpandedCategoryId(null);
    }
  }, [activeCategory, effectiveQuickCategories]);

  const sectionsForRenderer = displayHeaderSections.length ? displayHeaderSections : displayExperienceSections;
  const isMobile = useMemo(() => isMobileOrWebView(), []);
  const opacity = useTransform(scrollY, (heroVisible && !isMobile) ? [0, 300] : [0, 0], [1, 0.6]);
  const y = useTransform(scrollY, (heroVisible && !isMobile) ? [0, 300] : [0, 0], [0, 80]);
  const scale = useTransform(scrollY, (heroVisible && !isMobile) ? [0, 300] : [0, 0], [1, 0.95]);
  const pointerEvents = useTransform(scrollY, (heroVisible && !isMobile) ? [0, 100] : [0, 0], ["auto", "none"]);

  useEffect(() => {
    if (!pendingReturn?.sectionId) return;
    const allSections = displayHeaderSections.length ? displayHeaderSections : displayExperienceSections;
    if (!allSections.length) return;
    if (allSections.some((s) => s._id === pendingReturn.sectionId)) { const el = document.getElementById(`section-${pendingReturn.sectionId}`); if (el) { el.scrollIntoView({ behavior: "instant", block: "start" }); removeStorage(STORAGE_KEYS.EXPERIENCE_RETURN, { storage: "session" }); setPendingReturn(null); } }
  }, [displayHeaderSections, displayExperienceSections, pendingReturn]);

  const renderFloatingElements = (type, isVisible = true) => {
    if (isMobile) return null;
    return null; // Particles were already simplified out earlier
  };

  // Quick mode: tapping a category tile in the grid below the hero banner
  // navigates to a dedicated page listing the sellers for that category.
  const handleCategoryGridSelect = (cat) => {
    const id = cat._id || cat.id;
    if (!id || id === "all") {
      navigate("/category/all/sellers", { state: { categoryName: cat.name } });
      return;
    }
    navigate(`/category/${id}/sellers`, { state: { categoryName: cat.name } });
  };

  // Shop All mode: clicking a header category keeps the old behavior of
  // switching the home page in place (hero, admin sections, etc.).
  const handleHeaderCategorySelect = (cat) => {
    setActiveCategory(cat);
  };

  const isQuickMode = mode === COMMERCE_MODES.QUICK;

  return (
    <div className={cn("min-h-screen bg-white", "pt-[100px] md:pt-[110px]")}>
      <MainLocationHeader
        categories={displayCategories}
        activeCategory={activeCategory}
        onCategorySelect={handleHeaderCategorySelect}
        showCategoryNav={false}
      />

      <>
        {/* Hero Banners (displayed in both Quick and ShopAll modes) */}
        {(() => {
          const isAllCategory = !activeCategory || activeCategory._id === "all" || activeCategory.id === "all";
          const hasVideo = settings?.homeVideoBanner?.isVisible && settings.homeVideoBanner.videoUrl && isAllCategory;
          const hasBanners = heroConfig.banners?.items?.length > 0;
          if (!hasVideo && !hasBanners) return null;

          const combinedItems = [];
          if (hasVideo) {
            combinedItems.push({
              isVideo: true,
              videoUrl: settings.homeVideoBanner.videoUrl,
            });
          }
          if (hasBanners) {
            combinedItems.push(...heroConfig.banners.items);
          }

          return (
            <motion.div ref={heroRef} className="will-change-transform" style={isMobile ? { opacity: 1 } : { opacity, y, scale, pointerEvents }}>
              <div className="mx-4 mt-2 mb-2 relative overflow-hidden rounded-[24px] shadow-md z-20">
                <ExperienceBannerCarousel section={{ title: "" }} items={combinedItems} fullWidth edgeToEdge />
              </div>
            </motion.div>
          );
        })()}

        {mode === COMMERCE_MODES.QUICK ? (
          /* QUICK MODE: category grid (shown just below the hero banner), NO seller list, extra categories slider, or admin sections */
          <div className="pb-12 pt-2">
            {/* Shop by Category grid — Quick mode only; tapping a tile navigates to that category's sellers page */}
            {/* One section per header category with its categories (from DB) */}
            <QuickHeaderCategorySections
              headers={displayCategories}
              extraCards={[
                {
                  key: "laundry",
                  name: "Laundry",
                  icon: <LaundryBasket className="h-full w-full" />,
                  onClick: () => navigate("/laundry/home"),
                },
              ]}
              onSelect={(header) =>
                navigate(`/quick/browse/${header._id || header.id}`, { state: { categoryName: header.name } })
              }
            />
          </div>
        ) : (
          /* SHOP ALL MODE: Full E-commerce view with Admin Sections, Offer Banners, Today's Deals, Bestsellers, etc. */
          <>
            {/* E-commerce header categories (ALL + headers) — shown below the banner */}
            {displayCategories.length > 0 && (
              <div className="flex items-end gap-1 md:gap-4 overflow-x-auto overflow-y-visible no-scrollbar px-2 md:px-4 pt-2 pb-1">
                {displayCategories.map((cat) => (
                  <CategoryNavColumn
                    key={cat.id || cat._id}
                    cat={cat}
                    isActive={(activeCategory?.id || activeCategory?._id) === (cat.id || cat._id)}
                    onCategorySelect={handleHeaderCategorySelect}
                  />
                ))}
              </div>
            )}
            {/* Selected header: its main categories (name) with subcategory images in a horizontal row (from DB) */}
            <EcomHeaderCategorySections
              header={activeCategory}
              categoryMap={displayCategoryMap}
              subcategoryMap={displaySubcategoryMap}
              onCategoryClick={(cat) => {
                window.scrollTo(0, 0);
                navigate(`/category/${cat._id || cat.id}`);
              }}
              onSubcategoryClick={(cat, sub) => {
                window.scrollTo(0, 0);
                navigate(`/category/${cat._id || cat.id}`, { state: { activeSubcategoryId: sub._id } });
              }}
            />
            <div className="mt-4 md:mt-6">
              <FestivalDealsSection />
            </div>

          <div className="w-full z-[60] bg-transparent pt-1 pb-2 mb-2">
            <div className="relative mt-2 md:mt-8 z-30">
              <QuickCategorySlider
                categories={effectiveQuickCategories}
                onCategoryClick={(id) => setExpandedCategoryId(expandedCategoryId === id ? null : id)}
              />
            </div>
          </div>
          {expandedCategoryId && (
            <div className="px-4 mb-5 pb-10 relative z-50 animate-in slide-in-from-top-2 fade-in duration-300">
              <div className="bg-slate-50/80 rounded-2xl p-3 border border-slate-100 shadow-sm">
                <div className="flex items-center justify-between mb-3 px-1">
                  <h4 className="text-sm font-bold text-slate-800">
                    {effectiveQuickCategories.find(c => c.id === expandedCategoryId)?.name} {getTranslatedText("Subcategories")}
                  </h4>
                  <button
                    onClick={() => {
                      window.scrollTo(0, 0);
                      navigate(`/category/${expandedCategoryId}`);
                    }}
                    className="text-xs font-bold text-primary hover:underline"
                  >
                    {getTranslatedText("View All")}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {Object.values(displaySubcategoryMap)
                    .filter(sub => sub.parentId === expandedCategoryId)
                    .map(sub => (
                      <div
                        key={sub._id}
                        onClick={() => {
                          window.scrollTo(0, 0);
                          navigate(`/category/${expandedCategoryId}`, { state: { activeSubcategoryId: sub._id } });
                        }}
                        className="flex flex-col items-center gap-1.5 cursor-pointer group"
                      >
                        <div className="w-16 h-16 rounded-2xl bg-white flex items-center justify-center p-1.5 shadow-sm border border-slate-100 group-hover:border-primary/50 group-hover:shadow-md transition-all">
                          <img
                            src={sub.image || "https://cdn-icons-png.flaticon.com/128/2321/2321801.png"}
                            alt={sub.name}
                            className="w-full h-full object-contain group-hover:scale-110 transition-transform"
                          />
                        </div>
                        <span className="text-[10px] text-center font-semibold text-slate-600 leading-tight line-clamp-2 group-hover:text-primary">
                          {sub.name}
                        </span>
                      </div>
                    ))}
                  {Object.values(displaySubcategoryMap).filter(sub => sub.parentId === expandedCategoryId).length === 0 && (
                    <div className="col-span-4 text-center py-4 text-xs text-slate-400 font-medium">
                      {getTranslatedText("No subcategories found.")}
                    </div>
                  )}
                </div>

                {(() => {
                  const isMatch = (productField, targetId) => {
                    if (!productField) return false;
                    return productField === targetId || productField._id === targetId || productField.id === targetId;
                  };
                  const categoryProducts = displayProducts.filter(p =>
                    isMatch(p.categoryId, expandedCategoryId) ||
                    isMatch(p.headerId, expandedCategoryId) ||
                    isMatch(p.subcategoryId, expandedCategoryId)
                  );
                  if (categoryProducts.length === 0) return null;
                  return (
                    <div className="mt-5 pt-4 border-t border-slate-200/60">
                      <div className="flex items-center justify-between mb-3 px-1">
                        <h4 className="text-[13px] font-bold text-slate-700">
                          {getTranslatedText("Latest in")} {effectiveQuickCategories.find(c => c.id === expandedCategoryId)?.name || "Category"}
                        </h4>
                      </div>
                      <div className="flex gap-3 overflow-x-auto no-scrollbar pb-2 snap-x">
                        {categoryProducts.slice(0, 10).map((product, index) => (
                          <div key={product.id || product._id} className="min-w-[140px] max-w-[140px] snap-start">
                            <ProductCard product={product} compact={true} priority={index < 4} />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
          
          <LowestPriceSection products={displayProducts} onSeeAll={() => navigate("/category/all")} />
          <CategoryShowcase categoryMap={displayCategoryMap} subcategoryMap={displaySubcategoryMap} />
          
          {sectionsForRenderer.filter(s => s.displayType === "multiple_banners").length > 0 && (
            <div className="container mx-auto px-4 md:px-8 lg:px-[50px] py-2 md:py-4">
              <SectionRenderer sections={sectionsForRenderer.filter(s => s.displayType === "multiple_banners")} productsById={productsById} categoriesById={displayCategoryMap} subcategoriesById={displaySubcategoryMap} />
            </div>
          )}

          <OfferSections sections={displayOfferSections} noServiceData={noServiceData} />
          <BestsellersSection config={bestsellerConfig} categoryMap={displayCategoryMap} subcategoryMap={displaySubcategoryMap} />

          {sectionsForRenderer.filter(s => s.displayType !== "multiple_banners").length > 0 && (
            <div className="container mx-auto px-4 md:px-8 lg:px-[50px] py-4 md:py-8">
              <SectionRenderer sections={sectionsForRenderer.filter(s => s.displayType !== "multiple_banners")} productsById={productsById} categoriesById={displayCategoryMap} subcategoriesById={displaySubcategoryMap} />
            </div>
          )}
        </>
      )}
      </>
    </div>
  );
};

export default Home;
