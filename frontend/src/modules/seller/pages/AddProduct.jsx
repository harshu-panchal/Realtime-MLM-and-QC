import React, { useState, useMemo, useEffect } from "react";
import Button from "@shared/components/ui/Button";
import Badge from "@shared/components/ui/Badge";
import {
  HiOutlineArrowLeft,
  HiOutlineCube,
  HiOutlineTag,
  HiOutlineCurrencyDollar,
  HiOutlineSwatch,
  HiOutlineFolderOpen,
  HiOutlinePhoto,
  HiOutlineScale,
  HiOutlineArrowPath,
  HiOutlineTrash,
  HiOutlinePlus,
  HiOutlineSquaresPlus,
  HiOutlineSparkles,
  HiOutlineChevronDown,
  HiOutlineXMark,
} from "react-icons/hi2";
import { HiOutlinePhotograph } from "react-icons/hi";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { sellerApi } from "../services/sellerApi";
import { useAuth } from "@core/context/AuthContext";

export const PRESET_HIGHLIGHT_ICONS = [
  { id: "leaf", emoji: "🌿", name: "Natural / Organic" },
  { id: "avocado", emoji: "🥑", name: "Farm Fresh" },
  { id: "zap", emoji: "⚡", name: "High Protein" },
  { id: "sprout", emoji: "🌱", name: "Source of Fiber" },
  { id: "shield", emoji: "🛡️", name: "Quality / Certified" },
  { id: "heart", emoji: "❤️", name: "Healthy / Low Fat" },
  { id: "star", emoji: "⭐", name: "Premium Quality" },
  { id: "truck", emoji: "🚚", name: "Fast Express Delivery" },
  { id: "wheat", emoji: "🌾", name: "Whole Grain / Pure" },
  { id: "sugarfree", emoji: "🍬", name: "Sugar Free" },
  { id: "sun", emoji: "☀️", name: "Sun Dried" },
  { id: "smile", emoji: "😊", name: "Chemical Free" },
];

// ---- Shared presentational helpers (used by Add Product page and Edit Product modal) ----
export const productInputCls =
  "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 outline-none transition-all placeholder:text-slate-400 placeholder:font-medium focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/10 disabled:opacity-50 disabled:cursor-not-allowed";

export const productLabelCls =
  "block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5";

export const ProductFormSection = ({ id, icon: Icon, title, subtitle, action, children }) => {
  const [open, setOpen] = useState(true);
  return (
    <section
      id={id}
      className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-24">
      <div
        className={cn(
          "flex items-center gap-3 px-4 sm:px-5 py-3.5",
          open && "border-b border-slate-100",
        )}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex flex-1 items-center gap-3 min-w-0 text-left">
          {Icon && (
            <span className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Icon className="h-5 w-5" />
            </span>
          )}
          <span className="min-w-0">
            <span className="block text-sm sm:text-base font-bold text-slate-900 truncate">
              {title}
            </span>
            {subtitle && (
              <span className="block text-[11px] sm:text-xs text-slate-500 font-medium truncate">
                {subtitle}
              </span>
            )}
          </span>
        </button>
        {action}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? "Collapse section" : "Expand section"}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 shrink-0">
          <HiOutlineChevronDown
            className={cn("h-5 w-5 transition-transform", open && "rotate-180")}
          />
        </button>
      </div>
      <div className={cn("p-4 sm:p-5", !open && "hidden")}>{children}</div>
    </section>
  );
};

export const ProductFormRow = ({ label, required, hint, alignTop, children }) => (
  <div
    className={cn(
      "grid grid-cols-1 sm:grid-cols-[200px_minmax(0,1fr)] gap-1.5 sm:gap-4 py-3 border-b border-slate-100 last:border-b-0",
      alignTop ? "sm:items-start" : "sm:items-center",
    )}>
    <label className={cn("text-xs sm:text-sm font-bold text-slate-700", alignTop && "sm:pt-2.5")}>
      {label}
      {required && <span className="text-rose-500 ml-0.5">*</span>}
      {hint && (
        <span className="block text-[10px] font-semibold text-slate-400 uppercase tracking-wider mt-0.5">
          {hint}
        </span>
      )}
    </label>
    <div className="min-w-0">{children}</div>
  </div>
);

