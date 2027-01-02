import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ChevronLeft, Heart, Search, Minus, Plus } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import { useToast } from '@shared/components/ui/Toast';
import { cn } from '@/lib/utils';
import { applyCloudinaryTransform } from '@/core/utils/imageUtils';

import ProductCard from '../components/shared/ProductCard';
import ProductDetailSheet from '../components/shared/ProductDetailSheet';
import { useProductDetail } from '../context/ProductDetailContext';
import { customerApi } from '../services/customerApi';
import MiniCart from '../components/shared/MiniCart';
import SectionRenderer from "../components/experience/SectionRenderer";
import { useLocation as useAppLocation } from '../context/LocationContext';
import { useSettings } from '@core/context/SettingsContext';
import { useCommerceMode } from '../context/CommerceModeContext';
import Lottie from 'lottie-react';

const CategoryProductsPage = () => {
    const { categoryName: catId } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const { currentLocation } = useAppLocation();
    const { settings } = useSettings();
    const { isShopAll } = useCommerceMode();
    const currentBusinessType = isShopAll ? "ecommerce" : "quick_commerce";
    const initialSubcategoryId = location.state?.activeSubcategoryId || 'all';
    const { isOpen: isProductDetailOpen } = useProductDetail();
    const [selectedSubCategory, setSelectedSubCategory] = useState(initialSubcategoryId);
    const [category, setCategory] = useState(null);
    const [subCategories, setSubCategories] = useState([{ id: 'all', name: 'All', icon: 'https://cdn-icons-png.flaticon.com/128/2321/2321831.png' }]);
    const [products, setProducts] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [noServiceData, setNoServiceData] = useState(null);

    // Dynamically load no-service Lottie on mount
    useEffect(() => {
        import('@/assets/lottie/animation.json')
            .then((m) => setNoServiceData(m.default))
            .catch(() => { });
    }, []);

    const fetchData = async () => {
        setIsLoading(true);
        try {
            const hasValidLocation =
                Number.isFinite(currentLocation?.latitude) &&
                Number.isFinite(currentLocation?.longitude);

            const shouldFetchProducts = isShopAll || hasValidLocation;

            // Fetch products and categories in parallel instead of sequentially
            const [prodRes, catRes] = await Promise.all([
                shouldFetchProducts
                    ? customerApi.getProducts({
                        categoryId: catId,
                        ...(hasValidLocation ? {
                            lat: currentLocation.latitude,
                            lng: currentLocation.longitude,
                        } : {}),
                        mode: isShopAll ? "shopAll" : "quick",
                    })
                    : Promise.resolve({ data: { success: true, result: { items: [] } } }),
                customerApi.getCategories({ tree: true, businessType: currentBusinessType }),
            ]);

            if (prodRes.data.success) {
                const rawResult = prodRes.data.result;
                const dbProds = Array.isArray(prodRes.data.results)
                    ? prodRes.data.results
                    : Array.isArray(rawResult?.items)
                        ? rawResult.items
                        : Array.isArray(rawResult)
                            ? rawResult
                            : [];

                const formattedProds = dbProds.map(p => ({
                    ...p,
                    id: p._id,
                    image:
                        p.mainImage ||
                        p.image ||
                        "https://images.unsplash.com/photo-1550989460-0adf9ea622e2?auto=format&fit=crop&q=80&w=400&h=400",
                    price: p.salePrice || p.price,
                    originalPrice: p.price,
                    weight: p.weight || "1 unit",
                    deliveryTime: "8-15 mins"
                }));
                setProducts(Array.isArray(formattedProds) ? formattedProds : []);
            } else {
                setProducts([]);
            }

            if (catRes.data.success) {
                const tree = catRes.data.results || catRes.data.result || [];
                let currentCat = null;
                for (const header of tree) {
                    if (header._id === catId) {
                        currentCat = header;
                        break;
                    }
                    const found = (header.children || []).find(c => c._id === catId);
                    if (found) {
                        currentCat = found;
                        break;
                    }
                }

                if (currentCat) {
                    setCategory(currentCat);
                    const subs = (currentCat.children || []).map(s => ({
                        id: s._id,
                        name: s.name,
                        icon: s.image || 'https://cdn-icons-png.flaticon.com/128/2321/2321801.png'
                    }));
                    setSubCategories([{ id: 'all', name: 'All', icon: 'https://cdn-icons-png.flaticon.com/128/2321/2321831.png' }, ...subs]);
                }
            }
        } catch (error) {
            console.error("Error fetching category data:", error);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        setSelectedSubCategory(location.state?.activeSubcategoryId || 'all');
    }, [catId, location.state?.activeSubcategoryId, currentLocation?.latitude, currentLocation?.longitude, currentBusinessType]);

    const safeProducts = Array.isArray(products) ? products : [];

    const filteredProducts = safeProducts.filter(p =>
        selectedSubCategory === 'all' || p.subcategoryId?._id === selectedSubCategory || p.subcategoryId === selectedSubCategory
    );

    const productsById = React.useMemo(() => {
        const map = {};
        safeProducts.forEach(p => {
            map[p._id || p.id] = p;
        });
        return map;
    }, [safeProducts]);

    return (
        <div className="bg-white min-h-screen w-full max-w-md mx-auto relative font-sans pb-24">
            {/* Header */}
            <header className="sticky top-0 z-50 bg-white border-b border-gray-100 h-14 flex items-center justify-center px-4">
                <button
                    onClick={() => navigate(-1)}
                    className="absolute left-4 p-1 hover:bg-gray-50 rounded-full transition-colors flex items-center justify-center"
                >
                    <ChevronLeft size={24} className="text-gray-900" />
                </button>
                <h1 className="text-base font-bold text-gray-800 tracking-tight truncate px-8">
                    {category?.name || catId}
                </h1>
            </header>

            {(safeProducts.length === 0 && !isLoading) ? (
                <div className="w-full flex-1 py-20 px-8 flex flex-col items-center justify-center text-center">
                    <div className="w-64 h-64 mb-6">
                        {noServiceData ? (
                            <Lottie animationData={noServiceData} loop={true} />
                        ) : (
                            <div className="w-64 h-64" />
                        )}
                    </div>
                    <h3 className="text-3xl font-[1000] text-slate-800 tracking-tighter mb-4 uppercase">
                        Service <span className="text-primary">Unavailable</span>
                    </h3>
                    <p className="text-slate-500 font-bold text-sm max-w-[280px] mb-8 leading-relaxed">
                        {settings?.appName || 'Our service'} is not available in your area yet. We're expanding fast!
                    </p>
                    <button
                        onClick={fetchData}
                        className="px-10 py-4 bg-slate-900 text-white rounded-2xl font-black text-sm uppercase tracking-widest hover:bg-slate-800 active:scale-95 transition-all shadow-xl shadow-black/10"
                    >
                        Try Refreshing
                    </button>
                </div>
            ) : (
                <div>
                    {/* Horizontal Tabs — ECOM: subcategory names only, same look as the Quick products page row */}
                    {isShopAll ? (
                    <div className="sticky top-14 z-40 bg-white border-b border-gray-100 shadow-sm px-2 py-2 flex items-center overflow-x-auto hide-scrollbar gap-2 w-full">
                        {subCategories.map((cat) => (
                            <button
                                key={cat.id}
                                type="button"
                                onClick={() => setSelectedSubCategory(cat.id)}
                                className={cn(
                                    "shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-semibold shadow-sm transition-colors",
                                    selectedSubCategory === cat.id
                                        ? "bg-blue-600 text-white"
                                        : "bg-white text-slate-700 border border-slate-100 hover:bg-sky-50"
                                )}
                            >
                                {cat.name}
                            </button>
                        ))}
                    </div>
                    ) : (
                    <div className="sticky top-14 z-40 bg-white border-b border-gray-100 shadow-sm px-4 py-2.5 flex overflow-x-auto hide-scrollbar gap-3 w-full">
                        {subCategories.map((cat) => (
                            <button
                                key={cat.id}
                                onClick={() => setSelectedSubCategory(cat.id)}
                                className={cn(
                                    "flex items-center px-5 py-2 rounded-xl whitespace-nowrap font-bold text-sm transition-all duration-200",
                                    selectedSubCategory === cat.id
                                        ? "bg-primary text-white shadow-md shadow-primary/20 scale-[1.02]"
                                        : "bg-gray-100/80 text-gray-600 hover:bg-gray-200"
                                )}
                            >
                                {cat.name}
                            </button>
                        ))}
                    </div>
                    )}

                    {/* Products Grid */}
                    <div className="px-3 pt-2 w-full space-y-2">
                        {filteredProducts.map((item) => (
                            <ProductCard
                                key={item.id || item._id}
                                product={/** @type {any} */ (item)}
                                layout="list"
                            />
                        ))}
                    </div>
                </div>
            )}

            <MiniCart />
            <ProductDetailSheet />

            <style dangerouslySetInnerHTML={{
                __html: `
                    .hide-scrollbar::-webkit-scrollbar {
                        display: none;
                    }
                    .hide-scrollbar {
                        -ms-overflow-style: none;
                        scrollbar-width: none;
                    }
                `}} />
        </div>
    );
};

export default CategoryProductsPage;

