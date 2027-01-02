import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Search } from 'lucide-react';
import { customerApi } from '../services/customerApi';
import { useSettings } from '@core/context/SettingsContext';
import { useCommerceMode } from '../context/CommerceModeContext';
import { CategoryNavColumn } from '../components/shared/MainLocationHeader';
import { ICON_COMPONENTS } from '../constants/homeConstants';

const DEFAULT_CATEGORY_ICON = "https://cdn.grofers.com/cdn-cgi/image/f=auto,fit=scale-down,q=70,metadata=none,w=270/layout-engine/2022-11/Slice-1_9.png";
// Card fallback image (same as the Quick store page cards).
const CARD_FALLBACK_IMG = "https://cdn-icons-png.flaticon.com/128/2321/2321801.png";
// Set by Home (ECOM) when a header category is picked.
const ECOM_ACTIVE_HEADER_KEY = "ecomActiveHeaderId";

const CategoriesPage = () => {
    const [categories, setCategories] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const navigate = useNavigate();
    const { settings } = useSettings();
    const { isShopAll } = useCommerceMode();
    const currentBusinessType = isShopAll ? "ecommerce" : "quick_commerce";

    const fetchCategories = async () => {
        setIsLoading(true);
        try {
            // Try tree first for better organization
            const res = await customerApi.getCategories({ tree: true, businessType: currentBusinessType });
            if (res.data.success) {
                const tree = res.data.results || res.data.result || [];

                // ECOM: list the header categories; the one picked last on Home comes first.
                if (isShopAll) {
                    let activeHeaderId = "";
                    try {
                        activeHeaderId = sessionStorage.getItem(ECOM_ACTIVE_HEADER_KEY) || "";
                    } catch {
                        // Storage blocked: normal order.
                    }
                    const ecomHeaders = tree
                        .filter((h) => h.slug?.toLowerCase() !== "all" && h.name?.toLowerCase() !== "all")
                        .map((h) => ({
                            id: h._id,
                            name: h.name,
                            // Same image/icon as the Home header card.
                            image: h.image || h.headerImage || h.customImage || "",
                            icon: (h.iconId && ICON_COMPONENTS[h.iconId]) || h.icon || "✨",
                            headerColor: h.headerColor,
                            headerIconColor: h.headerIconColor,
                            productCount: h.productCount || 0,
                            subcategories: h.children || [],
                            sortOrder: h.sortOrder || 0,
                        }))
                        .sort((a, b) =>
                            (String(b.id) === activeHeaderId) - (String(a.id) === activeHeaderId) ||
                            (a.sortOrder - b.sortOrder) ||
                            a.name.localeCompare(b.name)
                        );
                    setCategories(ecomHeaders);
                    setIsLoading(false);
                    return;
                }

                const flatCats = [];
                tree.forEach((header, headerIndex) => {
                    (header.children || []).forEach(cat => {
                        flatCats.push({
                            id: cat._id,
                            name: cat.name,
                            // Header category (shown once above its main categories)
                            headerId: header._id,
                            headerName: header.name,
                            headerIndex,
                            image: cat.image || CARD_FALLBACK_IMG,
                            productCount: cat.productCount || 0,
                            subcategories: cat.children || [],
                            sortOrder: cat.sortOrder || 0
                        });
                    });
                });

                // Sort globally by sortOrder, then by name
                flatCats.sort((a, b) => {
                    const orderA = a.sortOrder || 0;
                    const orderB = b.sortOrder || 0;
                    if (orderA !== orderB) return orderA - orderB;
                    return a.name.localeCompare(b.name);
                });

                if (flatCats.length > 0) {
                    setCategories(flatCats);
                    setIsLoading(false);
                    return;
                }

                // Fallback to top-level headers when no child Level-2 categories are added yet
                const headerCats = tree
                    .filter((h) => h.slug?.toLowerCase() !== "all" && h.name?.toLowerCase() !== "all")
                    .map((h) => ({
                        id: h._id,
                        name: h.name,
                        image: h.image || DEFAULT_CATEGORY_ICON,
                        productCount: h.productCount || 0,
                        subcategories: h.children || [],
                        sortOrder: h.sortOrder || 0,
                    }))
                    .sort((a, b) => (a.sortOrder - b.sortOrder) || a.name.localeCompare(b.name));

                if (headerCats.length > 0) {
                    setCategories(headerCats);
                    setIsLoading(false);
                    return;
                }
            }

            // Fallback: use flat list
            const flatRes = await customerApi.getCategories({ businessType: currentBusinessType });
            if (flatRes.data.success) {
                const all = flatRes.data.results || flatRes.data.result || [];
                const cats = all.filter(c => c.type === 'category');
                
                const formattedCats = cats.map(cat => ({
                    id: cat._id,
                    name: cat.name,
                    image: cat.image || "https://cdn.grofers.com/cdn-cgi/image/f=auto,fit=scale-down,q=70,metadata=none,w=270/layout-engine/2022-11/Slice-1_9.png",
                    productCount: cat.productCount || 0,
                    sortOrder: cat.sortOrder || 0
                }));

                // Sort globally by sortOrder, then by name
                formattedCats.sort((a, b) => {
                    const orderA = a.sortOrder || 0;
                    const orderB = b.sortOrder || 0;
                    if (orderA !== orderB) return orderA - orderB;
                    return a.name.localeCompare(b.name);
                });

                setCategories(formattedCats);
            }
        } catch (error) {
            console.error("Error fetching categories:", error);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchCategories();
    }, [currentBusinessType]);

    // Quick: main categories grouped under their header category (in header order), no mix-up.
    const quickGroups = useMemo(() => {
        if (isShopAll) return [];
        const groups = new Map();
        categories.forEach((c) => {
            const key = String(c.headerId || "");
            if (!groups.has(key)) groups.set(key, { key, name: c.headerName || "", index: c.headerIndex ?? Infinity, cats: [] });
            groups.get(key).cats.push(c);
        });
        return [...groups.values()].sort((a, b) => a.index - b.index);
    }, [categories, isShopAll]);

    const banner = settings?.categoriesBanner || {
        image: '',
        badgeText: 'KIRANA STORE',
        title: 'Everything you need, in one place',
        buttonText: 'Shop Now',
        buttonLink: '/',
        isVisible: true,
    };

    return (
        <div className="min-h-screen bg-white pb-16 md:pt-[80px] font-sans">
            {/* Header Area */}
            <div className="sticky top-0 z-30 bg-white px-5 py-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => navigate(-1)}
                        className="p-1 -ml-1 hover:bg-slate-50 rounded-full transition-all"
                    >
                        <ChevronLeft size={24} className="text-gray-900" />
                    </button>
                    <h1 className="text-[22px] font-black text-gray-900 tracking-tight">Categories</h1>
                </div>
                <button
                    onClick={() => navigate('/search')}
                    className="p-1.5 hover:bg-slate-50 rounded-full transition-all"
                >
                    <Search size={22} className="text-gray-900" strokeWidth={2.5} />
                </button>
            </div>

            <div className="max-w-[600px] mx-auto px-4 space-y-5">
                {/* Promotional Banner - Hidden on Desktop (md:hidden), Visible only on Mobile */}
                {banner?.isVisible && banner?.image && (
                    <div className="block md:hidden w-full overflow-hidden rounded-2xl">
                        <img
                            src={banner.image}
                            alt="Categories Banner"
                            className="w-full h-auto object-contain block"
                        />
                    </div>
                )}

                {/* Categories List */}
                <div className="space-y-1">
                    {isLoading && (
                        <div className="space-y-4 py-4">
                            {[...Array(6)].map((_, idx) => (
                                <div key={idx} className="flex items-center justify-between py-4 px-2">
                                    <div className="flex items-center gap-4">
                                        <div className="w-20 h-20 bg-slate-50/50 rounded-xl animate-pulse" />
                                        <div className="space-y-2">
                                            <div className="h-4 w-28 bg-slate-50 rounded animate-pulse" />
                                            <div className="h-3 w-16 bg-slate-50 rounded animate-pulse" />
                                        </div>
                                    </div>
                                    <div className="h-4 w-4 bg-slate-50 rounded animate-pulse" />
                                </div>
                            ))}
                        </div>
                    )}

                    {!isLoading && categories.length === 0 && (
                        <div className="flex flex-col items-center justify-center py-12 text-center">
                            <div className="text-6xl mb-4">🛒</div>
                            <h2 className="text-xl font-bold text-gray-700 mb-2">No Categories Found</h2>
                            <p className="text-gray-400 text-sm">Add categories from the admin panel to see them here.</p>
                        </div>
                    )}

                    {/* ECOM: header categories as Home-style cards, 4 per row */}
                    {!isLoading && categories.length > 0 && isShopAll && (
                        <div className="grid grid-cols-4 items-start justify-items-center gap-x-2 gap-y-3 py-2">
                            {categories.map((category) => (
                                <CategoryNavColumn
                                    key={category.id}
                                    cat={category}
                                    isActive={false}
                                    onCategorySelect={() => navigate(`/category/${category.id}`)}
                                    card
                                />
                            ))}
                        </div>
                    )}

                    {/* Quick: header category name, then its main categories as cards (4 per row) */}
                    {!isLoading && categories.length > 0 && !isShopAll && (
                        <div className="space-y-4 sm:space-y-6 py-2">
                            {quickGroups.map((group) => (
                                <section key={group.key || "none"}>
                                    {group.name && (
                                        <h3 className="text-[16px] sm:text-[18px] md:text-[20px] font-bold text-slate-900 truncate mb-2 sm:mb-3">{group.name}</h3>
                                    )}
                                    <div className="grid grid-cols-4 items-start gap-2 sm:gap-3">
                                        {group.cats.map((category) => (
                                            <CategoryNavColumn
                                                key={category.id}
                                                cat={{
                                                    ...category,
                                                    image: category.image === DEFAULT_CATEGORY_ICON ? CARD_FALLBACK_IMG : category.image,
                                                }}
                                                isActive={false}
                                                onCategorySelect={() => navigate(`/category/${category.id}`)}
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
        </div>
    );
};

export default CategoriesPage;
