import React, { useState, useMemo, useRef, useEffect } from "react";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import {
  HiOutlinePlus,
  HiOutlineCube,
  HiOutlineMagnifyingGlass,
  HiOutlineFunnel,
  HiOutlineTrash,
  HiOutlinePencilSquare,
  HiOutlineEye,
  HiOutlinePhoto,
  HiOutlineArchiveBox,
  HiOutlineTag,
  HiOutlineScale,
  HiOutlineArrowPath,
  HiOutlineXMark,
  HiOutlineChevronRight,
  HiOutlineCheckCircle,
  HiOutlineExclamationCircle,
  HiOutlineFolderOpen,
  HiOutlineSwatch,
  HiOutlineSquaresPlus,
  HiOutlineSparkles,
  HiOutlineXCircle,
} from "react-icons/hi2";
import { HiOutlinePhotograph } from "react-icons/hi";
import {
  PRESET_HIGHLIGHT_ICONS,
  ProductFormSection,
  ProductFormRow,
  productInputCls,
  productLabelCls,
} from "./AddProduct";
import Modal from "@shared/components/ui/Modal";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate, useSearchParams } from "react-router-dom";
import { sellerApi } from "../services/sellerApi";
import { useAuth } from "@core/context/AuthContext";
import { toast } from "sonner";
import Pagination from "@shared/components/ui/Pagination";