const AddProduct = () => {
  const navigate = useNavigate();
  const [modalTab, setModalTab] = useState("general");
  const [isSaving, setIsSaving] = useState(false);
  const [variantImageFiles, setVariantImageFiles] = useState({});

  const makeSku = (name, index = 1) => {
    const prefix =
      String(name || "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 5) || "item";
    return `${prefix}-${String(index).padStart(3, "0")}`;
  };

  const isAutoSku = (sku, name, index = 1) =>
    String(sku || "").toLowerCase() === makeSku(name, index);

  const [formData, setFormData] = useState({
    name: "",
    slug: "",
    sku: "",
    description: "",
    price: "",
    salePrice: "",
    stock: "",
    lowStockAlert: 5,
    category: "",
    subcategory: "",
    header: "",
    status: "active",
    tags: "",
    weight: "",
    brand: "",
    shelfLife: "",
    countryOfOrigin: "",
    fssaiLicense: "",
    mainImage: null,
    galleryImages: [],
    highlights: [
      { icon: "leaf", label: "100% Natural" },
      { icon: "avocado", label: "Farm Fresh" },
      { icon: "zap", label: "High Protein" },
      { icon: "sprout", label: "Source of Fiber" },
    ],
    variants: [
      {
        id: Date.now(),
        name: "",
        price: "",
        salePrice: "",
        stock: "",
        sku: "",
      },
    ],
  });

  const [dbCategories, setDbCategories] = useState([]);
  const [isLoadingCats, setIsLoadingCats] = useState(true);

  useEffect(() => {
    setFormData((prev) => {
      if (!prev.name) return prev;

      const nextSku =
        !prev.sku || isAutoSku(prev.sku, prev.name, 1)
          ? makeSku(prev.name, 1)
          : prev.sku;

      const nextVariants = prev.variants.map((variant, idx) => {
        const variantIndex = idx + 1;
        const shouldAuto =
          !variant.sku || isAutoSku(variant.sku, prev.name, variantIndex);
        return shouldAuto
          ? { ...variant, sku: makeSku(prev.name, variantIndex) }
          : variant;
      });

      const changed =
        nextSku !== prev.sku ||
        nextVariants.some((variant, idx) => variant !== prev.variants[idx]);

      return changed ? { ...prev, sku: nextSku, variants: nextVariants } : prev;
    });
  }, [formData.name]);

  React.useEffect(() => {
    const fetchCats = async () => {
      try {
        const res = await sellerApi.getCategoryTree();
        if (res.data.success) {
          setDbCategories(res.data.results || res.data.result || []);
        }
      } catch (error) {
        toast.error("Failed to load categories");
      } finally {
        setIsLoadingCats(false);
      }
    };
    fetchCats();
  }, []);

  const { user: authUser } = useAuth();
  // Seller registered with a header category: only that header (and its categories / subcategories).
  const sellerHeaderId = authUser?.headerCategory?._id || authUser?.headerCategory || null;
  const categories = sellerHeaderId
    ? dbCategories.filter((h) => String(h._id || h.id) === String(sellerHeaderId))
    : dbCategories;

  const handleSave = async () => {
    // Validate required fields
    if (!formData.name) {
      toast.error("Please fill in the Product Title");
      return;
    }

    // Validate category: Main Group (header) is required, category and subcategory are optional or can be selected if available
    if (!formData.header) {
      toast.error("Please select at least the Main Category Group");
      return;
    }

    const firstVariant = formData.variants[0] || {};
    if (!firstVariant.price || !firstVariant.stock) {
      toast.error("Main variant must have price and stock");
      return;
    }

    // Validate variants price vs salePrice
    const invalidVariant = formData.variants.find((v) => v.salePrice && Number(v.salePrice) > Number(v.price));
    if (invalidVariant) {
      toast.error(`Sale Price cannot be greater than Price for variant: ${invalidVariant.name || 'Main Variant'}`);
      return;
    }
    setIsSaving(true);
    try {
      const data = new FormData();

      // Basic fields
      data.append("name", formData.name);
      data.append("slug", formData.slug);
      data.append("sku", formData.sku);
      data.append("description", formData.description);
      data.append("tags", formData.tags);
      data.append("weight", formData.weight);
      data.append("brand", formData.brand);
      data.append("shelfLife", formData.shelfLife);
      data.append("countryOfOrigin", formData.countryOfOrigin);
      data.append("fssaiLicense", formData.fssaiLicense);
      data.append("status", formData.status);

      // Map top-level price/stock from first variant for indexing/listing
      data.append("price", firstVariant.price);
      data.append("salePrice", firstVariant.salePrice || 0);
      data.append("stock", firstVariant.stock);

      // Category IDs
      data.append("headerId", formData.header);
      data.append("categoryId", formData.category);
      data.append("subcategoryId", formData.subcategory);

      // Images (now handled via variants)


      // Variants
      data.append("variants", JSON.stringify(formData.variants));

      // Append variant image files
      Object.keys(variantImageFiles).forEach((vIndex) => {
        const filesArray = variantImageFiles[vIndex];
        if (Array.isArray(filesArray)) {
           filesArray.forEach((file, imgIndex) => {
              if (file) {
                 data.append(`variantImage_${vIndex}_${imgIndex}`, file);
              }
           });
        } else if (filesArray instanceof File || (filesArray && typeof filesArray === 'object' && filesArray.name)) {
           data.append(`variantImage_${vIndex}_0`, filesArray);
        }
      });

      // Highlights
      data.append("highlights", JSON.stringify(formData.highlights || []));

      const response = await sellerApi.createProduct(data);
      const approvalStatus = response?.data?.result?.approvalStatus;
      if (approvalStatus === "pending") {
        toast.success("Product submitted for admin approval");
      } else {
        toast.success(response?.data?.message || "Product saved successfully!");
      }
      navigate("/seller/products");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to save product");
    } finally {
      setIsSaving(false);
    }
  };

  const handleImageUpload = (e, type) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const reader = new FileReader();
      reader.onloadend = () => {
        if (type === "main") {
          setFormData({
            ...formData,
            mainImage: reader.result,
            mainImageFile: file
          });
        } else {
          setFormData({
            ...formData,
            galleryImages: [...formData.galleryImages, reader.result],
            galleryFiles: [...(formData.galleryFiles || []), file]
          });
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const scrollToSection = (tabId, sectionId) => {
    setModalTab(tabId);
    const el = document.getElementById(sectionId);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4 sm:space-y-5">
      {/* Back */}
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-primary transition-colors">
        <HiOutlineArrowLeft className="h-5 w-5" />
        Back to Products
      </button>

      {/* Title + Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-3">
          <span className="h-10 w-10 rounded-xl bg-primary text-white flex items-center justify-center shrink-0">
            <HiOutlineCube className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">Add Product</h1>
            <p className="text-xs text-slate-500 font-medium truncate">
              Fill product details, variants and highlights
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
          {[
            { id: "general", label: "General Info", icon: HiOutlineTag, section: "product-section-general" },
            { id: "highlights", label: "Highlights", icon: HiOutlineSparkles, section: "product-section-highlights" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => scrollToSection(tab.id, tab.section)}
              className={cn(
                "flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-all",
                modalTab === tab.id
                  ? "bg-white text-primary shadow-sm"
                  : "text-slate-600 hover:text-slate-900",
              )}>
              <tab.icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Product Status */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-slate-900">Product Status</p>
          <p className="text-[11px] sm:text-xs text-slate-500 font-medium">
            Published products are visible to customers
          </p>
        </div>
        <select
          value={formData.status}
          onChange={(e) =>
            setFormData({ ...formData, status: e.target.value })
          }
          className={cn(
            "w-full sm:w-48 px-3.5 py-2.5 rounded-xl text-sm font-bold outline-none cursor-pointer border transition-all focus:ring-2 focus:ring-primary/10",
            formData.status === "active"
              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
              : "bg-amber-50 border-amber-200 text-amber-700",
          )}>
          <option value="active">PUBLISHED</option>
          <option value="inactive">DRAFT</option>
        </select>
      </div>

      {/* Groups & General Info */}
      <ProductFormSection
        id="product-section-general"
        icon={HiOutlineFolderOpen}
        title="Groups & General Info"
        subtitle="Category groups and basic product details">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 pb-4 mb-1 border-b border-slate-100">
          <div className="min-w-0">
            <label className={productLabelCls}>
              Main Group <span className="text-rose-500">*</span>
            </label>
            <select
              value={formData.header}
              onChange={(e) =>
                setFormData({ ...formData, header: e.target.value, category: "", subcategory: "" })
              }
              className={cn(productInputCls, "cursor-pointer")}>
              <option value="">Select Main Group</option>
              {categories.map((h) => (
                <option key={h._id || h.id} value={h._id || h.id}>
                  {h.name}{h.businessType === "quick_commerce" ? " (Quick Commerce)" : h.businessType === "ecommerce" ? " (E-Commerce)" : h.businessType === "both" ? " (Quick + E-Commerce)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0">
            <label className={productLabelCls}>
              Category <span className="text-slate-400 font-medium normal-case">(Optional)</span>
            </label>
            <select
              value={formData.category}
              onChange={(e) =>
                setFormData({ ...formData, category: e.target.value, subcategory: "" })
              }
              disabled={!formData.header}
              className={cn(productInputCls, "cursor-pointer")}>
              <option value="">Select Category (Optional)</option>
              {categories
                .find((h) => (h._id || h.id) === formData.header)
                ?.children?.map((c) => (
                  <option key={c._id || c.id} value={c._id || c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="min-w-0">
            <label className={productLabelCls}>
              Sub-Category <span className="text-slate-400 font-medium normal-case">(Optional)</span>
            </label>
            <select
              value={formData.subcategory}
              onChange={(e) =>
                setFormData({ ...formData, subcategory: e.target.value })
              }
              disabled={!formData.category}
              className={cn(productInputCls, "cursor-pointer")}>
              <option value="">Select Sub-Category (Optional)</option>
              {categories
                .find((h) => (h._id || h.id) === formData.header)
                ?.children?.find((c) => (c._id || c.id) === formData.category)
                ?.children?.map((sc) => (
                  <option key={sc._id || sc.id} value={sc._id || sc.id}>
                    {sc.name}
                  </option>
                ))}
            </select>
          </div>
        </div>

        <ProductFormRow label="Product Title" required>
          <input
            value={formData.name}
            onChange={(e) => {
              const nextName = e.target.value;
              setFormData((prev) => ({
                ...prev,
                name: nextName,
                sku:
                  !prev.sku || isAutoSku(prev.sku, prev.name, 1)
                    ? makeSku(nextName, 1)
                    : prev.sku,
                variants: prev.variants.map((variant, idx) => {
                  const variantIndex = idx + 1;
                  const shouldAuto =
                    !variant.sku ||
                    isAutoSku(variant.sku, prev.name, variantIndex);
                  return shouldAuto
                    ? { ...variant, sku: makeSku(nextName, variantIndex) }
                    : variant;
                }),
              }));
            }}
            className={productInputCls}
            placeholder="e.g. Premium Basmati Rice"
          />
        </ProductFormRow>
        <ProductFormRow label="Brand Name">
          <input
            value={formData.brand}
            onChange={(e) =>
              setFormData({ ...formData, brand: e.target.value })
            }
            className={productInputCls}
            placeholder="e.g. Amul"
          />
        </ProductFormRow>
        <ProductFormRow label="About This Item" alignTop>
          <textarea
            value={formData.description}
            onChange={(e) =>
              setFormData({ ...formData, description: e.target.value })
            }
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            className={cn(productInputCls, "min-h-[130px] max-h-[260px] resize-none overflow-y-auto custom-scrollbar")}
            placeholder="Describe the item here..."
          />
        </ProductFormRow>
        <ProductFormRow label="Product Code" hint="Auto-generated">
          <input
            value={formData.sku}
            onChange={(e) =>
              setFormData({ ...formData, sku: e.target.value })
            }
            className={cn(productInputCls, "font-mono font-bold")}
            placeholder="AUTO-GENERATED"
          />
        </ProductFormRow>
        <ProductFormRow label="Shelf Life">
          <input
            value={formData.shelfLife}
            onChange={(e) => setFormData({ ...formData, shelfLife: e.target.value })}
            className={productInputCls}
            placeholder="e.g. 3 Days, 6 Months"
          />
        </ProductFormRow>
        <ProductFormRow label="Country of Origin">
          <input
            value={formData.countryOfOrigin}
            onChange={(e) => setFormData({ ...formData, countryOfOrigin: e.target.value })}
            className={productInputCls}
            placeholder="e.g. India"
          />
        </ProductFormRow>
        <ProductFormRow label="FSSAI License">
          <input
            value={formData.fssaiLicense}
            onChange={(e) => setFormData({ ...formData, fssaiLicense: e.target.value })}
            className={productInputCls}
            placeholder="e.g. 100123..."
          />
        </ProductFormRow>
      </ProductFormSection>

      {/* Item Variants */}
      <ProductFormSection
        id="product-section-variants"
        icon={HiOutlineSwatch}
        title="Item Variants"
        subtitle="Add different sizes, colors or weights."
        action={
          <button
            type="button"
            onClick={() =>
              setFormData((prev) => ({
                ...prev,
                variants: [
                  ...prev.variants,
                  {
                    id: Date.now(),
                    name: "",
                    price: "",
                    salePrice: "",
                    stock: "",
                    sku: makeSku(prev.name, prev.variants.length + 1),
                  },
                ],
              }))
            }
            className="flex items-center gap-1.5 px-3 py-2 bg-primary text-white rounded-xl text-[10px] sm:text-xs font-bold hover:opacity-90 transition-all shrink-0">
            <HiOutlinePlus className="h-4 w-4" />
            <span>ADD VARIANT</span>
          </button>
        }>
        <div className="space-y-4">
          {(formData.variants || []).map((variant, index) => (
            <div key={variant.id} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                  <span className="h-6 w-6 rounded-lg bg-primary/10 text-primary flex items-center justify-center text-[11px]">
                    {index + 1}
                  </span>
                  Variant #{index + 1}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (formData.variants.length > 1) {
                      setFormData((prev) => {
                        const remaining = prev.variants
                          .map((variant, idx) => ({ variant, oldIndex: idx + 1 }))
                          .filter((item) => item.oldIndex !== index + 1)
                          .map((item, newIdx) => {
                            const shouldAuto =
                              !item.variant.sku ||
                              isAutoSku(item.variant.sku, prev.name, item.oldIndex);
                            return {
                              ...item.variant,
                              sku: shouldAuto ? makeSku(prev.name, newIdx + 1) : item.variant.sku,
                            };
                          });

                        const newFiles = { ...variantImageFiles };
                        delete newFiles[index];

                        // Re-index variant images
                        const reindexedFiles = {};
                        Object.keys(newFiles).forEach(key => {
                           const numKey = Number(key);
                           if (numKey > index) {
                              reindexedFiles[numKey - 1] = newFiles[key];
                           } else {
                              reindexedFiles[numKey] = newFiles[key];
                           }
                        });
                        setVariantImageFiles(reindexedFiles);

                        return { ...prev, variants: remaining };
                      });
                    }
                  }}
                  className={`p-2 rounded-xl text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors ${formData.variants.length === 1 ? "opacity-50 cursor-not-allowed" : ""
                    }`}>
                  <HiOutlineTrash className="h-5 w-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="col-span-2 md:col-span-1 min-w-0">
                  <label className={productLabelCls}>
                    Variant Name
                  </label>
                  <input
                    value={variant.name}
                    onChange={(e) => {
                      setFormData((prev) => {
                        const newVariants = [...prev.variants];
                        newVariants[index].name = e.target.value;
                        return {
                          ...prev,
                          variants: newVariants,
                        };
                      });
                    }}
                    placeholder="e.g. 1kg, 1 pack, 1 liter..."
                    className={cn(productInputCls, "bg-white")}
                  />
                </div>
                <div className="min-w-0">
                  <label className={productLabelCls}>
                    Price <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E'].includes(e.key)) {
                        e.preventDefault();
                      }
                    }}
                    value={variant.price}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val !== '' && Number(val) < 0) return;

                      if (val !== '' && variant.salePrice && Number(val) < Number(variant.salePrice)) {
                        toast.error("Regular price cannot be less than sale price");
                        return;
                      }

                      const newVariants = [...formData.variants];
                      newVariants[index].price = val;
                      setFormData({ ...formData, variants: newVariants });
                    }}
                    placeholder="500"
                    className={cn(productInputCls, "bg-white font-bold")}
                  />
                </div>
                <div className="min-w-0">
                  <label className={cn(productLabelCls, "text-brand-600")}>
                    Sale
                  </label>
                  <input
                    type="number"
                    min="0"
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E'].includes(e.key)) {
                        e.preventDefault();
                      }
                    }}
                    value={variant.salePrice}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val !== '' && Number(val) < 0) return;

                      if (val !== '' && variant.price && Number(val) > Number(variant.price)) {
                        toast.error("Sale price cannot be greater than regular price");
                        return;
                      }

                      const newVariants = [...formData.variants];
                      newVariants[index].salePrice = val;
                      setFormData({ ...formData, variants: newVariants });
                    }}
                    placeholder="450"
                    className={cn(productInputCls, "bg-brand-50 border-brand-100 text-brand-700 font-bold")}
                  />
                </div>
                <div className="min-w-0">
                  <label className={productLabelCls}>
                    Stock <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E'].includes(e.key)) {
                        e.preventDefault();
                      }
                    }}
                    value={variant.stock}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val !== '' && Number(val) < 0) return;
                      const newVariants = [...formData.variants];
                      newVariants[index].stock = val;
                      setFormData({ ...formData, variants: newVariants });
                    }}
                    placeholder="10"
                    className={cn(productInputCls, "bg-white font-bold")}
                  />
                </div>
                <div className="min-w-0">
                  <label className={productLabelCls}>
                    Product Code
                  </label>
                  <input
                    value={variant.sku}
                    onChange={(e) => {
                      const newVariants = [...formData.variants];
                      newVariants[index].sku = e.target.value;
                      setFormData({ ...formData, variants: newVariants });
                    }}
                    placeholder={makeSku(formData.name, index + 1)}
                    className={cn(productInputCls, "bg-white font-mono font-bold")}
                  />
                </div>
              </div>

              {/* Variant Images Row */}
              <div className="mt-4 pt-3 border-t border-slate-200">
                <label className={productLabelCls}>Variant Images (Max 5)</label>
                <div className="flex gap-3 w-full overflow-x-auto pb-1 custom-scrollbar">
                  {[0, 1, 2, 3, 4].map(imgIdx => (
                    <div key={imgIdx} className="relative h-16 w-16 sm:h-20 sm:w-20 shrink-0 rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-primary hover:bg-primary/5 overflow-hidden cursor-pointer flex items-center justify-center transition-colors">
                      {variantImageFiles[index]?.[imgIdx] ? (
                          <img src={URL.createObjectURL(variantImageFiles[index][imgIdx])} alt="" className="h-full w-full object-cover" />
                      ) : variant.images?.[imgIdx] ? (
                          <img src={variant.images[imgIdx]} alt="" className="h-full w-full object-cover" />
                      ) : (
                          <span className="flex flex-col items-center gap-0.5 text-slate-400">
                            <HiOutlinePlus className="h-5 w-5" />
                            <span className="text-[9px] font-bold uppercase">Add</span>
                          </span>
                      )}
                      <input
                          type="file"
                          accept="image/*"
                          className="absolute inset-0 opacity-0 cursor-pointer"
                          onClick={e => { e.target.value = ""; }}
                          onChange={e => {
                              if (e.target.files?.[0]) {
                                  const newFiles = [...(variantImageFiles[index] || [])];
                                  newFiles[imgIdx] = e.target.files[0];
                                  setVariantImageFiles({ ...variantImageFiles, [index]: newFiles });
                              }
                          }}
                      />
                      {(variantImageFiles[index]?.[imgIdx] || variant.images?.[imgIdx]) && (
                        <button
                          type="button"
                          aria-label="Remove image"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (variantImageFiles[index]?.[imgIdx]) {
                              const newFiles = [...(variantImageFiles[index] || [])];
                              newFiles[imgIdx] = null;
                              setVariantImageFiles({ ...variantImageFiles, [index]: newFiles });
                            } else {
                              setFormData((prev) => ({
                                ...prev,
                                variants: prev.variants.map((item, vIdx) => {
                                  if (vIdx !== index) return item;
                                  const removedUrl = item.images?.[imgIdx];
                                  return {
                                    ...item,
                                    images: (item.images || []).filter((_, k) => k !== imgIdx),
                                    ...(item.image && item.image === removedUrl ? { image: "" } : {}),
                                  };
                                }),
                              }));
                            }
                          }}
                          className="absolute top-1 right-1 z-10 h-5 w-5 rounded-full bg-rose-500 text-white flex items-center justify-center shadow hover:bg-rose-600 transition-colors">
                          <HiOutlineXMark className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </ProductFormSection>

      {/* Highlights */}
      <ProductFormSection
        id="product-section-highlights"
        icon={HiOutlineSparkles}
        title="Highlights"
        subtitle="Product Highlight Badges (4 Slots)">
        <p className="text-xs text-slate-500 font-medium mb-3">
          Select icons and enter custom text labels to display product highlights on the product page.
        </p>
        <div className="space-y-3">
          {[0, 1, 2, 3].map((slotIdx) => {
            const currentHighlight = formData.highlights?.[slotIdx] || { icon: "leaf", label: "" };
            return (
              <div
                key={slotIdx}
                className="grid grid-cols-1 md:grid-cols-[170px_minmax(0,1fr)_minmax(0,1fr)] gap-2.5 md:gap-3 md:items-center p-3 rounded-2xl border border-slate-200 bg-slate-50/60">
                <div className="flex items-center gap-2.5">
                  <span className="h-8 w-8 rounded-xl bg-primary text-white flex items-center justify-center text-xs font-bold shrink-0">
                    {slotIdx + 1}
                  </span>
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Highlight #{slotIdx + 1}
                  </span>
                </div>
                <select
                  value={currentHighlight.icon}
                  onChange={(e) => {
                    const nextHL = [...(formData.highlights || [])];
                    nextHL[slotIdx] = { ...currentHighlight, icon: e.target.value };
                    setFormData({ ...formData, highlights: nextHL });
                  }}
                  className={cn(productInputCls, "bg-white cursor-pointer")}>
                  {PRESET_HIGHLIGHT_ICONS.map((ic) => (
                    <option key={ic.id} value={ic.id}>
                      {ic.emoji} {ic.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={currentHighlight.label}
                  onChange={(e) => {
                    const nextHL = [...(formData.highlights || [])];
                    nextHL[slotIdx] = { ...currentHighlight, label: e.target.value };
                    setFormData({ ...formData, highlights: nextHL });
                  }}
                  placeholder="e.g. 100% Natural"
                  className={cn(productInputCls, "bg-white")}
                />
              </div>
            );
          })}
        </div>
      </ProductFormSection>

      {/* Sticky Actions */}
      <div
        className="sticky bottom-0 z-20 -mx-4 md:mx-0 px-4 md:px-5 pt-3 bg-white/95 backdrop-blur border-t md:border border-slate-200 md:rounded-2xl shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
        style={{ paddingBottom: "calc(0.75rem + var(--app-safe-bottom, 0px))" }}>
        <div className="flex items-center justify-end gap-3">
          <Button variant="outline" onClick={() => navigate(-1)} className="flex-1 sm:flex-none">
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={isSaving}
            className="flex-1 sm:flex-none sm:min-w-[160px]">
            {isSaving ? (
              <>
                <HiOutlineArrowPath className="mr-2 h-5 w-5 animate-spin" />
                Publishing...
              </>
            ) : (
              "Save & Publish"
            )}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default AddProduct;
