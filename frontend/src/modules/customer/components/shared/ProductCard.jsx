import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Heart, Plus, Minus, Check, Store, Bookmark, Clock, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWishlist } from "../../context/WishlistContext";
import { useCart } from "../../context/CartContext";
import { useToast } from "@shared/components/ui/Toast";
import { useCartAnimation } from "../../context/CartAnimationContext";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";
import { motion, AnimatePresence } from "framer-motion";
import { useProductDetail } from "../../context/ProductDetailContext";
import ParticleBurst from "./ParticleBurst";
import { useVariantSelection } from "../../context/VariantSelectionContext";
import { useLocation as useAppLocation } from "../../context/LocationContext";

// Delivery time from seller shop distance: up to 3 km = 10 min, after that +3 min per km.
function getDeliveryMinutes(sellerCoords, userLat, userLng) {
  if (!Array.isArray(sellerCoords) || sellerCoords.length < 2) return null;
  const sLng = Number(sellerCoords[0]);
  const sLat = Number(sellerCoords[1]);
  const uLat = Number(userLat);
  const uLng = Number(userLng);
  if (![sLat, sLng, uLat, uLng].every(Number.isFinite)) return null;
  if (sLat === 0 && sLng === 0) return null;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(uLat - sLat);
  const dLng = toRad(uLng - sLng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(sLat)) * Math.cos(toRad(uLat)) * Math.sin(dLng / 2) ** 2;
  const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  if (km <= 3) return 10;
  return 10 + Math.ceil(km - 3) * 3;
}

/**
 * @param {Object} props
 * @param {any} props.product
 * @param {any} [props.badge]
 * @param {string} [props.className]
 * @param {boolean} [props.compact]
 * @param {boolean} [props.neutralBg]
 * @param {string} [props.layout]
 * @param {boolean} [props.priority]
 */
