import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import Button from "@shared/components/ui/Button";
import {
  HiOutlineChartBar,
  HiOutlineArrowTrendingUp,
  HiOutlineUsers,
  HiOutlineShoppingBag,
  HiOutlineArrowUpRight,
  HiOutlineArrowDownRight,
  HiOutlineCalendarDays,
  HiOutlineFunnel,
  HiOutlineArrowDownTray,
  HiOutlineMapPin,
  HiOutlineClock,
  HiOutlineDevicePhoneMobile,
  HiOutlineCircleStack,
  HiOutlineTag,
  HiOutlineReceiptPercent,
  HiOutlineTrophy,
  HiOutlineSquare3Stack3D,
  HiOutlineCube,
  HiOutlinePresentationChartLine,
  HiOutlineArrowUp,
  HiOutlineArrowDown,
} from "react-icons/hi2";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  Legend,
} from "recharts";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { BlurFade } from "@/components/ui/blur-fade";
import { MagicCard } from "@/components/ui/magic-card";
import ShimmerButton from "@/components/ui/shimmer-button";
import Modal from "@shared/components/ui/Modal";
import { sellerApi } from "../services/sellerApi";
import { toast } from "sonner";


const Analytics = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [statsData, setStatsData] = useState(null);
  const [timeRange, setTimeRange] = useState("Last 7 Days");
  const [activeTab, setActiveTab] = useState("Overview");
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [chartRange, setChartRange] = useState("Daily");
  const hasFetchedOnce = useRef(false);

  useEffect(() => {
    const fetchAnalytics = async () => {
      const isInitialLoad = !hasFetchedOnce.current;
      if (isInitialLoad) {
        setLoading(true);
      }
      try {
        const response = await sellerApi.getStats(chartRange.toLowerCase());
        const raw = response?.data?.result ?? response?.data?.data ?? null;
        if (response?.data?.success && raw && typeof raw === "object") {
          setStatsData({
            overview: raw.overview ?? {},
            salesTrend: Array.isArray(raw.salesTrend) ? raw.salesTrend : [],
            categoryMix: Array.isArray(raw.categoryMix) ? raw.categoryMix : [],
            topProducts: Array.isArray(raw.topProducts) ? raw.topProducts : [],
            trafficSources: Array.isArray(raw.trafficSources) ? raw.trafficSources : [],
            insights: raw.insights ?? {},
          });
        } else if (response?.data?.success && raw) {
          setStatsData(raw);
        }
      } catch (error) {
        console.error("Analytics Fetch Error:", error);
        toast.error("Failed to load analytics data");
        setStatsData((prev) => prev ?? {
          overview: {},
          salesTrend: [],
          categoryMix: [],
          topProducts: [],
          trafficSources: [],
          insights: {},
        });
      } finally {
        if (isInitialLoad) {
          hasFetchedOnce.current = true;
        }
        setLoading(false);
      }
    };
    fetchAnalytics();
  }, [chartRange]);

  const stats = [
    {
      label: "Total Sales",
      value: statsData?.overview?.totalSales || "₹0",
      trend: statsData?.overview?.salesTrend || "0%",
      icon: HiOutlineCircleStack,
      color: "text-sky-600",
      bg: "bg-sky-100",
    },
    {
      label: "Total Orders",
      value: statsData?.overview?.totalOrders || "0",
      trend: statsData?.overview?.ordersTrend || "0%",
      icon: HiOutlineShoppingBag,
      color: "text-rose-500",
      bg: "bg-rose-100",
    },
    {
      label: "Avg Order Value",
      value: statsData?.overview?.avgOrderValue || "₹0",
      trend: "0%", // Trend for AOV can be added later
      icon: HiOutlineTag,
      color: "text-sky-600",
      bg: "bg-sky-100",
    },
    {
      label: "Conversion Rate",
      value: statsData?.overview?.conversionRate || "0%",
      trend: "0%",
      icon: HiOutlineReceiptPercent,
      color: "text-rose-500",
      bg: "bg-rose-100",
    },
  ];

  const salesTrendArr = statsData?.salesTrend ?? [];
  const hasNoData = !Number(statsData?.overview?.totalOrders) && (!salesTrendArr.length || salesTrendArr.every((d) => !d.sales));

  const handleDownloadReport = () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const escapeCsv = (v) => {
        const s = String(v ?? "").replace(/"/g, '""');
        return /[",\n\r]/.test(s) ? `"${s}"` : s;
      };
      const lines = [];
      lines.push("Analytics Report");
      lines.push(`Generated,${new Date().toISOString()}`);
      lines.push("");

      const ov = statsData?.overview ?? {};
      lines.push("Overview");
      lines.push("Metric,Value");
      ["Total Sales", "Total Orders", "Avg Order Value", "Conversion Rate"].forEach((label, i) => {
        const key = ["totalSales", "totalOrders", "avgOrderValue", "conversionRate"][i];
        lines.push(`${escapeCsv(label)},${escapeCsv(ov[key] ?? "—")}`);
      });
      lines.push("");

      const trend = statsData?.salesTrend ?? [];
      if (trend.length) {
        lines.push("Sales Trend");
        lines.push("Period,Sales,Traffic");
        trend.forEach((d) => {
          lines.push(`${escapeCsv(d.name)},${escapeCsv(d.sales)},${escapeCsv(d.traffic)}`);
        });
        lines.push("");
      }

      const top = statsData?.topProducts ?? [];
      if (top.length) {
        lines.push("Top Products");
        lines.push("Product,Sales,Revenue,Trend %");
        top.forEach((p) => {
          lines.push(`${escapeCsv(p.name)},${escapeCsv(p.sales)},${escapeCsv(p.revenue)},${escapeCsv(p.trend)}`);
        });
        lines.push("");
      }

      const cat = statsData?.categoryMix ?? [];
      if (cat.length) {
        lines.push("Category Mix");
        lines.push("Category,Volume");
        cat.forEach((c) => {
          lines.push(`${escapeCsv(c.subject)},${escapeCsv(c.A)}`);
        });
        lines.push("");
      }

      const traffic = statsData?.trafficSources ?? [];
      if (traffic.length) {
        lines.push("Traffic Sources");
        lines.push("Source,Value");
        traffic.forEach((t) => {
          lines.push(`${escapeCsv(t.name)},${escapeCsv(t.value)}`);
        });
      }

      const csvContent = lines.join("\n");
      const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `analytics-report-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Report downloaded successfully!");
    } catch (e) {
      console.error(e);
      toast.error("Failed to download report");
    } finally {
      setIsExporting(false);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-screen font-black text-slate-600">LOADING ANALYTICS...</div>;
  }

  const trafficList = statsData?.trafficSources || [];
  const trafficTotal = trafficList.reduce((a, b) => a + b.value, 0) || 1;
  const topTraffic = trafficList.reduce((best, s) => (!best || s.value > best.value ? s : best), null);
  const showSalesBlocks = activeTab === "Overview" || activeTab === "Sales";
  const showCustomerBlocks = activeTab === "Overview" || activeTab === "Customers";
  const rankCls = ["bg-amber-100 text-amber-700 border-amber-200", "bg-slate-100 text-slate-600 border-slate-200", "bg-orange-100 text-orange-700 border-orange-200"];
  const tabIcons = { Overview: HiOutlineChartBar, Sales: HiOutlineShoppingBag, Customers: HiOutlineUsers };

  return (
    <div className="space-y-3 sm:space-y-5 pb-20 sm:pb-16">
      <BlurFade delay={0.1}>
        {/* Header */}
        <div className="space-y-3">
          <div>
            <h1 className="text-xl sm:text-3xl font-black text-slate-900 flex flex-wrap items-center gap-2">
              <HiOutlineChartBar className="h-6 w-6 sm:h-7 sm:w-7 text-primary shrink-0" />
              Advanced Analytics
              <span className="px-2 py-0.5 rounded-full bg-primary text-white text-[9px] sm:text-[10px] font-black uppercase tracking-wider">
                Real-time Insights
              </span>
            </h1>
            <p className="text-slate-600 text-xs sm:text-base mt-0.5 font-medium">
              Detailed breakdown of your business performance and customer
              behavior.
            </p>
          </div>
          <div className="flex flex-col lg:flex-row lg:items-center gap-2 sm:gap-3">
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2 w-full lg:w-auto lg:min-w-[420px]">
              {["Overview", "Sales", "Customers"].map((tab) => {
                const TabIcon = tabIcons[tab];
                return (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    className={cn(
                      "flex items-center justify-center gap-1.5 px-2 py-2 sm:py-2.5 rounded-lg border text-xs sm:text-sm font-bold transition-all whitespace-nowrap",
                      activeTab === tab
                        ? "bg-primary border-primary text-white shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50",
                    )}>
                    <TabIcon className="h-4 w-4 shrink-0" />
                    {tab}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={handleDownloadReport}
              disabled={isExporting}
              className="w-full lg:w-auto lg:ml-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs sm:text-sm font-black text-white shadow-md disabled:opacity-50 transition-all">
              <HiOutlineArrowDownTray className="h-4 w-4 shrink-0" />
              <span>{isExporting ? "DOWNLOADING..." : "DOWNLOAD REPORT"}</span>
            </button>
          </div>
        </div>
      </BlurFade>

      {/* Quick Stats Grid - show for all tabs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
        {stats
          .filter((_, i) => {
            if (activeTab === "Customers") return i === 0 || i === 1; // Total Sales, Total Orders only
            return true;
          })
          .map((stat, i) => (
          <BlurFade key={stat.label} delay={0.1 + i * 0.05} className="h-full">
            <div className="h-full bg-white rounded-xl border border-slate-200 shadow-sm p-2.5 sm:p-4 flex items-start gap-2 sm:gap-3 min-w-0">
              <div
                className={cn(
                  "h-9 w-9 sm:h-12 sm:w-12 rounded-full flex items-center justify-center shrink-0",
                  stat.bg,
                  stat.color,
                )}>
                <stat.icon className="h-4 w-4 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-sm font-bold text-slate-700 leading-tight">
                  {stat.label}
                </p>
                <h4 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight truncate">
                  {stat.value}
                </h4>
                <div className="flex flex-wrap items-center gap-x-1 text-[10px] sm:text-xs font-black">
                  <span className={cn("flex items-center", stat.trend.startsWith("+") ? "text-emerald-600" : "text-rose-600")}>
                    {stat.trend.startsWith("+") ? (
                      <HiOutlineArrowUp className="h-3 w-3 mr-0.5" />
                    ) : (
                      <HiOutlineArrowDown className="h-3 w-3 mr-0.5" />
                    )}
                    {stat.trend}
                  </span>
                  <span className="text-slate-500 font-semibold">vs prev 7d</span>
                </div>
              </div>
            </div>
          </BlurFade>
        ))}
      </div>

      {hasNoData && showSalesBlocks && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 sm:px-6 py-3 sm:py-4 flex items-center gap-3">
          <HiOutlineChartBar className="h-6 w-6 text-slate-600 shrink-0" />
          <p className="text-xs sm:text-sm font-semibold text-slate-600">
            Sales report is connected. Data will appear here once you have orders.
          </p>
        </div>
      )}

      {/* Sales Performance Chart */}
      {showSalesBlocks && (
        <BlurFade delay={0.4}>
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-3 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-2 sm:mb-4">
              <div className="flex items-center gap-2 min-w-0">
                <HiOutlinePresentationChartLine className="h-5 w-5 text-primary shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-lg font-black text-slate-900 leading-tight">
                    Revenue & Trends
                  </h3>
                  <p className="hidden sm:block text-[10px] text-slate-600 font-bold uppercase tracking-widest">
                    Performance Insights
                  </p>
                </div>
              </div>
              <div className="flex border border-slate-200 rounded-lg overflow-hidden shrink-0">
                {["Daily", "Weekly", "Monthly"].map((range) => (
                  <button
                    key={range}
                    onClick={() => setChartRange(range)}
                    className={cn(
                      "px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-bold transition-all",
                      chartRange === range
                        ? "bg-primary text-white"
                        : "bg-white text-slate-600 hover:bg-slate-50",
                    )}>
                    {range}
                  </button>
                ))}
              </div>
            </div>
            <div className="h-[180px] sm:h-[320px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={statsData?.salesTrend || []}
                  margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient
                      id="colorTraffic"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1">
                      <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.1} />
                      <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#e2e8f0"
                  />
                  <XAxis
                    dataKey="name"
                    axisLine={{ stroke: "#cbd5e1" }}
                    tickLine={false}
                    tick={{ fill: "#64748b", fontSize: 10, fontWeight: 600 }}
                    dy={6}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#64748b", fontSize: 10, fontWeight: 600 }}
                    width={48}
                    tickFormatter={(value) => `₹${value}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#fff",
                      borderRadius: "12px",
                      border: "none",
                      boxShadow:
                        "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
                    }}
                    itemStyle={{ fontSize: "11px", fontWeight: 900 }}
                    cursor={{
                      stroke: "#3b82f6",
                      strokeWidth: 1,
                      strokeDasharray: "4 4",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    stroke="#3b82f6"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#colorSales)"
                    dot={{ r: 3, fill: "#3b82f6", stroke: "#fff", strokeWidth: 1.5 }}
                    activeDot={{ r: 5 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="traffic"
                    stroke="#8b5cf6"
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    fillOpacity={1}
                    fill="url(#colorTraffic)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </BlurFade>
      )}

      {/* New Customers + Category Mix */}
      <div className="grid grid-cols-2 gap-2 sm:gap-4">
        {showCustomerBlocks && (
        <BlurFade delay={0.5} className={cn("h-full min-w-0", !showSalesBlocks && "col-span-2")}>
          <div className="h-full bg-white rounded-xl border border-slate-200 shadow-sm p-2.5 sm:p-5 min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 mb-1 sm:mb-3">
              <HiOutlineUsers className="h-4 w-4 sm:h-5 sm:w-5 text-primary shrink-0" />
              <div className="min-w-0">
                <h3 className="text-xs sm:text-lg font-black text-slate-900 leading-tight">
                  New Customers
                </h3>
                <p className="hidden sm:block text-[10px] text-slate-600 font-bold uppercase tracking-widest">
                  Traffic Origin Analysis
                </p>
              </div>
            </div>

            <div className="flex flex-col min-[420px]:flex-row items-center gap-1 sm:gap-4">
              <div className="relative h-[110px] sm:h-[200px] w-full min-[420px]:w-[58%]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={trafficList}
                      cx="50%"
                      cy="50%"
                      innerRadius="62%"
                      outerRadius="90%"
                      paddingAngle={trafficList.length > 1 ? 4 : 0}
                      dataKey="value">
                      {trafficList.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={entry.color}
                          strokeWidth={0}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: "12px",
                        border: "none",
                        boxShadow: "0 10px 15px -3px rgb(0 0 0 / 0.1)",
                      }}
                      itemStyle={{ fontSize: "10px", fontWeight: 900 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                {topTraffic && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="text-sm sm:text-2xl font-black text-slate-900">
                      {((topTraffic.value / trafficTotal) * 100).toFixed(0)}%
                    </span>
                  </div>
                )}
              </div>
              <div className="w-full min-[420px]:flex-1 space-y-1.5 sm:space-y-3 min-w-0">
                {trafficList.map((source, i) => (
                  <div key={i} className="flex items-start gap-1.5 min-w-0">
                    <div
                      className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full shrink-0 mt-0.5"
                      style={{ backgroundColor: source.color }}
                    />
                    <div className="min-w-0">
                      <p className="text-[10px] sm:text-xs font-bold text-slate-600 truncate">
                        {source.name}
                      </p>
                      <p className="text-[11px] sm:text-sm font-black text-slate-900">
                        {((source.value / trafficTotal) * 100).toFixed(0)}%
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </BlurFade>
        )}

        {/* Category Mix (Radar Chart) */}
        {showSalesBlocks && (
        <BlurFade delay={0.55} className={cn("h-full min-w-0", !showCustomerBlocks && "col-span-2")}>
          <div className="h-full bg-white rounded-xl border border-slate-200 shadow-sm p-2.5 sm:p-5 flex flex-col min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 mb-1 sm:mb-3">
              <HiOutlineSquare3Stack3D className="h-4 w-4 sm:h-5 sm:w-5 text-primary shrink-0" />
              <div className="min-w-0">
                <h3 className="text-xs sm:text-lg font-black text-slate-900 leading-tight">
                  Category Mix
                </h3>
                <p className="hidden sm:block text-[10px] text-slate-600 font-bold uppercase tracking-widest">
                  Inventory Distribution
                </p>
              </div>
            </div>
            <div className="h-[130px] sm:h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart
                  cx="50%"
                  cy="50%"
                  outerRadius="58%"
                  data={statsData?.categoryMix || []}>
                  <PolarGrid stroke="#e2e8f0" />
                  <PolarAngleAxis
                    dataKey="subject"
                    tick={{ fill: "#334155", fontSize: 9, fontWeight: 700 }}
                  />
                  <PolarRadiusAxis
                    angle={30}
                    domain={[0, 150]}
                    tick={false}
                    axisLine={false}
                  />
                  <Radar
                    name="Volume"
                    dataKey="A"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    fill="#3b82f6"
                    fillOpacity={0.25}
                    dot={{ r: 2.5, fill: "#3b82f6" }}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-auto space-y-1 w-full">
              {(statsData?.categoryMix || []).slice(0, 3).map((cat, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 bg-slate-50 px-2 py-1 rounded-md border border-slate-100 min-w-0">
                  <p className="text-[9px] sm:text-xs font-bold text-slate-600 uppercase truncate">
                    {cat.subject}
                  </p>
                  <p className="text-[10px] sm:text-xs font-black text-slate-900 shrink-0">
                    {cat.A}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </BlurFade>
        )}
      </div>

      {/* Customer Insights - Overview & Customers */}
      {showCustomerBlocks && (
        <BlurFade delay={0.6}>
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-3 sm:p-5">
            <div className="flex items-center gap-2 mb-2 sm:mb-4">
              <HiOutlineChartBar className="h-5 w-5 text-primary shrink-0" />
              <h3 className="text-sm sm:text-lg font-black text-slate-900">Customer Insights</h3>
            </div>
            <div className="grid grid-cols-3 divide-x divide-slate-200">
              {[
                { icon: HiOutlineMapPin, value: statsData?.insights?.topCity || "N/A", label: "Top City" },
                { icon: HiOutlineClock, value: statsData?.insights?.peakTime || "N/A", label: "Peak Time" },
                { icon: HiOutlineDevicePhoneMobile, value: statsData?.insights?.topDevice || "N/A", label: "Top Device" },
              ].map((it) => (
                <div key={it.label} className="flex flex-col sm:flex-row items-center sm:justify-center gap-1 sm:gap-3 px-1 sm:px-3 text-center sm:text-left min-w-0">
                  <it.icon className="h-5 w-5 sm:h-7 sm:w-7 text-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] sm:text-sm font-black text-slate-900 tracking-tight break-words">
                      {it.value}
                    </p>
                    <p className="text-[9px] sm:text-xs font-bold text-slate-600 uppercase tracking-wide">
                      {it.label}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </BlurFade>
      )}

      {/* Top Selling Products - Overview & Sales */}
      {showSalesBlocks && (
        <BlurFade delay={0.65}>
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-3 sm:px-5 pt-3 sm:pt-5 pb-2 sm:pb-3 flex items-center gap-2">
              <HiOutlineTrophy className="h-5 w-5 text-primary shrink-0" />
              <div>
                <h3 className="text-sm sm:text-lg font-black text-slate-900">
                  Top Performing Products
                </h3>
                <p className="hidden sm:block text-xs text-slate-600 font-medium">
                  Bestsellers by sales volume and revenue generation.
                </p>
              </div>
            </div>
            <div className="divide-y divide-slate-100">
              {(statsData?.topProducts || []).map((product, i) => (
                <div
                  key={i}
                  onClick={() => {
                    setSelectedProduct(product);
                    setIsProductModalOpen(true);
                  }}
                  className="px-3 sm:px-5 py-2.5 sm:py-3.5 grid grid-cols-[minmax(0,1fr)_auto_auto] sm:grid-cols-[minmax(0,1fr)_100px_110px_90px] items-center gap-x-2 sm:gap-x-4 hover:bg-slate-50 transition-colors cursor-pointer">
                  <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                    <span className={cn("h-6 w-6 sm:h-7 sm:w-7 rounded-md border flex items-center justify-center text-[11px] font-black shrink-0", rankCls[i] || "bg-slate-50 text-slate-500 border-slate-200")}>
                      {i + 1}
                    </span>
                    <span className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                      <HiOutlineCube className="h-4 w-4 sm:h-5 sm:w-5" />
                    </span>
                    <div className="min-w-0">
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 line-clamp-2 break-words">
                        {product.name}
                      </h4>
                      <p className="sm:hidden text-[10px] text-slate-500 font-semibold">
                        {product.sales} units
                      </p>
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm font-black text-slate-900 text-right">
                    {product.revenue}
                  </p>
                  <p className="hidden sm:block text-xs sm:text-sm text-slate-600 font-semibold text-center">
                    {product.sales} units
                  </p>
                  <span
                    className={cn(
                      "flex items-center justify-center text-[10px] sm:text-xs font-black px-1.5 sm:px-2 py-0.5 rounded-md border",
                      product.trend > 0
                        ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                        : "text-rose-600 bg-rose-50 border-rose-200",
                    )}>
                    {product.trend > 0 ? (
                      <HiOutlineArrowUp className="h-3 w-3 mr-0.5" />
                    ) : (
                      <HiOutlineArrowDown className="h-3 w-3 mr-0.5" />
                    )}
                    {product.trend > 0 ? "+" : ""}{Math.abs(product.trend)}%
                  </span>
                </div>
              ))}
            </div>
            <div className="p-3 bg-slate-50/60 border-t border-slate-100 text-center">
              <button
                onClick={() => navigate("/seller/products")}
                className="text-[11px] sm:text-xs font-black text-primary uppercase tracking-widest hover:underline">
                View All Products Analytics
              </button>
            </div>
          </div>
        </BlurFade>
      )}
      {/* Product Detail Modal */}
      <Modal
        isOpen={isProductModalOpen}
        onClose={() => setIsProductModalOpen(false)}
        title="Product Insights">
        {selectedProduct && (
          <div className="space-y-6">
            <div className="flex items-center gap-4 p-4 bg-slate-50 rounded-2xl">
              <div className="h-16 w-16 bg-white rounded-xl shadow-sm border border-slate-100 flex items-center justify-center text-slate-600">
                <HiOutlineShoppingBag className="h-8 w-8" />
              </div>
              <div>
                <h3 className="font-black text-slate-900">
                  {selectedProduct.name}
                </h3>
                <p className="text-xs text-slate-600 font-bold uppercase tracking-widest mt-1">
                  Product ID: {selectedProduct._id || "N/A"}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-brand-50 rounded-2xl">
                <p className="text-[10px] font-black text-brand-700 uppercase tracking-widest">
                  Revenue
                </p>
                <p className="text-xl font-black text-brand-900">
                  {selectedProduct.revenue}
                </p>
              </div>
              <div className="p-4 bg-brand-50 rounded-2xl">
                <p className="text-[10px] font-black text-brand-700 uppercase tracking-widest">
                  Units Sold
                </p>
                <p className="text-xl font-black text-brand-900">
                  {selectedProduct.sales}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-black text-slate-900 uppercase tracking-widest pl-1">
                Sales velocity
              </p>
              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-primary w-[75%]" />
              </div>
              <p className="text-[10px] text-slate-600 font-bold text-right pt-1">
                +{selectedProduct.trend}% faster than last week
              </p>
            </div>

            <Button
              onClick={() => setIsProductModalOpen(false)}
              className="w-full py-4 rounded-2xl font-black shadow-xl shadow-primary/20">
              CLOSE DETAILS
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default Analytics;