const ProductManagement = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const qFromUrl = searchParams.get("q") || "";

  const [products, setProducts] = useState([]);
  const [dbCategories, setDbCategories] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [summaryStats, setSummaryStats] = useState(null);

  const fetchProducts = async (requestedPage = 1) => {
    setIsLoading(true);
    try {
      const res = await sellerApi.getProducts({
        page: requestedPage,
        limit: pageSize,
        sort: sortBy,
        approvalStatus: filterApproval,
      });
      if (res.data.success) {
        // Backend returns handleResponse(..., { items, page, limit, total, totalPages })
        const payload = res.data.result || {};
        const rawProducts = Array.isArray(payload.items)
          ? payload.items
          : (res.data.results || []);
        const safe = Array.isArray(rawProducts) ? rawProducts : [];
        setProducts(safe);
        if (typeof payload.total === "number") {
          setTotal(payload.total);
        } else {
          setTotal(safe.length);
        }
        if (payload.summary && typeof payload.summary === "object") {
          setSummaryStats({
            total: Number(payload.summary.total) || 0,
            active: Number(payload.summary.active) || 0,
            lowStock: Number(payload.summary.lowStock) || 0,
            outOfStock: Number(payload.summary.outOfStock) || 0,
          });
        } else {
          setSummaryStats(null);
        }
        if (typeof payload.page === "number") {
          setPage(payload.page);
        } else {
          setPage(requestedPage);
        }
      }
    } catch (error) {
      toast.error("Failed to fetch products");
    } finally {
      setIsLoading(false);
    }
  };

  const fetchCategories = async () => {
    try {
      const res = await sellerApi.getCategoryTree();
      if (res.data.success) {
        setDbCategories(res.data.results || res.data.result || []);
      }
    } catch (error) {
      // fail silently
    }
  };

  React.useEffect(() => {
    fetchCategories();
  }, []);

  const { user: authUser } = useAuth();
  // Seller registered with a header category: only that header (and its categories / subcategories).
  const sellerHeaderId = authUser?.headerCategory?._id || authUser?.headerCategory || null;
  const categories = sellerHeaderId
    ? dbCategories.filter((h) => String(h._id || h.id) === String(sellerHeaderId))
    : dbCategories;

  const [searchTerm, setSearchTerm] = useState(qFromUrl);

  React.useEffect(() => {
    if (qFromUrl !== searchTerm) setSearchTerm(qFromUrl);
  }, [qFromUrl]);

  const [filterCategory, setFilterCategory] = useState("all");
  const [filterStatus, setFilterStatus] = useState("All");
  const [filterApproval, setFilterApproval] = useState("all"); // all | approved | pending | rejected
  const [sortBy, setSortBy] = useState("newest");
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterDropdownRef = useRef(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [viewingVariants, setViewingVariants] = useState(null);
  const [isVariantsViewModalOpen, setIsVariantsViewModalOpen] = useState(false);
  const [variantImageFiles, setVariantImageFiles] = useState({});
  const [editingItem, setEditingItem] = useState(null);
  const [modalTab, setModalTab] = useState("general");

  const makeSku = (name, index = 1) => {
    const prefix = String(name || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 5) || "item";
    return `${prefix}-${String(index).padStart(3, "0")}`;
  };

  const isAutoSku = (sku, name, index = 1) =>
    String(sku || "").toLowerCase() === makeSku(name, index);

  const displaySku = (product) =>
    product.sku ||
    (Array.isArray(product.variants) && product.variants.length > 0 && product.variants[0]?.sku) ||
    makeSku(product.name, 1);

  const resolveLowStockThreshold = (product) => {
    const parsed = Number(product?.lowStockAlert);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 5;
  };

  const handleModalScrollWheel = (event) => {
    const container = event.currentTarget;
    if (container.scrollHeight <= container.clientHeight) return;
    container.scrollTop += event.deltaY;
    event.preventDefault();
    event.stopPropagation();
  };

  React.useEffect(() => {
    if (!isProductModalOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isProductModalOpen]);

  // Close filter dropdown on outside click
  React.useEffect(() => {
    if (!isFilterOpen) return;
    const handleClickOutside = (event) => {
      if (
        filterDropdownRef.current &&
        !filterDropdownRef.current.contains(event.target)
      ) {
        setIsFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isFilterOpen]);

  React.useEffect(() => {
    fetchProducts(1);
  }, [searchTerm, filterCategory, filterStatus, filterApproval, sortBy, pageSize]);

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
    header: "",
    subcategory: "",
    status: "active",
    tags: "",
    weight: "",
    brand: "",
    shelfLife: "",
    countryOfOrigin: "",
    fssaiLicense: "",
    mainImage: null,
    galleryImages: [],
    variants: [
      { id: Date.now(), name: "", price: "", salePrice: "", stock: "", sku: "" },
    ],
  });

  const safeProducts = useMemo(
    () => (Array.isArray(products) ? products : []),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const min = priceMin ? Number(priceMin) : null;
    const max = priceMax ? Number(priceMax) : null;

    return safeProducts.filter((p) => {
      const variantSkus = Array.isArray(p.variants)
        ? p.variants
          .map((v) => (v?.sku || "").toString().toLowerCase())
          .filter(Boolean)
        : [];
      const skuCandidate =
        (p.sku || "").toString().toLowerCase() ||
        (variantSkus.length > 0 ? variantSkus[0] : "");

      const matchesSearch =
        !term ||
        p.name.toLowerCase().includes(term) ||
        (!!skuCandidate && skuCandidate.includes(term));
      const matchesCategory =
        filterCategory === "all" ||
        (p.categoryId?._id || p.categoryId) === filterCategory ||
        (p.headerId?._id || p.headerId) === filterCategory;

      let matchesStatus = filterStatus === "All";
      if (filterStatus === "Active") matchesStatus = p.status === "active";
      if (filterStatus === "Low Stock")
        matchesStatus = p.stock > 0 && p.stock <= resolveLowStockThreshold(p);
      if (filterStatus === "Out of Stock") matchesStatus = p.stock === 0;

      let matchesPrice = true;
      const effectivePrice = Number(p.salePrice ?? p.price ?? 0);
      if (min !== null && !Number.isNaN(min)) {
        matchesPrice = matchesPrice && effectivePrice >= min;
      }
      if (max !== null && !Number.isNaN(max)) {
        matchesPrice = matchesPrice && effectivePrice <= max;
      }

      const rawApproval = String(p.approvalStatus || "").trim().toLowerCase();
      const normalizedApproval = rawApproval || "approved"; // legacy products without moderation fields are treated as approved
      let matchesApproval = true;
      if (filterApproval !== "all") {
        matchesApproval = normalizedApproval === filterApproval;
      }

      return (
        matchesSearch &&
        matchesCategory &&
        matchesStatus &&
        matchesApproval &&
        matchesPrice
      );
    });
  }, [
    safeProducts,
    searchTerm,
    filterCategory,
    filterStatus,
    filterApproval,
    priceMin,
    priceMax,
  ]);

  const stats = useMemo(
    () => ({
      total:
        summaryStats?.total ??
        (typeof total === "number" ? total : safeProducts.length),
      lowStock:
        summaryStats?.lowStock ??
        safeProducts.filter((p) => p.stock > 0 && p.stock <= resolveLowStockThreshold(p)).length,
      outOfStock:
        summaryStats?.outOfStock ??
        safeProducts.filter((p) => p.stock === 0).length,
      active:
        summaryStats?.active ??
        safeProducts.filter((p) => p.status === "active").length,
    }),
    [safeProducts, summaryStats, total],
  );

  const ApprovalBadge = ({ approvalStatus }) => {
    const normalized = String(approvalStatus || "approved").toLowerCase();
    if (normalized === "pending") {
      return <Badge variant="warning" className="text-[10px] px-2 py-0.5">Pending Approval</Badge>;
    }
    if (normalized === "rejected") {
      return <Badge variant="error" className="text-[10px] px-2 py-0.5">Rejected</Badge>;
    }
    return <Badge variant="success" className="text-[10px] px-2 py-0.5">Approved</Badge>;
  };

  const handleSave = async () => {
    try {
      if (!formData.name || !formData.header) {
        toast.error("Please fill required fields (Product Name and Main Category Group)");
        return;
      }

      const firstVariant = formData.variants[0] || {};
      if (!firstVariant.price || !firstVariant.stock) {
        toast.error("Main variant must have price and stock");
        return;
      }

      const invalidVariant = formData.variants?.find((v) => v.salePrice && Number(v.salePrice) > Number(v.price));
      if (invalidVariant) {
        toast.error(`Sale Price cannot be greater than Price for variant: ${invalidVariant.name || 'Main Variant'}`);
        return;
      }

      const data = new FormData();
      data.append("name", formData.name);
      data.append("slug", formData.slug);
      data.append("sku", formData.sku);
      data.append("description", formData.description);
      
      // Map top-level price/stock from first variant
      data.append("price", firstVariant.price);
      data.append("salePrice", firstVariant.salePrice || 0);
      data.append("stock", firstVariant.stock);
      data.append("headerId", formData.header);
      data.append("categoryId", formData.category);
      data.append("subcategoryId", formData.subcategory);
      data.append("status", formData.status);
      data.append("brand", formData.brand);
      data.append("weight", formData.weight);
      data.append("tags", formData.tags);
      data.append("shelfLife", formData.shelfLife);
      data.append("countryOfOrigin", formData.countryOfOrigin);
      data.append("fssaiLicense", formData.fssaiLicense);
      data.append("variants", JSON.stringify(formData.variants));
      data.append("highlights", JSON.stringify(formData.highlights || []));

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

      if (editingItem) {
        const response = await sellerApi.updateProduct(editingItem._id || editingItem.id, data);
        const approvalStatus = response?.data?.result?.approvalStatus;
        if (approvalStatus === "pending") {
          toast.success("Product changes submitted for admin approval");
        } else {
          toast.success(response?.data?.message || "Product updated successfully");
        }
      } else {
        const response = await sellerApi.createProduct(data);
        const approvalStatus = response?.data?.result?.approvalStatus;
        if (approvalStatus === "pending") {
          toast.success("Product submitted for admin approval");
        } else {
          toast.success(response?.data?.message || "Product created successfully");
        }
      }

      setIsProductModalOpen(false);
      setEditingItem(null);
      fetchProducts();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to save product");
    }
  };

  const handleImageUpload = (e, type) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const reader = new FileReader();
      reader.onloadend = () => {
        if (type === "main") {
          setFormData({ ...formData, mainImage: reader.result, mainImageFile: file });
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

  const exportProducts = () => {
    console.log("Exporting products...");
    alert("Exporting " + safeProducts.length + " products as CSV (Simulation)");
  };

  const handleDeleteClick = (product) => {
    setItemToDelete(product);
    setIsDeleteModalOpen(true);
  };

  const confirmDelete = async () => {
    try {
      await sellerApi.deleteProduct(itemToDelete._id || itemToDelete.id);
      toast.success("Product deleted successfully");
      setIsDeleteModalOpen(false);
      setItemToDelete(null);
      fetchProducts();
    } catch (error) {
      toast.error("Failed to delete product");
    }
  };

  const openEditModal = (item = null) => {
    if (item) {
      setFormData({
        name: item.name || "",
        slug: item.slug || "",
        sku: item.sku || "",
        description: item.description || "",
        price: item.price || "",
        salePrice: item.salePrice || "",
        stock: item.stock || "",
        lowStockAlert: item.lowStockAlert || 5,
        header: item.headerId?._id || item.headerId || "",
        category: item.categoryId?._id || item.categoryId || "",
        subcategory: item.subcategoryId?._id || item.subcategoryId || "",
        status: item.status || "active",
        tags: Array.isArray(item.tags) ? item.tags.join(", ") : item.tags || "",
        weight: item.weight || "",
        brand: item.brand || "",
        shelfLife: item.shelfLife || "",
        countryOfOrigin: item.countryOfOrigin || "",
        fssaiLicense: item.fssaiLicense || "",
        mainImage: item.mainImage || null,
        galleryImages: item.galleryImages || [],
        highlights: (Array.isArray(item.highlights) && item.highlights.length > 0)
          ? item.highlights
          : [
              { icon: "leaf", label: "100% Natural" },
              { icon: "avocado", label: "Farm Fresh" },
              { icon: "zap", label: "High Protein" },
              { icon: "sprout", label: "Source of Fiber" },
            ],
        variants: (item.variants && item.variants.length > 0) ? item.variants.map(v => ({ ...v, id: v._id || Date.now() })) : [
          {
            id: Date.now(),
            name: "",
            price: item.price || "",
            salePrice: item.salePrice || "",
            stock: item.stock || "",
            sku: item.sku || "",
          },
        ],
      });
      setEditingItem(item);
    } else {
      setFormData({
        name: "",
        slug: "",
        sku: "",
        description: "",
        price: "",
        salePrice: "",
        stock: "",
        lowStockAlert: 5,
        category: "",
        header: "",
        status: "active",
        tags: "",
        weight: "",
        brand: "",
        mainImage: null,
        galleryImages: [],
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
      setEditingItem(null);
    }
    setModalTab("general");
    setIsProductModalOpen(true);
  };

  return (
    <div className="space-y-4 sm:space-y-6 pb-16">

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <span className="h-10 w-10 rounded-xl bg-white border border-slate-200 shadow-sm flex items-center justify-center text-slate-800 shrink-0">
            <HiOutlineCube className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 flex flex-wrap items-center gap-2">
              Product List
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold uppercase tracking-wider">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live
              </span>
            </h1>
            <p className="text-sm text-slate-600 font-medium mt-0.5">
              Track your items, prices, and how many are left in stock.
            </p>
          </div>
        </div>
        <button
          onClick={() => navigate("/seller/products/add")}
          className="w-full lg:w-auto flex items-center justify-center gap-2 bg-gradient-to-r from-sky-500 via-primary to-blue-600 text-white px-6 py-3 rounded-2xl text-sm sm:text-base font-bold shadow-lg shadow-sky-500/20 hover:opacity-95 transition-opacity">
          <HiOutlinePlus className="h-5 w-5" />
          Add New Product
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          {
            label: "All Items",
            val: stats.total,
            icon: HiOutlineCube,
            color: "text-sky-600",
            bg: "bg-sky-100",
            card: "from-sky-50 to-white border-sky-100",
            status: "All",
          },
          {
            label: "Active Items",
            val: stats.active,
            icon: HiOutlineCheckCircle,
            color: "text-emerald-600",
            bg: "bg-emerald-100",
            card: "from-emerald-50 to-white border-emerald-100",
            status: "Active",
          },
          {
            label: "Low Stock",
            val: stats.lowStock,
            icon: HiOutlineExclamationCircle,
            color: "text-amber-600",
            bg: "bg-amber-100",
            card: "from-amber-50 to-white border-amber-100",
            status: "Low Stock",
          },
          {
            label: "Out of Stock",
            val: stats.outOfStock,
            icon: HiOutlineXCircle,
            color: "text-rose-600",
            bg: "bg-rose-100",
            card: "from-rose-50 to-white border-rose-100",
            status: "Out of Stock",
          },
        ].map((stat, i) => (
          <div
            key={i}
            role="button"
            className={cn(
              "rounded-2xl border bg-gradient-to-br shadow-sm p-3 sm:p-4 relative overflow-hidden group cursor-pointer transition-all hover:shadow-md",
              stat.card,
              filterStatus === stat.status && "ring-2 ring-primary",
            )}
            onClick={() => setFilterStatus(stat.status)}
          >
            <div className="flex items-center gap-3">
              <div className={cn("h-10 w-10 sm:h-12 sm:w-12 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 duration-300 shrink-0", stat.bg, stat.color)}>
                <stat.icon className="h-5 w-5 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-slate-700 truncate">{stat.label}</p>
                <h4 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight">{stat.val}</h4>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Toolbox */}

      <div className="relative">
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-3 sm:p-4 space-y-3">
          <div className="relative group w-full">
            <HiOutlineMagnifyingGlass className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 group-focus-within:text-primary transition-all" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                const value = e.target.value;
                setSearchTerm(value);
                const next = new URLSearchParams(searchParams);
                if (value) next.set("q", value);
                else next.delete("q");
                setSearchParams(next);
              }}
              placeholder="Search by name, SKU or slug..."
              className="w-full pl-11 pr-4 py-3 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 placeholder:text-slate-500 placeholder:font-medium focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all outline-none"
            />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="w-full min-w-0 px-3 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none cursor-pointer"
            >
              <option value="all">All Categories</option>
              {categories.map((h) => (
                <optgroup key={h._id || h.id} label={h.name}>
                  <option value={h._id || h.id}>All {h.name}</option>
                  {(h.children || []).map((c) => (
                    <option key={c._id || c.id} value={c._id || c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <select
              value={filterApproval}
              onChange={(e) => setFilterApproval(e.target.value)}
              className="w-full min-w-0 px-3 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none cursor-pointer"
              aria-label="Filter by approval status"
              title="Approval"
            >
              <option value="all">All Approvals</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending</option>
              <option value="rejected">Rejected</option>
            </select>
            <button
              onClick={() => setIsFilterOpen((prev) => !prev)}
              className={cn(
                "w-full flex items-center justify-center gap-2 px-3 sm:px-4 py-2.5 border rounded-xl text-xs sm:text-sm font-bold transition-all",
                isFilterOpen
                  ? "bg-primary/10 border-primary text-primary"
                  : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              )}
            >
              <HiOutlineFunnel className="h-4 w-4" />
              <span>Filters</span>
            </button>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="w-full min-w-0 px-3 sm:px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none cursor-pointer"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name-asc">Name A-Z</option>
              <option value="name-desc">Name Z-A</option>
              <option value="price-asc">Price Low-High</option>
              <option value="price-desc">Price High-Low</option>
              <option value="stock-asc">Stock Low-High</option>
              <option value="stock-desc">Stock High-Low</option>
            </select>
          </div>
      </div>

      {isFilterOpen && (
        <div
          ref={filterDropdownRef}
          className="absolute z-50 right-0 top-full mt-2 w-full sm:w-72 rounded-2xl border border-slate-200 bg-white shadow-xl p-4 space-y-3"
        >
          <div>
            <p className="text-[11px] font-semibold text-slate-600 uppercase tracking-[0.18em] mb-1">
              Status
            </p>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 focus:ring-2 focus:ring-primary/10 outline-none bg-white"
            >
              <option value="All">All</option>
              <option value="Active">Active</option>
              <option value="Low Stock">Low Stock</option>
              <option value="Out of Stock">Out of Stock</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="text-[11px] font-semibold text-slate-600 uppercase tracking-[0.18em] mb-1">
                Min Price
              </p>
              <input
                type="number"
                value={priceMin}
                onChange={(e) => setPriceMin(e.target.value)}
                placeholder="e.g. 100"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 focus:ring-2 focus:ring-primary/10 outline-none bg-white"
              />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-slate-600 uppercase tracking-[0.18em] mb-1">
                Max Price
              </p>
              <input
                type="number"
                value={priceMax}
                onChange={(e) => setPriceMax(e.target.value)}
                placeholder="e.g. 1000"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 focus:ring-2 focus:ring-primary/10 outline-none bg-white"
              />
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => {
                setFilterCategory("all");
                setFilterStatus("All");
                setFilterApproval("all");
                setPriceMin("");
                setPriceMax("");
                setSearchTerm("");
                setSearchParams({});
              }}
              className="text-[11px] font-bold text-slate-600 hover:text-slate-700"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setIsFilterOpen(false)}
              className="px-3 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              Done
            </button>
          </div>
        </div>
      )}
      </div>


      {/* Product Table */}

      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead>
              <tr className="bg-sky-50 border-b border-slate-100">
                <th className="px-4 lg:px-6 py-3 text-left text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Product
                </th>
                <th className="px-4 lg:px-6 py-3 text-left text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Product Code
                </th>
                <th className="px-4 lg:px-6 py-3 text-left text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Header
                </th>
                <th className="px-4 lg:px-6 py-3 text-left text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Category
                </th>
                <th className="px-4 lg:px-6 py-3 text-left text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Subcategory
                </th>
                <th className="px-4 lg:px-6 py-3 text-center text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Variant
                </th>
                <th className="px-4 lg:px-6 py-3 text-center text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Approval
                </th>
                <th className="px-4 lg:px-6 py-3 text-right text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((p) => (
                <tr
                  key={p._id || p.id}
                  className="hover:bg-slate-50/60 transition-colors group border-b border-slate-100 last:border-b-0">
                  <td className="px-4 lg:px-6 py-3">
                    <div className="flex items-center gap-3">
                      <div className="h-12 w-12 rounded-xl overflow-hidden bg-slate-100 ring-1 ring-slate-200 flex items-center justify-center shrink-0">
                        {p.mainImage || p.variants?.[0]?.images?.[0] || p.image ? (
                          <img
                            src={
                              p.mainImage ||
                              p.variants?.[0]?.images?.[0] ||
                              p.image
                            }
                            alt={p.name}
                            className="h-full w-full object-cover group-hover:scale-110 transition-transform duration-500"
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          />
                        ) : (
                          <HiOutlineCube className="h-6 w-6 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900">
                          {p.name}
                        </p>
                        {String(p.approvalStatus || "").toLowerCase() === "pending" ? (
                          <p className="text-[10px] font-medium text-amber-600">
                            Hidden from customers until admin approval.
                          </p>
                        ) : null}
                        {String(p.approvalStatus || "").toLowerCase() === "rejected" ? (
                          <p className="text-[10px] font-medium text-rose-600">
                            {p.approvalNote ? `Rejected: ${p.approvalNote}` : "Rejected by admin. Update and resubmit."}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 lg:px-6 py-3">
                    <span className="text-sm font-semibold text-slate-800 font-mono">
                      {displaySku(p)}
                    </span>
                  </td>
                  <td className="px-4 lg:px-6 py-3 text-left">
                    <span className="inline-block text-[11px] font-bold text-sky-700 uppercase tracking-wide bg-sky-100 px-3 py-1 rounded-full w-fit">
                      {p.headerId?.name || "N/A"}
                    </span>
                  </td>
                  <td className="px-4 lg:px-6 py-3">
                    <span className="text-sm font-medium text-slate-800">
                      {p.categoryId?.name || "N/A"}
                    </span>
                  </td>
                  <td className="px-4 lg:px-6 py-3">
                    <span className="text-sm font-medium text-slate-800">
                      {p.subcategoryId?.name || "N/A"}
                    </span>
                  </td>
                  <td className="px-4 lg:px-6 py-3 text-center">
                    {p.variants?.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setViewingVariants(p);
                          setIsVariantsViewModalOpen(true);
                        }}
                        className="inline-flex items-center px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-bold uppercase tracking-wide hover:bg-indigo-100 active:scale-95 transition-all"
                      >
                        {p.variants.length} {p.variants.length === 1 ? "VARIANT" : "VARIANTS"}
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-slate-400 bg-slate-50 border border-slate-100 px-2 py-1 rounded italic">
                        None
                      </span>
                    )}
                  </td>
                  <td className="px-4 lg:px-6 py-3 text-center">
                    <div className="flex flex-col items-center gap-1">
                      <ApprovalBadge approvalStatus={p.approvalStatus} />
                      {p.approvalReviewedAt ? (
                        <span className="text-[10px] text-slate-400">
                          Reviewed
                        </span>
                      ) : p.approvalRequestedAt ? (
                        <span className="text-[10px] text-slate-400">
                          Submitted
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 lg:px-6 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => openEditModal(p)}
                        aria-label="Edit product"
                        className="p-2 rounded-lg border border-sky-200 bg-sky-50 text-sky-600 hover:bg-sky-100 transition-all">
                        <HiOutlinePencilSquare className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteClick(p)}
                        aria-label="Delete product"
                        className="p-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 transition-all">
                        <HiOutlineTrash className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-4">
        <Pagination
          page={page}
          totalPages={Math.ceil(total / pageSize) || 1}
          total={total}
          pageSize={pageSize}
          onPageChange={(p) => fetchProducts(p)}
          onPageSizeChange={(newSize) => {
            setPageSize(newSize);
            setPage(1);
            fetchProducts(1);
          }}
          loading={isLoading}
        />
      </div>

      {/* Edit Modal (Copy from Admin) */}
      <AnimatePresence>
        {isProductModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-stretch sm:items-center justify-center sm:p-4 lg:p-8">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-md"
              onClick={() => setIsProductModalOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-4xl relative z-10 bg-slate-50 sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col h-[100dvh] sm:h-auto sm:max-h-[calc(100dvh-2rem)]">
              {/* Modal Header */}
              <div className="bg-white border-b border-slate-200 px-4 sm:px-6 pt-4 pb-3 space-y-3 shrink-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 bg-primary text-white rounded-xl flex items-center justify-center shrink-0">
                      <HiOutlineCube className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-lg font-bold text-slate-900">
                        Edit Product
                      </h3>
                      <div className="flex items-center space-x-2 mt-0.5 min-w-0">
                        <Badge
                          variant="primary"
                          className="text-[7px] font-bold uppercase tracking-widest px-1 bg-brand-100 text-brand-700">
                          SELLER
                        </Badge>
                        <HiOutlineChevronRight className="h-2.5 w-2.5 text-slate-300 shrink-0" />
                        <span className="text-xs font-bold text-slate-600 uppercase tracking-widest truncate">
                          {formData.sku || "PENDING SKU"}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => setIsProductModalOpen(false)}
                    className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-600 shrink-0">
                    <HiOutlineXMark className="h-5 w-5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                  {[
                    { id: "general", label: "General Info", icon: HiOutlineTag, section: "edit-product-section-general" },
                    { id: "highlights", label: "Highlights", icon: HiOutlineSparkles, section: "edit-product-section-highlights" },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setModalTab(tab.id);
                        const el = document.getElementById(tab.section);
                        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className={cn(
                        "flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all",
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

              {/* Modal Content Area */}
              <div
                className="flex-1 p-3 sm:p-6 overflow-y-auto min-h-0 overscroll-contain custom-scrollbar space-y-4"
                onWheel={handleModalScrollWheel}>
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
                  id="edit-product-section-general"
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
                  <ProductFormRow label="Web Address">
                    <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 focus-within:bg-white focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/10 transition-all">
                      <span className="text-[11px] text-slate-500 font-bold mr-1 shrink-0">
                        /product/
                      </span>
                      <input
                        value={formData.slug}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            slug: e.target.value,
                          })
                        }
                        className="flex-1 min-w-0 bg-transparent border-none text-sm text-slate-700 font-semibold outline-none"
                        placeholder="premium-basmati-rice"
                      />
                    </div>
                  </ProductFormRow>
                  <ProductFormRow label="Brand Name">
                    <input
                      value={formData.brand}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          brand: e.target.value,
                        })
                      }
                      className={productInputCls}
                      placeholder="e.g. Amul"
                    />
                  </ProductFormRow>
                  <ProductFormRow label="About This Item" alignTop>
                    <textarea
                      value={formData.description}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          description: e.target.value,
                        })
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
                  id="edit-product-section-variants"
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
                    {formData.variants.map((v, i) => (
                      <div key={v.id} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
                        <div className="flex items-center justify-between mb-3">
                          <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                            <span className="h-6 w-6 rounded-lg bg-primary/10 text-primary flex items-center justify-center text-[11px]">
                              {i + 1}
                            </span>
                            Variant #{i + 1}
                          </span>
                          <button type="button" onClick={() => {
                            const newImageFiles = { ...variantImageFiles };
                            delete newImageFiles[i];

                            // Re-index variant images
                            const reindexedFiles = {};
                            Object.keys(newImageFiles).forEach(key => {
                               const numKey = Number(key);
                               if (numKey > i) {
                                  reindexedFiles[numKey - 1] = newImageFiles[key];
                               } else {
                                  reindexedFiles[numKey] = newImageFiles[key];
                               }
                            });
                            setVariantImageFiles(reindexedFiles);

                            setFormData((prev) => {
                              const remaining = prev.variants
                                .map((variant, idx) => ({ variant, oldIndex: idx + 1 }))
                                .filter((item, idx) => idx !== i)
                                .map((item, newIdx) => {
                                  const shouldAuto =
                                    !item.variant.sku ||
                                    isAutoSku(item.variant.sku, prev.name, item.oldIndex);
                                  return {
                                    ...item.variant,
                                    sku: shouldAuto ? makeSku(prev.name, newIdx + 1) : item.variant.sku,
                                  };
                                });
                              return { ...prev, variants: remaining };
                            });
                          }} className="text-slate-400 hover:text-rose-500 hover:bg-rose-50 p-2 rounded-xl transition-all">
                            <HiOutlineTrash className="w-5 h-5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                          <div className="col-span-2 md:col-span-1 min-w-0">
                            <label className={productLabelCls}>Variant Name</label>
                            <input value={v.name} onChange={e => {
                              const news = [...formData.variants];
                              news[i].name = e.target.value;
                              setFormData({ ...formData, variants: news });
                            }} placeholder="e.g. 1kg, 1 pack, 1 liter..." className={cn(productInputCls, "bg-white")} />
                          </div>
                          <div className="min-w-0">
                            <label className={productLabelCls}>Price <span className="text-rose-500">*</span></label>
                            <input type="number" min="0" value={v.price} onChange={e => {
                              const val = e.target.value;
                              if (val !== '' && Number(val) < 0) return;

                              if (val !== '' && v.salePrice && Number(val) < Number(v.salePrice)) {
                                toast.error("Regular price cannot be less than sale price");
                                return;
                              }

                              const news = [...formData.variants];
                              news[i].price = val;
                              setFormData({ ...formData, variants: news });
                            }} placeholder="Price" className={cn(productInputCls, "bg-white font-bold")} />
                          </div>
                          <div className="min-w-0">
                            <label className={cn(productLabelCls, "text-brand-600")}>Sale Price</label>
                            <input type="number" min="0" value={v.salePrice} onChange={e => {
                              const val = e.target.value;
                              if (val !== '' && Number(val) < 0) return;

                              if (val !== '' && v.price && Number(val) > Number(v.price)) {
                                toast.error("Sale price cannot be greater than regular price");
                                return;
                              }

                              const news = [...formData.variants];
                              news[i].salePrice = val;
                              setFormData({ ...formData, variants: news });
                            }} placeholder="Sale" className={cn(productInputCls, "bg-brand-50 border-brand-100 text-brand-700 font-bold")} />
                          </div>
                          <div className="min-w-0">
                            <label className={productLabelCls}>Stock <span className="text-rose-500">*</span></label>
                            <input type="number" min="0" value={v.stock} onChange={e => {
                              const val = e.target.value;
                              if (val !== '' && Number(val) < 0) return;
                              const news = [...formData.variants];
                              news[i].stock = val;
                              setFormData({ ...formData, variants: news });
                            }} placeholder="Stock" className={cn(productInputCls, "bg-white font-bold")} />
                          </div>
                          <div className="min-w-0">
                            <label className={productLabelCls}>SKU</label>
                            <input value={v.sku} onChange={e => {
                              const news = [...formData.variants];
                              news[i].sku = e.target.value;
                              setFormData({ ...formData, variants: news });
                            }} placeholder="SKU" className={cn(productInputCls, "bg-white font-mono font-bold")} />
                          </div>
                        </div>

                        {/* Variant Images Row */}
                        <div className="mt-4 pt-3 border-t border-slate-200">
                          <label className={productLabelCls}>Variant Images (Max 5)</label>
                          <div className="flex gap-3 w-full overflow-x-auto pb-1 custom-scrollbar">
                            {[0, 1, 2, 3, 4].map(imgIdx => (
                              <div key={imgIdx} className="relative h-16 w-16 sm:h-20 sm:w-20 shrink-0 rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-primary hover:bg-primary/5 overflow-hidden cursor-pointer flex items-center justify-center transition-colors">
                                {variantImageFiles[i]?.[imgIdx] ? (
                                    <img src={URL.createObjectURL(variantImageFiles[i][imgIdx])} alt="" className="h-full w-full object-cover" />
                                ) : v.images?.[imgIdx] ? (
                                    <img src={v.images[imgIdx]} alt="" className="h-full w-full object-cover" />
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
                                            const newFiles = [...(variantImageFiles[i] || [])];
                                            newFiles[imgIdx] = e.target.files[0];
                                            setVariantImageFiles({ ...variantImageFiles, [i]: newFiles });
                                        }
                                    }}
                                />
                                {(variantImageFiles[i]?.[imgIdx] || v.images?.[imgIdx]) && (
                                  <button
                                    type="button"
                                    aria-label="Remove image"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      if (variantImageFiles[i]?.[imgIdx]) {
                                        const newFiles = [...(variantImageFiles[i] || [])];
                                        newFiles[imgIdx] = null;
                                        setVariantImageFiles({ ...variantImageFiles, [i]: newFiles });
                                      } else {
                                        setFormData((prev) => ({
                                          ...prev,
                                          variants: prev.variants.map((item, vIdx) => {
                                            if (vIdx !== i) return item;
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
                  id="edit-product-section-highlights"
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
              </div>

              {/* Modal Footer */}
              <div
                className="px-4 sm:px-6 pt-3 border-t border-slate-200 bg-white flex items-center justify-end gap-3 shrink-0"
                style={{ paddingBottom: "calc(0.75rem + var(--app-safe-bottom, 0px))" }}>
                <button
                  onClick={() => setIsProductModalOpen(false)}
                  className="flex-1 sm:flex-none px-6 py-2.5 rounded-xl text-xs font-bold text-slate-700 border border-slate-200 bg-white hover:bg-slate-100 transition-colors">
                  CLOSE
                </button>
                <button
                  onClick={handleSave}
                  className="flex-1 sm:flex-none bg-primary text-white px-10 py-2.5 rounded-xl text-xs font-bold shadow-lg shadow-primary/20 hover:opacity-90 transition-all">
                  SAVE CHANGES
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Modal */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        title="Confirm Deletion"
        size="sm"
        footer={
          <div className="flex gap-4 justify-end w-full">
            <button
              onClick={() => setIsDeleteModalOpen(false)}
              className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-700 transition-colors">
              Cancel
            </button>
            <button
              onClick={confirmDelete}
              className="px-6 py-2.5 bg-rose-600 text-white rounded-xl text-sm font-semibold shadow-lg shadow-rose-100 hover:bg-rose-700 transition-all active:scale-95">
              Delete product
            </button>
          </div>
        }>
        <div className="px-6 py-6 flex flex-col items-center text-center space-y-5">
          <div className="h-18 w-18 md:h-20 md:w-20 bg-rose-50 rounded-full flex items-center justify-center text-rose-500">
            <HiOutlineTrash className="h-9 w-9 md:h-10 md:w-10" />
          </div>
          <div className="space-y-2 max-w-md">
            <h4 className="text-lg font-semibold text-slate-900">
              Are you absolutely sure?
            </h4>
            <p className="text-sm text-slate-600 leading-relaxed">
              This action cannot be undone. This will permanently remove{" "}
              <span className="font-semibold text-slate-900">
                {itemToDelete?.name}
              </span>{" "}
              from the catalog.
            </p>
          </div>
        </div>
      </Modal>

      {/* Viewing Variants Modal */}
      <Modal
        isOpen={isVariantsViewModalOpen}
        onClose={() => setIsVariantsViewModalOpen(false)}
        title="Product Variants Details"
        size="lg"
      >
        <div className="py-2">
          <div className="flex items-center gap-4 mb-6 p-4 bg-slate-50 rounded-2xl border border-slate-100">
            <div className="h-16 w-16 bg-white rounded-xl shadow-sm overflow-hidden flex items-center justify-center border border-slate-100">
              {viewingVariants?.mainImage || viewingVariants?.galleryImages?.[0] || viewingVariants?.image ? (
                <img src={viewingVariants.mainImage || viewingVariants.galleryImages?.[0] || viewingVariants.image} alt="" className="h-full w-full object-cover" />
              ) : (
                <HiOutlineCube className="h-8 w-8 text-slate-200" />
              )}
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900 leading-tight">{viewingVariants?.name}</h3>
              <div className="flex items-center gap-2 mt-1">
                <Badge variant="primary" className="text-[8px] font-bold uppercase tracking-widest px-1.5 py-0.5">{viewingVariants?.categoryId?.name || 'Category'}</Badge>
                <span className="text-xs font-bold text-slate-600 uppercase tracking-widest">Master SKU: {viewingVariants?.sku || viewingVariants?._id?.slice(-6).toUpperCase() || 'N/A'}</span>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-100 shadow-sm bg-white">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50/50 border-b border-slate-100">
                  <th className="px-6 py-4 text-[10px] font-black text-slate-600 uppercase tracking-widest">Variant Specification</th>
                  <th className="px-6 py-4 text-[10px] font-black text-slate-600 uppercase tracking-widest text-center">Unit Price</th>
                  <th className="px-6 py-4 text-[10px] font-black text-slate-600 uppercase tracking-widest text-center">Available Stock</th>
                  <th className="px-6 py-4 text-[10px] font-black text-slate-600 uppercase tracking-widest text-right">Variant SKU</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {viewingVariants?.variants?.map((v, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/30 transition-all cursor-default">
                    <td className="px-6 py-4">
                      <div className="flex flex-col">
                        <span className="text-xs font-black text-slate-700 group-hover:text-primary transition-colors">{v.name}</span>
                        <span className="text-[9px] text-slate-600 font-bold uppercase tracking-widest mt-0.5">Variation {idx + 1}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div className="flex flex-col items-center">
                        <span className={cn("text-xs font-bold", v.salePrice > 0 ? "text-slate-600 line-through scale-90" : "text-slate-900")}>₹{v.price}</span>
                        {v.salePrice > 0 && <span className="text-xs font-bold text-brand-600">₹{v.salePrice}</span>}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <Badge variant={v.stock === 0 ? "rose" : v.stock <= 10 ? "amber" : "emerald"} className="text-[10px] font-black uppercase tracking-widest px-2 shadow-sm">
                        {v.stock === 0 ? 'OUT OF STOCK' : `${v.stock} UNITS`}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <span className="text-[10px] font-bold text-slate-600 font-mono tracking-tighter uppercase bg-slate-100 px-2 py-1 rounded-lg">
                        {v.sku || 'N/A'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-8 flex justify-end">
            <button
              onClick={() => setIsVariantsViewModalOpen(false)}
              className="bg-slate-900 text-white px-8 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-xl hover:-translate-y-0.5 transition-all active:scale-95"
            >
              CLOSE VIEWER
            </button>
          </div>
        </div>
      </Modal>
    </div >
  );
};

export default ProductManagement;
