// @ts-nocheck
import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import Card from "@shared/components/ui/Card";
import PageHeader from "@shared/components/ui/PageHeader";
import Badge from "@shared/components/ui/Badge";
import {
  DollarSign,
  Truck,
  Package,
  TrendingUp,
  ShoppingBag,
  Clock,
  ArrowUpRight,
  Plus,
  Eye,
  Store,
  ArrowUp,
  ArrowDown,
  ChevronRight,
  User,
  Coins,
  IndianRupee,
} from "lucide-react";
import {
  HiOutlineTruck,
  HiOutlineXMark,
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlineBanknotes,
  HiOutlineChevronDown,
} from "react-icons/hi2";
import { motion, AnimatePresence } from "framer-motion";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
} from "recharts";
import { cn } from "@/lib/utils";
import { sellerApi } from "../services/sellerApi";
import { toast } from "sonner";
import { useSellerOrders } from "../context/SellerOrdersContext";

const Dashboard = () => {
  const navigate = useNavigate();
  const { orders: ordersFromContext, ordersLoading, refreshOrders } =
    useSellerOrders();
  const [loading, setLoading] = useState(true);
  const [statsData, setStatsData] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const fetchStats = async () => {
      try {
        setLoading(true);
        const statsRes = await sellerApi.getStats();
        if (cancelled) return;
        if (statsRes.data.success) setStatsData(statsRes.data.result);
      } catch (error) {
        if (!cancelled) {
          console.error("Dashboard Fetch Error:", error);
          toast.error("Failed to load dashboard data");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchStats();
    return () => { cancelled = true; };
  }, []);

  const safeOrders = Array.isArray(ordersFromContext) ? ordersFromContext : [];
  const loadingOrStats = loading || ordersLoading;

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const revenueChartData = React.useMemo(() => {
    const raw = statsData?.salesTrend ?? statsData?.chartData ?? [];
    const arr = Array.isArray(raw) ? raw : [];
    if (arr.length > 0) {
      return arr.map((d) => ({
        name: d.name ?? d.date ?? "—",
        sales: Number(d.sales ?? d.revenue ?? d.total ?? 0) || 0,
      }));
    }
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      return { name: dayNames[d.getDay()], sales: 0 };
    });
  }, [statsData?.salesTrend, statsData?.chartData]);
  const revenueMax = Math.max(1, ...revenueChartData.map((d) => d.sales));

  // Change values come from the DB (last 7 days vs previous 7 days).
  const trendType = (v) => (String(v || "").trim().startsWith("-") ? "decrease" : "increase");
  const salesTrendText = statsData?.overview?.salesTrend || "0%";
  const ordersTrendText = statsData?.overview?.ordersTrend || "0%";
  const avgOrderTrendText = statsData?.overview?.avgOrderTrend || "+₹0";
  const todayKey = new Date().toDateString();
  const pendingTodayCount = safeOrders.filter(
    (o) => o.status === "pending" && o.createdAt && new Date(o.createdAt).toDateString() === todayKey
  ).length;

  const stats = [
    {
      label: "Total Revenue",
      value: statsData?.overview?.totalSales || "₹0",
      change: salesTrendText,
      changeType: trendType(salesTrendText),
      icon: Coins,
      iconBg: "bg-sky-100",
      iconColor: "text-sky-600",
      blob: "bg-sky-200",
      description: "vs last week",
      path: "/seller/earnings",
    },
    {
      label: "Total Orders",
      value: statsData?.overview?.totalOrders || "0",
      change: ordersTrendText,
      changeType: trendType(ordersTrendText),
      icon: ShoppingBag,
      iconBg: "bg-violet-100",
      iconColor: "text-violet-600",
      blob: "bg-violet-200",
      description: "vs last week",
      path: "/seller/orders",
    },
    {
      label: "Avg Order Value",
      value: statsData?.overview?.avgOrderValue || "₹0",
      change: avgOrderTrendText,
      changeType: trendType(avgOrderTrendText),
      icon: Package,
      iconBg: "bg-fuchsia-100",
      iconColor: "text-fuchsia-600",
      blob: "bg-fuchsia-200",
      description: "per order vs last week",
      path: "/seller/analytics",
    },
    {
      label: "Pending Orders",
      value: safeOrders.filter(o => o.status === 'pending').length.toString(),
      change: `+${pendingTodayCount}`,
      changeType: pendingTodayCount > 0 ? "attention" : "increase",
      icon: Clock,
      iconBg: "bg-orange-100",
      iconColor: "text-orange-600",
      blob: "bg-orange-200",
      description: "new today",
      path: "/seller/orders",
    },
  ];

  const quickActions = [
    {
      title: "Add New Product",
      description: "List a new item in your store",
      icon: ShoppingBag,
      path: "/seller/products/add",
      variant: "primary", // dark bg, white text
    },
    {
      title: "Process Orders",
      description: "View and manage pending orders",
      icon: Package,
      path: "/seller/orders",
      variant: "outline", // white bg, border, primary accent
    },
    {
      title: "View Earnings",
      description: "Check your revenue and payouts",
      icon: IndianRupee,
      path: "/seller/earnings",
      variant: "outline-emerald", // white bg, border, emerald accent
    },
  ];

  const getStatusColor = (status) => {
    const s = (status || "").toLowerCase();
    switch (s) {
      case "pending":
        return "warning";
      case "processing":
      case "confirmed":
        return "info";
      case "packed":
        return "primary";
      case "shipped":
      case "out_for_delivery":
        return "secondary";
      case "delivered":
        return "success";
      case "cancelled":
        return "error";
      default:
        return "secondary";
    }
  };

  const normalizeOrderForModal = (order) => {
    if (!order) return null;
    const addr = order.address;
    const addressStr = [
      addr?.line1,
      addr?.line2,
      addr?.city,
      addr?.state,
      addr?.pincode,
    ]
      .filter(Boolean)
      .join(", ");
    const items = (order.items || []).map((item) => ({
      name: item.name || item.productName || "Item",
      price:
        item.price ??
        (item.quantity
          ? Number(item.totalPrice ?? 0) / Number(item.quantity)
          : 0),
      qty: item.quantity ?? 1,
      image: item.image || "",
    }));
    return {
      id: order.orderId,
      customer: {
        name: order.customer?.name || "Customer",
        phone: order.customer?.phone || "",
      },
      address: addressStr || "—",
      items,
      subtotal: Number(order.paymentBreakdown?.productSubtotal ?? order.pricing?.subtotal ?? (Number(order.pricing?.total ?? 0) - Number(order.pricing?.deliveryFee ?? 0))),
      deliveryFee: Number(order.paymentBreakdown?.deliveryFeeCharged ?? order.pricing?.deliveryFee ?? 0),
      sellerPayout: Number(order.paymentBreakdown?.sellerPayoutTotal ?? 0),
      adminCommission: Number(order.paymentBreakdown?.adminProductCommissionTotal ?? 0),
      total: Number(order.pricing?.total ?? order.paymentBreakdown?.grandTotal ?? 0),
      status: order.status || "pending",
      orderType: order.orderType || "delivery",
      // Delivery boy who took the order (populated by the backend: name + phone)
      deliveryBoy:
        order.deliveryBoy && typeof order.deliveryBoy === "object"
          ? { name: order.deliveryBoy.name || "", phone: order.deliveryBoy.phone || "" }
          : null,
      payment:
        order.payment?.method === "direct" || order.paymentMode === "DIRECT"
          ? (order.directPayment?.verification === "completed" ? "Pay to Seller - Payment Completed ✓" : order.directPayment?.verification === "incomplete" ? "Pay to Seller - Payment Incomplete" : "Paid to you (UPI / QR / Bank) - please verify")
          : order.payment?.method === "cash" || order.payment?.method === "cod"
          ? "Cash on Delivery"
          : "Online Paid",
      directUtr: order.directPayment?.utr || "",
      directScreenshot: order.directPayment?.screenshot || "",
      directAmount: Number(order.directPayment?.amount || 0),
      directMethod: ({ qr: "QR", upi: "UPI", bank: "Bank Transfer" })[order.directPayment?.method] || "",
      // Payment to verify (amount / UTR). An order paid fully from the customer wallet has none.
      isDirect: (order.paymentMode === "DIRECT" || order.payment?.method === "direct") && (Number(order.directPayment?.amount || 0) > 0 || !!order.directPayment?.utr),
      paymentVerification: order.directPayment?.verification || "",
    };
  };

  const handleStatusUpdate = async (orderId, newStatus) => {
    // 'Pay to Seller' payment check (does not change the order status)
    if (newStatus === "payment_completed" || newStatus === "payment_incomplete") {
      try {
        const st = newStatus === "payment_completed" ? "completed" : "incomplete";
        await sellerApi.updateDirectPayment(orderId, st);
        toast.success(st === "completed" ? "Payment marked as completed" : "Payment marked as incomplete");
        setSelectedOrder((prev) => (prev && prev.id === orderId ? { ...prev, paymentVerification: st, payment: st === "completed" ? "Pay to Seller - Payment Completed ✓" : "Pay to Seller - Payment Incomplete" } : prev));
        if (typeof refreshOrders === "function") refreshOrders();
      } catch (error) {
        toast.error(error?.response?.data?.message || "Failed to update payment status");
      }
      return;
    }
    try {
      await sellerApi.updateOrderStatus(orderId, {
        status: newStatus.toLowerCase(),
      });
      toast.success(`Order status updated to ${newStatus}`);
      setSelectedOrder((prev) =>
        prev && prev.id === orderId ? { ...prev, status: newStatus } : prev
      );
      if (typeof refreshOrders === "function") refreshOrders();
    } catch (error) {
      console.error("Failed to update status:", error);
      toast.error("Failed to update status");
    }
  };

  if (loadingOrStats) {
    return <div className="flex items-center justify-center h-screen font-bold text-slate-600">Updating Dashboard...</div>;
  }

  return (
    <div className="ds-section-spacing relative">
      {/* Header */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-sky-50 via-white to-violet-50 border border-slate-200 shadow-sm p-4 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900">Dashboard</h1>
            <p className="text-sm sm:text-base text-slate-600 font-medium mt-1 max-w-md">
              Welcome back! Here's what's happening with your store today.
            </p>
          </div>
          <div className="relative shrink-0 h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 flex items-center justify-center shadow-lg shadow-sky-500/30">
            <Store className="h-8 w-8 sm:h-10 sm:w-10 text-white" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 mt-4">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-white shadow-sm">
            <span className="text-xs text-slate-400 font-medium">Onboarding Fee:</span>
            <span className="text-sm font-bold text-sky-400">{statsData?.overview?.onboardingFee ?? "₹0"}</span>
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${statsData?.overview?.onboardingPaymentStatus === "completed" ? "bg-emerald-500/20 text-emerald-400" : statsData?.overview?.onboardingPaymentStatus === "exempt" ? "bg-indigo-500/20 text-indigo-400" : "bg-amber-500/20 text-amber-400"}`}>
              {statsData?.overview?.onboardingPaymentStatus === "completed" ? "Paid" : statsData?.overview?.onboardingPaymentStatus === "exempt" ? "Exempt" : "Pending"}
            </span>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-white shadow-sm">
            <span className="text-xs text-slate-400 font-medium">Commission:</span>
            <span className="text-sm font-bold text-emerald-400">{statsData?.overview?.commissionRate ?? "0%"}</span>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-white shadow-sm">
            <span className="text-xs text-slate-400 font-medium">Daily Subscription:</span>
            <span className="text-sm font-bold text-amber-400">{statsData?.overview?.dailySubscriptionFee ?? "₹0"}</span>
            <span className="text-[10px] text-slate-400 border-l border-slate-700 pl-2">Only on order days</span>
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            role={stat.path ? "button" : undefined}
            onClick={() => stat.path && navigate(stat.path)}
            className={cn(
              "relative overflow-hidden bg-white rounded-2xl border border-slate-200 shadow-sm p-3 sm:p-4 hover:shadow-md transition-all hover:-translate-y-0.5",
              stat.path && "cursor-pointer"
            )}
          >
            <div className={cn("pointer-events-none absolute -bottom-8 -right-8 h-24 w-24 rounded-full opacity-60 blur-xl", stat.blob)} />
            <div className="relative flex items-center gap-2 sm:gap-3">
              <div className={cn("h-9 w-9 sm:h-11 sm:w-11 rounded-full flex items-center justify-center shrink-0", stat.iconBg)}>
                <stat.icon className={cn("h-4 w-4 sm:h-5 sm:w-5", stat.iconColor)} />
              </div>
              <p className="text-xs sm:text-sm font-bold text-slate-800 leading-tight">{stat.label}</p>
            </div>
            <p className="relative text-xl sm:text-3xl font-black text-slate-900 mt-2 sm:mt-3 truncate">{stat.value}</p>
            <div className="relative flex items-center gap-1.5 mt-1.5 flex-wrap">
              <span
                className={cn(
                  "text-[11px] sm:text-xs font-bold flex items-center gap-0.5",
                  stat.changeType === "increase" ? "text-emerald-600" : "text-rose-600"
                )}
              >
                {stat.changeType === "decrease" ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />}
                {stat.change}
              </span>
              <span className="text-[11px] sm:text-xs text-slate-600 font-medium">{stat.description}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
        {quickActions.map((action) => {
          const isPrimary = action.variant === "primary";
          const isEmerald = action.variant === "outline-emerald";
          return (
            <button
              key={action.title}
              onClick={() => navigate(action.path)}
              className={cn(
                "w-full rounded-2xl text-left transition-all duration-200 shadow-sm hover:shadow-md border",
                isPrimary
                  ? "p-4 sm:p-5 bg-gradient-to-r from-sky-500 via-primary to-blue-600 border-transparent text-white"
                  : "p-3.5 sm:p-5 bg-white border-slate-200 text-slate-900 hover:border-primary/40"
              )}
            >
              <div className="flex items-center gap-3 sm:gap-4">
                <div className={cn(
                  "rounded-full flex items-center justify-center shrink-0",
                  isPrimary ? "h-12 w-12 bg-white/20" : isEmerald ? "h-11 w-11 bg-emerald-50" : "h-11 w-11 bg-sky-50"
                )}>
                  <action.icon className={cn(
                    isPrimary ? "h-6 w-6 text-white" : isEmerald ? "h-5 w-5 text-emerald-600" : "h-5 w-5 text-sky-600"
                  )} />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className={cn(
                    "font-bold",
                    isPrimary ? "text-base sm:text-lg text-white" : "text-sm sm:text-base text-slate-900"
                  )}>
                    {action.title}
                  </h3>
                  <p className={cn(
                    "text-xs sm:text-sm mt-0.5",
                    isPrimary ? "text-white/90" : "text-slate-600"
                  )}>
                    {action.description}
                  </p>
                </div>
                <ChevronRight className={cn(
                  "h-5 w-5 shrink-0",
                  isPrimary ? "text-white" : "text-slate-500"
                )} />
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Revenue Chart */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
          <h3 className="text-lg sm:text-xl font-black text-slate-900">Revenue Overview</h3>
          <p className="text-xs sm:text-sm text-slate-600 font-medium">Last 7 days performance</p>
          <div className="h-[240px] sm:h-[300px] w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenueChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#7c3aed" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#475569", fontSize: 12, fontWeight: 600 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#475569", fontSize: 12, fontWeight: 600 }}
                  tickFormatter={(value) => `₹${Number(value).toLocaleString()}`}
                  domain={[0, revenueMax]}
                  allowDataOverflow
                  width={56}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#7c3aed",
                    border: "none",
                    borderRadius: "10px",
                    boxShadow: "0 4px 12px -2px rgb(124 58 237 / 0.4)",
                    color: "#ffffff",
                  }}
                  itemStyle={{ color: "#ffffff", fontWeight: 700 }}
                  labelStyle={{ color: "#ede9fe", fontWeight: 600 }}
                  formatter={(value) => [`₹${Number(value).toLocaleString()}`, "Revenue"]}
                  labelFormatter={(label) => `Day: ${label}`}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#7c3aed"
                  strokeWidth={2.5}
                  fill="url(#revenueGradient)"
                  dot={{ r: 4, fill: "#ffffff", stroke: "#7c3aed", strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: "#7c3aed", stroke: "#ffffff", strokeWidth: 2 }}
                  isAnimationActive={true}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Product Performance */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
          <h3 className="text-lg sm:text-xl font-black text-slate-900">Top Categories</h3>
          <p className="text-xs sm:text-sm text-slate-600 font-medium">Sales by category</p>
          <div className="h-[240px] sm:h-[300px] w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={statsData?.categoryMix || []} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: "#475569", fontSize: 12 }} />
                <YAxis
                  type="category"
                  dataKey="subject"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#334155", fontSize: 12, fontWeight: 600 }}
                  width={90}
                />
                <Tooltip
                  cursor={{ fill: "#f5f3ff" }}
                  contentStyle={{
                    backgroundColor: "white",
                    border: "1px solid #e2e8f0",
                    borderRadius: "10px",
                    boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
                    color: "#334155",
                  }}
                />
                <Bar dataKey="A" fill="#7c3aed" radius={[0, 6, 6, 0]} barSize={26}>
                  <LabelList
                    dataKey="A"
                    position="right"
                    formatter={(v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : v)}
                    style={{ fill: "#0f172a", fontSize: 12, fontWeight: 700 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Orders */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5">
        <h3 className="text-lg sm:text-xl font-black text-slate-900">Recent Orders</h3>
        <p className="text-xs sm:text-sm text-slate-600 font-medium">Latest transactions from your store</p>
        <div className="overflow-x-auto mt-4 rounded-xl border border-slate-100">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="bg-sky-50">
                <th className="text-left py-3 px-4 text-xs sm:text-sm font-bold text-slate-700 uppercase tracking-wider">
                  Order ID
                </th>
                <th className="text-left py-3 px-4 text-xs sm:text-sm font-bold text-slate-700 uppercase tracking-wider">
                  Customer
                </th>
                <th className="text-left py-3 px-4 text-xs sm:text-sm font-bold text-slate-700 uppercase tracking-wider">
                  Date
                </th>
                <th className="text-left py-3 px-4 text-xs sm:text-sm font-bold text-slate-700 uppercase tracking-wider">
                  Amount
                </th>
                <th className="text-left py-3 px-4 text-xs sm:text-sm font-bold text-slate-700 uppercase tracking-wider">
                  Status
                </th>
                <th className="text-center py-3 px-4 text-xs sm:text-sm font-bold text-slate-700 uppercase tracking-wider">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {safeOrders.slice(0, 5).map((order) => (
                <tr key={order.orderId} className="hover:bg-slate-50/50 transition-colors">
                  <td className="py-3.5 px-4 align-middle">
                    <span className="text-sm font-bold text-slate-900">{order.orderId}</span>
                  </td>
                  <td className="py-3.5 px-4 align-middle">
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-full bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                        <User className="h-4 w-4" />
                      </div>
                      <span className="text-sm font-semibold text-slate-800">{order.customer?.name || "Customer"}</span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 align-middle">
                    <span className="text-sm text-slate-600">{new Date(order.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                  </td>
                  <td className="py-3.5 px-4 align-middle">
                    <span className="text-sm font-bold text-slate-900">₹{order.pricing?.total || 0}</span>
                  </td>
                  <td className="py-3.5 px-4 align-middle">
                    <Badge variant={getStatusColor(order.status)} className="capitalize">
                      {order.status}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-4 text-center align-middle">
                    <button
                      onClick={() => {
                        setSelectedOrder(normalizeOrderForModal(order));
                        setIsOrderModalOpen(true);
                      }}
                      className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-primary/10 hover:text-primary transition-colors"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <AnimatePresence>
        {isOrderModalOpen && selectedOrder && (
          <div className="fixed inset-0 z-[100] flex items-stretch sm:items-center justify-center p-3 sm:p-6 lg:p-12">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-md"
              onClick={() => setIsOrderModalOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-lg sm:max-w-2xl relative z-10 bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              {/* Modal Header - same as Orders */}
              <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-100">
                <div className="flex items-center space-x-3">
                  <div className="h-10 w-10 bg-slate-900 text-white rounded-xl flex items-center justify-center shadow-lg">
                    <HiOutlineTruck className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">
                      Order Details
                    </h3>
                    <div className="flex items-center space-x-2 mt-0.5">
                      <Badge
                        variant={getStatusColor(selectedOrder.status)}
                        className="text-[10px] font-black uppercase tracking-widest px-1.5 py-0"
                      >
                        {selectedOrder.status}
                      </Badge>
                      <span className="text-[10px] font-bold text-slate-600 uppercase tracking-widest">
                        #{selectedOrder.id}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setIsOrderModalOpen(false)}
                  className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-600"
                >
                  <HiOutlineXMark className="h-5 w-5" />
                </button>
              </div>

              <div className="px-4 py-4 sm:px-6 sm:py-5 overflow-y-auto scrollbar-hide flex-1">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 mb-6 sm:mb-8">
                  <div className="space-y-3 sm:space-y-4">
                    <div>
                      <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2 flex items-center gap-2">
                        <HiOutlineMapPin className="h-3 w-3 text-primary" />{" "}
                        Delivery Address
                      </h4>
                      <p className="text-xs font-bold text-slate-800 leading-relaxed bg-slate-50 p-3 rounded-2xl border border-slate-100 shadow-sm">
                        {selectedOrder.address}
                      </p>
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2 flex items-center gap-2">
                        <HiOutlinePhone className="h-3 w-3 text-brand-500" />{" "}
                        Contact Info
                      </h4>
                      <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 shadow-sm">
                        <p className="text-xs font-bold text-slate-800">
                          {selectedOrder.customer.name}
                        </p>
                        <p className="text-[11px] font-semibold text-slate-600 mt-0.5">
                          {selectedOrder.customer.phone}
                        </p>
                      </div>
                    </div>
                    {selectedOrder.orderType !== "takeaway" && (
                      <div>
                        <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2 flex items-center gap-2">
                          <HiOutlineTruck className="h-3 w-3 text-brand-500" />{" "}
                          Delivery Boy
                        </h4>
                        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 shadow-sm">
                          {selectedOrder.deliveryBoy ? (
                            <>
                              <p className="text-xs font-bold text-slate-800">
                                {selectedOrder.deliveryBoy.name || "Delivery Partner"}
                              </p>
                              {selectedOrder.deliveryBoy.phone && (
                                <a
                                  href={`tel:${selectedOrder.deliveryBoy.phone}`}
                                  className="text-[11px] font-semibold text-brand-600 mt-0.5 inline-block"
                                >
                                  {selectedOrder.deliveryBoy.phone}
                                </a>
                              )}
                            </>
                          ) : (
                            <p className="text-[11px] font-semibold text-slate-500">Not assigned yet</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="space-y-3 sm:space-y-4">
                    <div className="bg-primary/5 p-3 sm:p-4 rounded-3xl border border-primary/10">
                      <h4 className="text-[10px] font-black text-primary uppercase tracking-widest mb-3">
                        Order Summary
                      </h4>
                      <div className="space-y-2">
                        <div className="flex justify-between text-xs">
                          <span className="font-bold text-slate-600">
                            Subtotal
                          </span>
                          <span className="font-black text-slate-900">
                            ₹{(selectedOrder.subtotal ?? (selectedOrder.total - selectedOrder.deliveryFee)).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between text-xs">
                          <span className="font-bold text-slate-600">
                            Delivery Fee
                          </span>
                          <span className="font-black text-brand-600">
                            ₹{(selectedOrder.deliveryFee ?? 0).toFixed(2)}
                          </span>
                        </div>
                        {selectedOrder.adminCommission > 0 && (
                          <div className="flex justify-between text-xs">
                            <span className="font-bold text-slate-600">
                              Admin Commission
                            </span>
                            <span className="font-black text-rose-600">
                              -₹{selectedOrder.adminCommission.toFixed(2)}
                            </span>
                          </div>
                        )}
                        <div className="h-px bg-primary/10 my-2" />
                        <div className="flex justify-between text-sm">
                          <span className="font-black text-slate-900">
                            Total Customer Paid
                          </span>
                          <span className="font-black text-primary">
                            ₹{selectedOrder.total.toFixed(2)}
                          </span>
                        </div>
                        {selectedOrder.sellerPayout > 0 && (
                          <div className="flex justify-between text-xs pt-1 border-t border-dashed border-primary/20">
                            <span className="font-black text-emerald-700">
                              Your Net Payout
                            </span>
                            <span className="font-black text-emerald-700">
                              ₹{selectedOrder.sellerPayout.toFixed(2)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="bg-slate-900 p-3 sm:p-4 rounded-3xl text-white shadow-xl shadow-slate-900/10">
                      <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2">
                        Payment Status
                      </h4>
                      <div className="flex items-center gap-2">
                        <HiOutlineBanknotes className="h-5 w-5 text-brand-400" />
                        <span className="text-xs font-bold tracking-tight">
                          {selectedOrder.payment}
                          {selectedOrder.directMethod ? ` • via ${selectedOrder.directMethod}` : ""}{selectedOrder.directUtr ? ` • UTR: ${selectedOrder.directUtr}` : ""}
                        </span>
                      </div>
                      {/* Pay to Seller: payment proof from the customer + Approve / Reject */}
                      {selectedOrder.isDirect && (
                          <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                              {selectedOrder.directAmount > 0 && (
                                  <p className="text-[11px] font-semibold opacity-90">Amount to receive: <b>₹{selectedOrder.directAmount.toFixed(2)}</b></p>
                              )}
                              <p className="text-[11px] font-semibold opacity-90 break-all">UTR / Transaction ID: <b>{selectedOrder.directUtr || "Not given"}</b></p>
                              {selectedOrder.directScreenshot ? (
                                  <a href={selectedOrder.directScreenshot} target="_blank" rel="noreferrer" className="block">
                                      <img src={selectedOrder.directScreenshot} alt="Payment screenshot" className="w-full max-h-56 object-contain rounded-xl bg-white/10 border border-white/10" />
                                      <span className="mt-1 block text-[10px] font-bold underline opacity-80">Tap to open the payment screenshot</span>
                                  </a>
                              ) : (
                                  <p className="text-[11px] font-semibold text-amber-300">No payment screenshot uploaded.</p>
                              )}
                              {String(selectedOrder.status).toLowerCase() === "pending" && (
                                  <>
                                      <p className="text-[10px] font-semibold opacity-70">Check this payment in your own bank / UPI app first. Approve only if the money is received.</p>
                                      <div className="grid grid-cols-2 gap-2">
                                          <button type="button" onClick={() => handleStatusUpdate(selectedOrder.id, "cancelled")} className="rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-black py-2.5 transition-colors">Reject Payment</button>
                                          <button type="button" onClick={() => handleStatusUpdate(selectedOrder.id, "confirmed")} className="rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black py-2.5 transition-colors">Approve Payment</button>
                                      </div>
                                  </>
                              )}
                          </div>
                      )}
                    </div>
                  </div>
                </div>

                <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest mb-3 sm:mb-4">
                  Items Ordered ({selectedOrder.items.length})
                </h4>
                <div className="space-y-3 max-h-52 sm:max-h-64 overflow-y-auto pr-1">
                  {selectedOrder.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-3 bg-white ring-1 ring-slate-100 rounded-2xl group hover:shadow-md transition-all"
                    >
                      <div className="flex items-center gap-4">
                        <div className="h-12 w-12 rounded-xl overflow-hidden bg-slate-50 ring-1 ring-slate-200">
                          {item.image ? (
                            <img
                              src={item.image}
                              alt={item.name}
                              className="h-full w-full object-cover group-hover:scale-110 transition-transform duration-500"
                            />
                          ) : (
                            <div className="h-full w-full flex items-center justify-center text-slate-600 text-xs font-bold">
                              —
                            </div>
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">
                            {item.name}
                          </p>
                          <p className="text-[10px] font-semibold text-slate-600 mt-0.5">
                            ₹{Number(item.price).toFixed(2)} × {item.qty}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-black text-slate-900">
                          ₹{(item.price * item.qty).toFixed(2)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Modal Footer - same as Orders */}
              <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row gap-3 sm:gap-0 sm:items-center justify-end">
                <div className="flex gap-2 items-center">
                  <button
                    onClick={() => setIsOrderModalOpen(false)}
                    className="px-6 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all"
                  >
                    CLOSE
                  </button>
                  <div className="relative inline-block w-40">
                    <select
                      value={selectedOrder.status.toLowerCase()}
                      onChange={(e) =>
                        handleStatusUpdate(selectedOrder.id, e.target.value)
                      }
                      className={cn(
                        "w-full text-[10px] pl-3 pr-8 py-2 rounded-xl font-black uppercase tracking-wider border appearance-none cursor-pointer focus:ring-2 focus:ring-offset-1 transition-all outline-none shadow-sm",
                        getStatusColor(selectedOrder.status) === "warning"
                          ? "bg-amber-100 text-amber-700 focus:ring-amber-200"
                          : getStatusColor(selectedOrder.status) === "info"
                            ? "bg-brand-100 text-brand-700 focus:ring-brand-200"
                            : getStatusColor(selectedOrder.status) === "primary"
                              ? "bg-brand-100 text-brand-700 focus:ring-brand-200"
                              : getStatusColor(selectedOrder.status) ===
                                "secondary"
                                ? "bg-purple-100 text-purple-700 focus:ring-purple-200"
                                : getStatusColor(selectedOrder.status) ===
                                  "success"
                                  ? "bg-brand-100 text-brand-700 focus:ring-brand-200"
                                  : getStatusColor(selectedOrder.status) ===
                                    "error"
                                    ? "bg-rose-100 text-rose-700 focus:ring-rose-200"
                                    : "bg-slate-100 text-slate-700 focus:ring-slate-200"
                      )}
                    >
                      <option value="pending">Pending</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="packed">Packed</option>
                      <option value="out_for_delivery">Out for Delivery</option>
                      <option value="delivered">Delivered</option>
                      <option value="cancelled">Cancelled</option>
                      {selectedOrder.isDirect && (<option value="payment_completed">Payment Completed</option>)}
                      {selectedOrder.isDirect && (<option value="payment_incomplete">Payment Incomplete</option>)}
                    </select>
                    <HiOutlineChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 pointer-events-none opacity-60" />
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Dashboard;
