import React, { useState, useMemo, useEffect } from "react";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import {
  HiOutlineMagnifyingGlass,
  HiOutlineTruck,
  HiOutlinePhone,
  HiOutlineMapPin,
  HiOutlineClock,
  HiOutlineCheckCircle,
  HiOutlineUser,
  HiOutlineInformationCircle,
  HiOutlineArrowTopRightOnSquare,
  HiOutlineShoppingBag,
  HiOutlineCalendarDays,
} from "react-icons/hi2";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { BlurFade } from "@/components/ui/blur-fade";
import { MagicCard } from "@/components/ui/magic-card";

import { sellerApi } from "../services/sellerApi";
import { useToast } from "@shared/components/ui/Toast";
import { Loader2 } from "lucide-react";
import Pagination from "@shared/components/ui/Pagination";

const DeliveryTracking = () => {
  const [deliveries, setDeliveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState("Active");
  const { showToast } = useToast();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    fetchDeliveries();
  }, []);

  const fetchDeliveries = async () => {
    try {
      setLoading(true);
      const requestLimit = 100;
      const maxPages = 50;
      let requestedPage = 1;
      let totalPages = 1;
      const collectedOrders = [];

      while (requestedPage <= totalPages && requestedPage <= maxPages) {
        const response = await sellerApi.getOrders({
          page: requestedPage,
          limit: requestLimit,
        });
        const payload = response.data.result || {};
        const pageOrders = Array.isArray(payload.items)
          ? payload.items
          : (response.data.results || []);

        collectedOrders.push(...pageOrders);
        totalPages = Number(payload.totalPages || 1);

        if (!pageOrders.length || requestedPage >= totalPages) {
          break;
        }
        requestedPage += 1;
      }

      // Only show orders that are confirmed, packed, or out for delivery (Tracking flow)
      const formattedDeliveries = collectedOrders
        .filter(order => order.status !== 'pending' && order.status !== 'cancelled')
        .map(order => {
          let uiStatus = "Active";
          if (order.status === 'delivered') uiStatus = "Delivered";
          else if (order.status === 'out_for_delivery') uiStatus = "On the Way";
          else uiStatus = "Picked Up";

          return {
            id: order._id,
            orderId: order.orderId,
            status: uiStatus,
            deliveryBoy: order.deliveryBoy ? {
              name: order.deliveryBoy.name,
              phone: order.deliveryBoy.phone,
              avatar: order.deliveryBoy.name?.charAt(0) || "?",
              image: order.deliveryBoy.image || "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=100&h=100&fit=crop",
              rating: order.deliveryBoy.rating || 4.5,
            } : {
              name: "Not Assigned",
              phone: "N/A",
              avatar: "?",
              image: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=100&h=100&fit=crop",
              rating: 0,
            },
            location: order.status === 'delivered' && order.updatedAt
              ? `Delivered at ${new Date(order.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : "In Progress",
            orderDate: order.createdAt
              ? new Date(order.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
              : "",
            startTime: order.createdAt
              ? new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : "",
            estimatedDelivery: "20-30 mins",
            customerName: order.customer?.name || "Customer",
            address: order.address
              ? `${order.address.address || ""}, ${order.address.city || ""}`.trim()
              : "",
            addressCoords: order.address?.location || null,
          };
        });

      setDeliveries(formattedDeliveries);
    } catch (error) {
      console.error("Tracking Error:", error);
      showToast("Failed to fetch tracking data", "error");
    } finally {
      setLoading(false);
    }
  };

  const tabs = ["Active", "Completed", "All"];

  const filteredDeliveries = useMemo(() => {
    const result = deliveries.filter((dlv) => {
      const matchesSearch =
        dlv.orderId.toLowerCase().includes(searchTerm.toLowerCase()) ||
        dlv.deliveryBoy.name.toLowerCase().includes(searchTerm.toLowerCase());

      const isCompleted = dlv.status === "Delivered";
      if (activeTab === "Active") return matchesSearch && !isCompleted;
      if (activeTab === "Completed") return matchesSearch && isCompleted;
      return matchesSearch;
    });
    // Reset to first page if current page exceeds total pages
    const totalPages = Math.max(1, Math.ceil(result.length / pageSize));
    if (page > totalPages) {
      setPage(1);
    }
    return result;
  }, [deliveries, searchTerm, activeTab, page, pageSize]);

  const paginatedDeliveries = useMemo(() => {
    const start = (page - 1) * pageSize;
    const end = start + pageSize;
    return filteredDeliveries.slice(start, end);
  }, [filteredDeliveries, page, pageSize]);

  const stats = useMemo(
    () => [
      {
        label: "On the Way",
        value: deliveries.filter((d) => d.status === "On the Way").length,
        icon: HiOutlineTruck,
        color: "text-brand-600",
        bg: "bg-brand-50",
      },
      {
        label: "At Store",
        value: deliveries.filter((d) => d.status === "Picked Up").length,
        icon: HiOutlineMapPin,
        color: "text-amber-600",
        bg: "bg-amber-50",
      },
      {
        label: "Completed Today",
        value: deliveries.filter((d) => d.status === "Delivered").length,
        icon: HiOutlineCheckCircle,
        color: "text-brand-600",
        bg: "bg-brand-50",
      },
    ],
    [deliveries],
  );

  const getStatusVariant = (status) => {
    switch (status) {
      case "On the Way":
        return "info";
      case "Picked Up":
        return "warning";
      case "Delivered":
        return "success";
      default:
        return "primary";
    }
  };

  const statTone = [
    { icon: "bg-sky-100 text-blue-600", blob: "bg-sky-100/70" },
    { icon: "bg-indigo-50 text-blue-600", blob: "bg-indigo-100/60" },
    { icon: "bg-emerald-100 text-emerald-600", blob: "bg-emerald-100/70" },
  ];
  const statusChipCls = (status) =>
    status === "Delivered"
      ? "bg-emerald-100 text-emerald-700"
      : status === "On the Way"
        ? "bg-sky-100 text-sky-700"
        : "bg-amber-200 text-amber-900";

  return (
    <div className="space-y-3 sm:space-y-5 pb-16">
      <BlurFade delay={0.1}>
        <div className="flex items-center gap-3">
          <span className="h-11 w-11 sm:h-14 sm:w-14 rounded-xl bg-sky-100 text-blue-600 flex items-center justify-center shrink-0">
            <HiOutlineTruck className="h-6 w-6 sm:h-7 sm:w-7" />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-3xl font-black text-slate-900 flex flex-wrap items-center gap-2">
              Delivery Tracking
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] sm:text-[10px] font-black uppercase tracking-wider">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live Fleet
              </span>
            </h1>
            <p className="text-slate-600 text-xs sm:text-base mt-0.5 font-medium">
              Monitor active deliveries and assigned partners.
            </p>
          </div>
        </div>
      </BlurFade>

      {/* Stats Grid */}
      {loading ? (
        <div className="min-h-[400px] flex flex-col items-center justify-center bg-white rounded-2xl border border-slate-200 shadow-sm">
          <Loader2 className="h-10 w-10 text-primary animate-spin" />
          <p className="text-slate-600 font-bold mt-4 uppercase tracking-widest text-xs">Tracking Fleet...</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            {stats.map((stat, i) => (
              <BlurFade key={i} delay={0.1 + i * 0.05} className="h-full">
                <div className="relative h-full bg-white rounded-xl sm:rounded-2xl border border-slate-200 shadow-sm p-2.5 sm:p-5 overflow-hidden">
                  <span className={cn("absolute -bottom-6 -right-6 h-16 w-16 sm:h-24 sm:w-24 rounded-full", statTone[i]?.blob)} />
                  <div className="relative flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4">
                    <div className={cn("h-8 w-8 sm:h-11 sm:w-11 rounded-full flex items-center justify-center shrink-0", statTone[i]?.icon)}>
                      <stat.icon className="h-4 w-4 sm:h-5 sm:w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[9px] sm:text-xs font-black text-slate-700 uppercase tracking-wide leading-tight">
                        {stat.label}
                      </p>
                      <h4 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight leading-tight mt-0.5">
                        {stat.value}
                      </h4>
                    </div>
                  </div>
                </div>
              </BlurFade>
            ))}
          </div>

          <BlurFade delay={0.3}>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              {/* Tabs & Search */}
              <div className="px-3 sm:px-5 pt-1 sm:pt-2 pb-3 flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-6 border-b border-slate-100">
                <div className="grid grid-cols-3 w-full lg:w-[420px] border-b border-slate-200 lg:border-b-0">
                  {tabs.map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      className={cn(
                        "relative py-3 text-xs sm:text-sm font-black uppercase tracking-wide transition-all duration-300",
                        activeTab === tab
                          ? "text-blue-600"
                          : "text-slate-600 hover:text-slate-800",
                      )}>
                      {tab}
                      {activeTab === tab && (
                        <motion.div
                          layoutId="tab-underline-tracking"
                          className="absolute -bottom-px left-2 right-2 h-[3px] bg-blue-600 rounded-full"
                        />
                      )}
                    </button>
                  ))}
                </div>
                <div className="w-full lg:w-72 lg:ml-auto">
                  <div className="relative group">
                    <HiOutlineMagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 group-focus-within:text-primary transition-all" />
                    <input
                      type="text"
                      placeholder="Search ID or Partner..."
                      className="w-full pl-10 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all outline-none"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Delivery List */}
              <div className="p-2.5 sm:p-5 grid grid-cols-1 xl:grid-cols-2 gap-3 sm:gap-4">
                <AnimatePresence mode="popLayout">
                  {paginatedDeliveries.map((dlv, idx) => (
                    <motion.div
                      key={dlv.id}
                      initial={{ opacity: 0, y: 15 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.98 }}
                      transition={{ delay: idx * 0.04 }}
                      className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden min-w-0">
                      {/* Partner Info Section */}
                      <div className="flex items-center gap-3 px-3 py-2.5 bg-indigo-50/60 border-b border-slate-200">
                        <div className="relative shrink-0">
                          <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-lg overflow-hidden ring-2 ring-white shadow-sm">
                            <img
                              src={dlv.deliveryBoy.image}
                              alt={dlv.deliveryBoy.name}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          {dlv.deliveryBoy.rating > 0 && (
                            <div className="absolute -bottom-1 -right-1 px-1 h-4 min-w-4 bg-brand-500 rounded-sm border border-white flex items-center justify-center text-white text-[8px] font-black shadow-sm">
                              {dlv.deliveryBoy.rating}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0 border-l border-slate-300 pl-3">
                          <p className="text-[10px] sm:text-xs font-bold text-slate-600 uppercase tracking-wide">
                            Partner
                          </p>
                          <h3 className="text-sm sm:text-base font-black text-slate-900 leading-tight truncate">
                            {dlv.deliveryBoy.name}
                          </h3>
                          {dlv.deliveryBoy.phone && dlv.deliveryBoy.phone !== "N/A" && (
                            <a
                              href={`tel:${dlv.deliveryBoy.phone}`}
                              className="inline-flex items-center gap-1 mt-0.5 text-[10px] sm:text-xs font-bold text-slate-600 hover:text-primary transition-colors"
                            >
                              <HiOutlinePhone className="h-3 w-3 shrink-0" />
                              <span className="truncate">{dlv.deliveryBoy.phone}</span>
                            </a>
                          )}
                        </div>
                        <span className={cn("px-2 py-1 rounded-md text-[9px] sm:text-[11px] font-black uppercase tracking-wide shrink-0", statusChipCls(dlv.status))}>
                          {dlv.status}
                        </span>
                      </div>

                      {/* Order Info Section */}
                      <div className="flex items-center gap-3 px-3 py-2.5">
                        <div className="flex-1 min-w-0 space-y-1 text-[11px] sm:text-sm text-slate-800">
                          <p className="flex items-center gap-2 min-w-0">
                            <HiOutlineShoppingBag className="h-4 w-4 text-slate-600 shrink-0" />
                            <span className="truncate"><span className="font-black">Order:</span> {dlv.orderId}</span>
                          </p>
                          <p className="flex items-center gap-2 min-w-0">
                            <HiOutlineUser className="h-4 w-4 text-slate-600 shrink-0" />
                            <span className="truncate capitalize"><span className="font-black normal-case">Customer:</span> {dlv.customerName}</span>
                          </p>
                          {dlv.address && (
                            <p className="flex items-start gap-2 min-w-0">
                              <HiOutlineMapPin className="h-4 w-4 text-slate-600 shrink-0 mt-px" />
                              <span className="line-clamp-2 break-words">{dlv.address}</span>
                            </p>
                          )}
                          <p className="flex items-center gap-2 min-w-0">
                            <HiOutlineCalendarDays className="h-4 w-4 text-slate-600 shrink-0" />
                            <span className="truncate"><span className="font-black">Placed:</span> {dlv.orderDate}{dlv.startTime ? `, ${dlv.startTime}` : ""}</span>
                          </p>
                        </div>

                        {/* Action Button Section */}
                        <button className="h-10 w-12 sm:h-11 sm:w-14 bg-slate-800 hover:bg-primary rounded-lg flex items-center justify-center text-white transition-all shadow-md shrink-0">
                          <HiOutlineArrowTopRightOnSquare className="h-5 w-5" />
                        </button>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>

                {filteredDeliveries.length === 0 && (
                  <div className="xl:col-span-2 flex flex-col items-center justify-center py-12 sm:py-20 px-4 text-center bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                    <div className="h-16 w-16 sm:h-20 sm:w-20 bg-white rounded-xl flex items-center justify-center shadow-sm mb-4">
                      <HiOutlineTruck className="h-8 w-8 sm:h-10 sm:w-10 text-slate-300" />
                    </div>
                    <h3 className="text-sm sm:text-base font-black text-slate-900">
                      No active tracking found
                    </h3>
                    <p className="text-[11px] sm:text-sm text-slate-600 font-bold uppercase tracking-widest mt-2">
                      Adjust filters or search terms
                    </p>
                  </div>
                )}
              </div>

              {/* Pagination */}
              {filteredDeliveries.length > 0 && (
                <div className="px-2.5 sm:px-5 pb-4 overflow-x-auto">
                  <Pagination
                    page={page}
                    totalPages={Math.max(1, Math.ceil(filteredDeliveries.length / pageSize))}
                    total={filteredDeliveries.length}
                    pageSize={pageSize}
                    onPageChange={(newPage) => setPage(newPage)}
                    onPageSizeChange={(newSize) => {
                      setPageSize(newSize);
                      setPage(1);
                    }}
                    loading={loading}
                  />
                </div>
              )}
            </div>
          </BlurFade>
        </>
      )}
    </div>
  );
};

export default DeliveryTracking;