function ProductCardComponent({ product, badge, className, compact = false, neutralBg = false, layout = "grid", priority = false }) {
    const { toggleWishlist: toggleWishlistGlobal, isInWishlist } =
      useWishlist();
    const { cart, addToCart, updateQuantity, removeFromCart } = useCart();
    const { showToast } = useToast();
    const { animateAddToCart, animateRemoveFromCart } = useCartAnimation();

    const navigate = useNavigate();
    const { openProduct } = useProductDetail();
    const { openVariantSelection } = useVariantSelection();
    const [showHeartPopup, setShowHeartPopup] = React.useState(false);

    const imageRef = React.useRef(null);

    const { currentLocation } = useAppLocation();
    const deliveryMinutes = React.useMemo(
      () =>
        getDeliveryMinutes(
          product?.sellerId?.location?.coordinates,
          currentLocation?.latitude,
          currentLocation?.longitude,
        ),
      [product?.sellerId?.location?.coordinates, currentLocation?.latitude, currentLocation?.longitude],
    );

    const defaultVariant = React.useMemo(() => {
      const variants = Array.isArray(product?.variants) ? product.variants : [];
      if (variants.length === 0) return null;

      const displayed = Number(product?.price || 0);
      const displayedOriginal = Number(product?.originalPrice || 0);

      const matchesDisplayedPrice = (variant) => {
        const mrp = Number(variant?.price || 0);
        const sale = Number(variant?.salePrice || 0);
        const effective = sale > 0 && sale < mrp ? sale : mrp;

        if (Number.isFinite(displayedOriginal) && displayedOriginal > displayed) {
          if (effective === displayed && (mrp === displayedOriginal || displayedOriginal === 0)) {
            return true;
          }
        }

        return effective === displayed || mrp === displayed;
      };

      const picked = variants.find(matchesDisplayedPrice) || variants[0];
      const key = String(picked?.sku || picked?.name || "").trim();
      return {
        key,
        name: String(picked?.name || "").trim(),
      };
    }, [product]);

    const isStorefront = layout === "storefront";
    const variantsList = Array.isArray(product?.variants) ? product.variants : [];

    // Storefront grid (seller storefront page): the weight/size chips let the
    // customer pick which variant the single ADD button applies to, instead
    // of opening the VariantSelectionSheet used by the other layouts.
    const [selectedVariantIndex, setSelectedVariantIndex] = React.useState(0);
    const activeVariant =
      isStorefront && variantsList.length > 0
        ? variantsList[selectedVariantIndex] || variantsList[0]
        : null;

    const productId = product.id || product._id;
    const variantKey = isStorefront
      ? String(activeVariant?.sku || activeVariant?.name || "").trim()
      : String(defaultVariant?.key || "").trim();
    const cartKey = `${productId}::${variantKey || ""}`;

    const cartItem = React.useMemo(
      () =>
        cart.find(
          (item) =>
            `${item.id || item._id}::${String(item.variantSku || "").trim()}` ===
            cartKey,
        ),
      [cart, cartKey],
    );
    const quantity = cartItem ? cartItem.quantity : 0;
    const isWishlisted = isInWishlist(product.id || product._id);

    const handleProductClick = React.useCallback(
      (e) => {
        if (openProduct) {
          e.preventDefault();
          openProduct(product);
        }
      },
      [openProduct, product],
    );

    const toggleWishlist = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (!isWishlisted) {
          setShowHeartPopup(true);
          setTimeout(() => setShowHeartPopup(false), 1000);
        }

        toggleWishlistGlobal(product);
        showToast(
          isWishlisted
            ? `${product.name} removed from wishlist`
            : `${product.name} added to wishlist`,
          isWishlisted ? "info" : "success",
        );
      },
      [isWishlisted, toggleWishlistGlobal, product, showToast],
    );

    const handleAddToCart = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (!isStorefront && Array.isArray(product?.variants) && product.variants.length > 1) {
            if (openVariantSelection) {
                openVariantSelection(product);
            }
            return;
        }

        if (imageRef.current) {
          animateAddToCart(
            imageRef.current.getBoundingClientRect(),
            product.mainImage || product.image,
          );
        }

        if (isStorefront && activeVariant) {
          const mrp = Number(activeVariant.price || 0);
          const sale = Number(activeVariant.salePrice || 0);
          addToCart({
            ...product,
            variantSku: variantKey,
            variantName: activeVariant?.name || "",
            price: sale > 0 && sale < mrp ? sale : mrp,
            originalPrice: mrp,
          });
          return;
        }

        addToCart({
          ...product,
          variantSku: variantKey,
          variantName: defaultVariant?.name || "",
        });
      },
      [
        isStorefront,
        activeVariant,
        animateAddToCart,
        product,
        addToCart,
        variantKey,
        defaultVariant?.name,
        openVariantSelection,
      ],
    );

    const handleIncrement = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        updateQuantity(productId, 1, variantKey);
      },
      [updateQuantity, productId, variantKey],
    );

    const handleDecrement = React.useCallback(
      (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (quantity === 1) {
          animateRemoveFromCart(product.mainImage || product.image);
          removeFromCart(productId, variantKey);
        } else {
          updateQuantity(productId, -1, variantKey);
        }
      },
      [
        quantity,
        animateRemoveFromCart,
        product.image,
        removeFromCart,
        productId,
        updateQuantity,
        variantKey,
      ],
    );

    const discountText = React.useMemo(() => {
      if (badge) return badge;
      if (product.discount) return product.discount;
      if (product.originalPrice > product.price) {
        return `-${Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)}%`;
      }
      return null;
    }, [badge, product]);

    // Storefront grid: price/discount reflect whichever variant chip is
    // currently selected, falling back to the product's own price when it
    // has no variants.
    const storefrontPrice = React.useMemo(() => {
      if (!isStorefront) return null;
      if (!activeVariant) {
        return { price: product.price, originalPrice: product.originalPrice };
      }
      const mrp = Number(activeVariant.price || 0);
      const sale = Number(activeVariant.salePrice || 0);
      const price = sale > 0 && sale < mrp ? sale : mrp;
      return { price, originalPrice: mrp };
    }, [isStorefront, activeVariant, product.price, product.originalPrice]);

    const storefrontDiscountText = React.useMemo(() => {
      if (!isStorefront || !storefrontPrice) return null;
      if (storefrontPrice.originalPrice > storefrontPrice.price) {
        return `${Math.round(
          ((storefrontPrice.originalPrice - storefrontPrice.price) / storefrontPrice.originalPrice) * 100,
        )}% OFF`;
      }
      return null;
    }, [isStorefront, storefrontPrice]);

    // Card layout (Quick + E-commerce grids): image, then weight | ADD,
    // then selling price (bold), then name (3 lines, small bold), then delivery time.
    if (isStorefront || layout !== "list") {
      const weightLabel = isStorefront
        ? activeVariant?.name || product.weight || "1 unit"
        : defaultVariant?.name || product.weight || "1 unit";
      const hasOptions = variantsList.length > 1;
      const showStepper = quantity > 0 && !(isStorefront && hasOptions);
      const cardPrice = isStorefront ? storefrontPrice?.price : product.price;
      const cardMrp = isStorefront ? storefrontPrice?.originalPrice : product.originalPrice;
      const cardBadge = isStorefront ? storefrontDiscountText : discountText;
      const cardImage = isStorefront
        ? activeVariant?.images?.[0] || product.mainImage || product.image || ""
        : product.mainImage || product.variants?.[0]?.images?.[0] || product.image || "";
      const addColor = isStorefront ? "#0E7490" : "#FF8200";

      // ADD: storefront products with more than one size open the existing variant sheet.
      const onAdd = (e) => {
        if (isStorefront && hasOptions && openVariantSelection) {
          e.preventDefault();
          e.stopPropagation();
          openVariantSelection(product);
          return;
        }
        handleAddToCart(e);
      };

      // Storefront grid (seller category page): white card — image, name, weight,
      // price + MRP, discount, delivery time, full-width ADD.
      if (isStorefront) {
        return (
          <div
            className={cn(
              "group relative flex flex-col h-full bg-white cursor-pointer rounded-2xl p-2 sm:p-2.5 border border-sky-100 shadow-[0_2px_10px_rgba(30,64,175,0.08)] hover:shadow-md transition-all duration-300",
              className,
            )}
            onClick={handleProductClick}
          >
            <button
              onClick={toggleWishlist}
              className="absolute top-2 right-2 z-20 w-7 h-7 rounded-full bg-white/95 flex items-center justify-center hover:scale-105 active:scale-90 transition-all"
              title="Wishlist"
            >
              <ParticleBurst isActive={showHeartPopup} />
              <Bookmark size={16} className={cn(isWishlisted ? "text-primary fill-current" : "text-slate-500")} />
            </button>

            {/* Product image */}
            <div className="relative w-full aspect-[5/4] rounded-xl overflow-hidden flex items-center justify-center p-1">
              <img
                ref={imageRef}
                src={applyCloudinaryTransform(cardImage)}
                alt={product.name}
                loading={priority ? "eager" : "lazy"}
                fetchPriority={priority ? "high" : "auto"}
                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500"
              />
            </div>

            {/* Name */}
            <h4 className="mt-1.5 font-semibold text-slate-900 text-[13px] sm:text-[14px] leading-snug line-clamp-3 break-words">
              {product.name}
            </h4>

            <div className="mt-auto pt-1.5">
              {/* Weight | delivery time from seller distance */}
              <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1">
                <span className="min-w-0 max-w-full truncate text-xs sm:text-[13px] font-medium text-slate-800">{weightLabel}</span>
                {deliveryMinutes != null && (
                  <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                    <Clock size={12} className="stroke-[2.5]" />
                    {deliveryMinutes} min
                  </span>
                )}
              </div>

              {/* Selling price + MRP | discount */}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-extrabold text-slate-900 text-[17px] sm:text-[18px] leading-none">₹{cardPrice}</span>
                  {cardMrp > cardPrice && (
                    <span className="text-[11px] sm:text-xs text-slate-500 line-through font-semibold leading-none">₹{cardMrp}</span>
                  )}
                </div>
                {cardBadge && (
                  <span className="shrink-0 inline-flex items-center bg-[#FF8200] text-white font-bold text-[10px] sm:text-[11px] px-2 py-1 rounded-full leading-none whitespace-nowrap select-none">
                    {cardBadge}
                  </span>
                )}
              </div>
            </div>

            {/* ADD / stepper */}
            <div className="pt-2" onClick={(e) => e.stopPropagation()}>
              {showStepper ? (
                <div className="h-9 w-full flex items-center justify-between rounded-xl text-white shadow-sm px-1 bg-blue-600">
                  <button onClick={handleDecrement} className="w-8 h-full flex items-center justify-center rounded-md">
                    <Minus size={15} strokeWidth={2.5} />
                  </button>
                  <span className="font-bold text-sm">{quantity}</span>
                  <button onClick={handleIncrement} className="w-8 h-full flex items-center justify-center rounded-md">
                    <Plus size={15} strokeWidth={2.5} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={onAdd}
                  className="w-full min-h-9 py-1.5 px-2 rounded-xl border border-blue-500 bg-white text-blue-600 flex flex-col items-center justify-center active:scale-95 transition-all hover:bg-sky-100"
                  title="Add to Cart"
                >
                  <span className="flex items-center gap-1.5 text-[13px] font-extrabold leading-none tracking-wide">
                    <ShoppingCart size={15} strokeWidth={2.2} />
                    ADD
                  </span>
                  {hasOptions && (
                    <span className="text-[9px] font-semibold text-slate-500 leading-none mt-1">
                      {variantsList.length} options
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>
        );
      }

      return (
        <div
          className={cn(
            "group relative flex flex-col h-full bg-white cursor-pointer",
            isStorefront
              ? "p-1.5"
              : "rounded-2xl p-2 sm:p-2.5 border border-slate-100 shadow-2xs hover:shadow-md transition-all duration-300",
            className,
          )}
          onClick={handleProductClick}
        >
          {/* Product image */}
          <div className="relative w-full aspect-square rounded-xl border border-slate-100 bg-white overflow-hidden flex items-center justify-center p-2">
            <img
              ref={imageRef}
              src={applyCloudinaryTransform(cardImage)}
              alt={product.name}
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : "auto"}
              className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500"
            />

            <button
              onClick={toggleWishlist}
              className="absolute top-1.5 right-1.5 z-20 w-7 h-7 rounded-full bg-white/95 shadow-2xs flex items-center justify-center hover:scale-105 active:scale-90 transition-all"
              title="Wishlist"
            >
              <ParticleBurst isActive={showHeartPopup} />
              {isStorefront ? (
                <Bookmark size={14} className={cn(isWishlisted ? "text-primary fill-current" : "text-slate-400")} />
              ) : (
                <Heart size={14} className={cn(isWishlisted ? "text-red-500 fill-current" : "text-slate-400")} />
              )}
            </button>
          </div>

          {/* Weight | ADD */}
          <div className="mt-2 flex items-center justify-between gap-1.5">
            <span className="min-w-0 truncate text-[11px] font-semibold text-slate-600">{weightLabel}</span>
            <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
              {showStepper ? (
                <div
                  className="h-8 min-w-[68px] flex items-center justify-between rounded-lg text-white shadow-sm px-0.5"
                  style={{ backgroundColor: addColor }}
                >
                  <button onClick={handleDecrement} className="w-7 h-full flex items-center justify-center rounded-md">
                    <Minus size={14} strokeWidth={2.5} />
                  </button>
                  <span className="font-bold text-[13px]">{quantity}</span>
                  <button onClick={handleIncrement} className="w-7 h-full flex items-center justify-center rounded-md">
                    <Plus size={14} strokeWidth={2.5} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={onAdd}
                  className="min-w-[68px] px-3 rounded-lg border bg-white shadow-sm flex flex-col items-center justify-center active:scale-95 transition-all"
                  style={{ borderColor: addColor, color: addColor, height: hasOptions ? 40 : 32 }}
                  title="Add to Cart"
                >
                  <span className="text-[13px] font-extrabold leading-none tracking-wide">ADD</span>
                  {hasOptions && (
                    <span className="text-[9px] font-semibold text-slate-500 leading-none mt-0.5">
                      {variantsList.length} options
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Selling price (bold) */}
          <div className="mt-1.5 flex items-baseline gap-1.5 flex-wrap">
            <span className="font-extrabold text-slate-900 text-[15px] leading-none">₹{cardPrice}</span>
            {cardMrp > cardPrice && (
              <span className="text-[11px] text-slate-400 line-through font-semibold leading-none">₹{cardMrp}</span>
            )}
          </div>

          {/* Discount: between price/MRP and name (image stays clear) */}
          {cardBadge && (
            <span className="mt-1 self-start inline-flex items-center bg-[#FF8200] text-white font-black text-[10px] sm:text-[11px] px-1.5 py-0.5 rounded-md tracking-tight leading-none select-none">
              {cardBadge}
            </span>
          )}

          {/* Name: up to 3 lines, small bold */}
          <h4 className="mt-1 font-bold text-slate-800 text-[11.5px] sm:text-[12px] leading-snug line-clamp-3">
            {product.name}
          </h4>

          {/* Delivery time from seller distance */}
          {deliveryMinutes != null && (
            <div className="mt-auto pt-1.5 flex items-center gap-1 text-[11px] font-bold text-emerald-700">
              <Clock size={11} className="stroke-[2.5]" />
              {deliveryMinutes} min
            </div>
          )}
        </div>
      );
    }

    return (
      <div
        className={cn(
          "group relative flex flex-col justify-between bg-white rounded-2xl p-2.5 sm:p-3 border border-slate-100 shadow-2xs hover:shadow-md transition-all duration-300 cursor-pointer",
          layout === "list" ? "flex-row items-center gap-2.5 py-2 px-2.5" : "h-full",
          className
        )}
        onClick={handleProductClick}
      >
        {/* Wishlist Heart Button (Now at card level to allow overflow) */}
        <button
          onClick={toggleWishlist}
          className="absolute top-2.5 right-2.5 sm:top-3 sm:right-3 z-20 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/90 backdrop-blur-md shadow-2xs flex items-center justify-center hover:bg-white hover:scale-105 active:scale-90 transition-all"
          title="Wishlist"
        >
          <ParticleBurst isActive={showHeartPopup} />
          <motion.div
            whileTap={{ scale: 0.8 }}
            animate={isWishlisted ? { scale: [1, 1.35, 1] } : {}}
            transition={{ type: "spring", stiffness: 400, damping: 10 }}
            className="relative z-10"
          >
            <Heart
              size={15}
              className={cn(
                isWishlisted ? "text-red-500 fill-current" : "text-slate-400"
              )}
            />
          </motion.div>
        </button>

        <AnimatePresence>
          {showHeartPopup && (
            <motion.div
              initial={{ scale: 0.5, opacity: 1, y: 0 }}
              animate={{ scale: 2.5, opacity: 0, y: -65 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.9, ease: "easeOut" }}
              className="absolute top-2.5 right-2.5 sm:top-3 sm:right-3 z-50 pointer-events-none text-red-500"
            >
              <Heart size={20} fill="currentColor" />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top Image Section */}
        <div className={cn("relative w-full overflow-hidden flex items-center justify-center p-0.5", layout === "list" ? "w-[90px] h-[90px] shrink-0" : "aspect-square")}>
          {/* Discount Badge (Top-Left Orange Speech Bubble) */}
          {discountText && (
            <div className="absolute top-0 left-0 z-10 bg-[#FF8200] text-white font-black text-[9.5px] px-2.5 py-1 rounded-[10px_10px_10px_0px] shadow-3xs tracking-tight leading-none select-none">
              {discountText}
            </div>
          )}

          {/* Product Image */}
          <img
            ref={imageRef}
            src={applyCloudinaryTransform(product.mainImage || (product.variants?.[0]?.images?.[0]) || product.image || "")}
            alt={product.name}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            className="w-full h-full object-contain mix-blend-multiply group-hover:scale-105 transition-transform duration-500"
          />
        </div>

        {/* Content Box */}
        <div className={cn("flex flex-col flex-1 mt-1.5", layout === "list" && "mt-0")}>
          {/* Title & Weight */}
          <div>
            <h4 className="font-bold text-slate-800 text-xs sm:text-sm leading-snug line-clamp-2 group-hover:text-slate-900 transition-colors">
              {product.name}
            </h4>
            <div className="flex items-center gap-1.5 mt-0.5">
              <p className="text-[11px] font-semibold text-slate-400">
                {defaultVariant?.name || product.weight || "1 unit"}
              </p>
              {Array.isArray(product?.variants) && product.variants.length > 1 && (
                <span className="text-[9px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded-full font-bold">
                  +{product.variants.length - 1} {product.variants.length - 1 === 1 ? 'variant' : 'variants'}
                </span>
              )}
            </div>
            {/* Seller Name */}
            {product.sellerId?.shopName && (
              <div className="flex items-center gap-1 mt-1 text-[10px] text-slate-500 font-medium line-clamp-1">
                <Store size={10} className="shrink-0" /> <span className="truncate">{product.sellerId.shopName}</span>
              </div>
            )}
          </div>

          {/* Bottom Price Row & Plus/Quantity Selector */}
          <div className="flex flex-wrap items-end justify-between gap-x-1 gap-y-1.5 mt-1.5 pt-0.5">
            <div className="flex flex-col text-left justify-center shrink-0">
              <span className="font-black text-slate-900 text-[13px] sm:text-[15px] tracking-tight leading-none">
                ₹{product.price}
              </span>
              {product.originalPrice > product.price && (
                <span className="text-[10px] text-slate-400 line-through font-semibold mt-0.5 leading-none">
                  ₹{product.originalPrice}
                </span>
              )}
            </div>

            {/* ADD / Quantity Selector Button */}
            <div className="shrink-0 ml-auto">
              {quantity > 0 ? (
                <div 
                  className="h-8 min-w-[68px] flex items-center justify-between rounded-sm bg-[#FF8200] text-white shadow-sm"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                >
                  <button 
                    onClick={handleDecrement} 
                    className="w-7 h-full flex items-center justify-center active:bg-orange-600 rounded-l-sm transition-colors"
                  >
                    <Minus size={15} strokeWidth={2.5} />
                  </button>
                  <span className="font-bold text-[13px]">
                    {quantity}
                  </span>
                  <button 
                    onClick={handleIncrement} 
                    className="w-7 h-full flex items-center justify-center active:bg-orange-600 rounded-r-sm transition-colors"
                  >
                    <Plus size={15} strokeWidth={2.5} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleAddToCart}
                  className="h-8 min-w-[68px] px-4 rounded-sm border border-[#FF8200] bg-transparent text-[#FF8200] flex items-center justify-center font-bold text-[13px] uppercase active:scale-95 transition-all hover:bg-orange-50"
                  title="Add to Cart"
                >
                  ADD
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
}

const ProductCard = React.memo(ProductCardComponent);

export default ProductCard;
