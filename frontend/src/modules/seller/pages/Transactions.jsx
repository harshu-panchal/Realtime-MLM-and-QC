import React, { useState, useMemo } from "react";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import Input from "@shared/components/ui/Input";
import Button from "@shared/components/ui/Button";
import Modal from "@shared/components/ui/Modal";
import {
  HiOutlineCreditCard,
  HiOutlineArrowDownTray,
  HiOutlineFunnel,
  HiOutlineMagnifyingGlass,
  HiOutlineDocumentText,
  HiOutlineBanknotes,
  HiOutlineClock,
  HiOutlineCheckCircle,
  HiOutlineXCircle,
  HiOutlineArrowUpRight,
  HiOutlineArrowDownLeft,
  HiOutlineCalendarDays,
  HiOutlineWallet,
  HiOutlineCircleStack,
} from "react-icons/hi2";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { BlurFade } from "@/components/ui/blur-fade";
import { MagicCard } from "@/components/ui/magic-card";
import { toast } from "sonner";
import { exportToCSV } from "@/lib/exportUtils";
import { useSellerEarnings } from "../context/SellerEarningsContext";
import Pagination from "@shared/components/ui/Pagination";

const Transactions = () => {
  const { earningsData: data, earningsLoading: loading } = useSellerEarnings();
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState("All");
  const [selectedTxn, setSelectedTxn] = useState(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const stats = [
    {
      label: "Settled Balance",
      value: `₹${(data?.balances?.settledBalance || 0).toLocaleString()}`,
      icon: HiOutlineWallet,
      color: "text-sky-600",
      bg: "bg-sky-100",
    },
    {
      label: "Pending Payouts",
      value: `₹${(data?.balances?.pendingPayouts || 0).toLocaleString()}`,
      icon: HiOutlineClock,
      color: "text-amber-600",
      bg: "bg-amber-100",
    },
    {
      label: "Total Revenue",
      value: `₹${(data?.balances?.totalRevenue || 0).toLocaleString()}`,
      icon: HiOutlineCircleStack,
      color: "text-emerald-600",
      bg: "bg-emerald-100",
    },
  ];

  const ledger = Array.isArray(data?.ledger) ? data.ledger : [];
  const filteredTransactions = useMemo(() => {
    const term = searchTerm.toLowerCase();
    const result = ledger.filter((txn) => {
      if (!term && activeTab === "All") return true;
      const id = (txn.id ?? txn.ref ?? "").toString().toLowerCase();
      const customer = (txn.customer ?? "").toString().toLowerCase();
      const ref = (txn.ref ?? "").toString().toLowerCase();
      const status = (txn.status ?? "").toString().toLowerCase();
      const type = (txn.type ?? "").toString().toLowerCase();
      const amount = Math.abs(Number(txn.amount ?? 0)).toString();
      const matchesSearch =
        !term ||
        id.includes(term) ||
        customer.includes(term) ||
        ref.includes(term) ||
        status.includes(term) ||
        type.includes(term) ||
        amount.includes(term);
      const txnType = (txn.type ?? "").toString();
      const matchesType = activeTab === "All" || txnType === activeTab;
      return matchesSearch && matchesType;
    });
    const totalPages = Math.max(1, Math.ceil(result.length / pageSize));
    if (page > totalPages) {
      setPage(1);
    }
    return result;
  }, [searchTerm, activeTab, ledger, page, pageSize]);

  const paginatedTransactions = useMemo(() => {
    const start = (page - 1) * pageSize;
    const end = start + pageSize;
    return filteredTransactions.slice(start, end);
  }, [filteredTransactions, page, pageSize]);

  const handleDownloadReceipt = (txn) => {
    try {
      const record = {
        id: txn.id ?? txn.ref ?? "",
        type: txn.type ?? "",
        amount: `₹${Math.abs(Number(txn.amount ?? 0)).toLocaleString()}`,
        status: txn.status ?? "",
        date:
          txn.date ??
          (txn.createdAt
            ? new Date(txn.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
            : ""),
        time:
          txn.time ??
          (txn.createdAt
            ? new Date(txn.createdAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })
            : ""),
        customer: txn.customer ?? "",
        ref: txn.ref ?? "",
      };
      exportToCSV([record], `Transaction_${record.id || "receipt"}`, {
        id: "Transaction ID",
        type: "Type",
        amount: "Amount",
        status: "Status",
        date: "Date",
        time: "Time",
        customer: "Customer/Recipient",
        ref: "Reference",
      });
      toast.success("Receipt downloaded");
    } catch (error) {
      console.error("Receipt download error:", error);
      toast.error("Failed to download receipt");
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-screen font-black text-slate-600">LOADING TRANSACTIONS...</div>;
  }

  const txnDate = (txn) =>
    txn.date ?? (txn.createdAt ? new Date(txn.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : "—");
  const txnTime = (txn) =>
    txn.time ?? (txn.createdAt ? new Date(txn.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—");
  const statusChipCls = (status) =>
    status === "Settled"
      ? "bg-emerald-100 text-emerald-700"
      : status === "Pending" || status === "Processing"
        ? "bg-amber-100 text-amber-700"
        : "bg-slate-100 text-slate-600";

  return (
    <div className="space-y-3 sm:space-y-5 pb-16">
      <BlurFade delay={0.1}>
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-3xl font-black text-slate-900 flex flex-wrap items-center gap-2">
              Transaction Ledger
              <Badge
                variant="primary"
                className="text-[10px] px-1.5 py-0 font-bold tracking-wider uppercase bg-sky-100 text-sky-700">
                Audit Trail
              </Badge>
            </h1>
            <p className="text-slate-600 text-xs sm:text-sm mt-0.5 font-medium">
              Keep track of all financial movements, payouts, and settlements.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsDownloading(true);
              try {
                const exportData = filteredTransactions.map((txn) => ({
                  id: txn.id ?? txn.ref ?? "",
                  type: txn.type ?? "",
                  amount: `₹${Number(txn.amount ?? 0).toLocaleString()}`,
                  status: txn.status ?? "",
                  date: txn.date ?? (txn.createdAt ? new Date(txn.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ""),
                  time: txn.time ?? (txn.createdAt ? new Date(txn.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""),
                  customer: txn.customer ?? "",
                  ref: txn.ref ?? "",
                }));

                exportToCSV(exportData, "Seller_Transactions", {
                  id: "Transaction ID",
                  type: "Type",
                  amount: "Amount",
                  status: "Status",
                  date: "Date",
                  time: "Time",
                  customer: "Customer",
                  ref: "Reference"
                });
                toast.success("Statement downloaded successfully!");
              } catch (error) {
                console.error("Download Error:", error);
                toast.error("Failed to download statement");
              } finally {
                setIsDownloading(false);
              }
            }}
            className="w-full lg:w-auto flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-primary text-white text-sm font-bold uppercase tracking-wide shadow-lg shadow-primary/20 hover:opacity-95 transition-opacity disabled:opacity-50"
            disabled={isDownloading || filteredTransactions.length === 0}>
            <HiOutlineArrowDownTray className="h-5 w-5" />
            {isDownloading ? "DOWNLOADING..." : "DOWNLOAD STATEMENTS"}
          </button>
        </div>
      </BlurFade>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 sm:gap-4">
        {stats.map((stat, i) => (
          <BlurFade key={i} delay={0.1 + i * 0.05}>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-3 sm:px-5 py-3 sm:py-4 flex items-center gap-3 sm:gap-4">
              <div
                className={cn(
                  "h-11 w-11 sm:h-12 sm:w-12 rounded-xl flex items-center justify-center shrink-0",
                  stat.bg,
                  stat.color,
                )}>
                <stat.icon className="h-6 w-6" />
              </div>
              <div className="min-w-0 pl-3 sm:pl-4 border-l border-slate-200">
                <p className="text-[11px] sm:text-xs font-bold text-slate-600 uppercase tracking-wider">
                  {stat.label}
                </p>
                <h4 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight truncate">
                  {stat.value}
                </h4>
              </div>
            </div>
          </BlurFade>
        ))}
      </div>

      <BlurFade delay={0.4}>
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Toolbar */}
          <div className="p-3 sm:p-4 border-b border-slate-100 flex flex-col md:flex-row gap-3 md:items-center justify-between">
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2 w-full md:w-auto">
              {["All", "Order Payment", "Withdrawal", "Refund"].map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={cn(
                    "px-1 sm:px-4 py-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap",
                    activeTab === tab
                      ? "bg-primary text-white shadow-sm"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200",
                  )}>
                  {tab === "Order Payment" ? "Payments" : tab}
                </button>
              ))}
            </div>
            <div className="relative w-full md:w-80">
              <HiOutlineMagnifyingGlass className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 z-10" />
              <Input
                placeholder="Search by customer..."
                className="pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 bg-slate-50 focus:ring-2 focus:ring-primary/20 transition-all text-xs font-semibold"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          {/* Mobile list */}
          <div className="md:hidden">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2 px-3 py-2 bg-slate-50 border-b border-slate-100 text-[10px] font-bold text-slate-600 uppercase tracking-wider">
              <span>Reference</span>
              <span className="w-[72px] text-center">Status</span>
              <span className="w-9 text-center">Actions</span>
            </div>
            {filteredTransactions.length === 0 ? (
              <p className="px-4 py-10 text-center text-slate-600 text-sm font-medium">
                {ledger.length === 0 ? "No transactions yet." : "No matches for your search or filter."}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {paginatedTransactions.map((txn, idx) => (
                  <div
                    key={txn.id || txn.ref || txn.reference || `txn-m-${idx}`}
                    onClick={() => {
                      setSelectedTxn(txn);
                      setIsDetailModalOpen(true);
                    }}
                    className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-3 py-2.5 active:bg-slate-50 cursor-pointer">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={cn(
                          "h-9 w-9 rounded-lg flex items-center justify-center shrink-0",
                          Number(txn.amount ?? 0) > 0 ? "bg-sky-50 text-sky-600" : "bg-rose-50 text-rose-600",
                        )}>
                        {Number(txn.amount ?? 0) > 0 ? (
                          <HiOutlineArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <HiOutlineArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-slate-900 truncate">
                          {txn.customer ?? txn.type ?? "—"}
                        </p>
                        <p className="text-[10px] font-medium text-slate-500 flex items-center gap-1">
                          <HiOutlineCalendarDays className="h-3 w-3 shrink-0" />
                          <span className="truncate">{txnDate(txn)}, {txnTime(txn)}</span>
                        </p>
                        <p className="text-[10px] font-semibold text-slate-500 truncate">
                          <span className={cn("font-black", Number(txn.amount ?? 0) > 0 ? "text-emerald-600" : "text-rose-600")}>
                            {Number(txn.amount ?? 0) > 0 ? "+" : ""}₹{Math.abs(Number(txn.amount ?? 0)).toLocaleString()}
                          </span>
                          {" • "}{txn.id ?? txn.ref ?? "—"}
                        </p>
                      </div>
                    </div>
                    <span className={cn("w-[72px] text-center px-1.5 py-1 rounded-md text-[9px] font-black uppercase tracking-wide truncate", statusChipCls(txn.status))}>
                      {txn.status ?? "—"}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDownloadReceipt(txn);
                      }}
                      aria-label="Download receipt"
                      className="h-9 w-9 rounded-lg flex items-center justify-center bg-sky-50 text-sky-600 border border-sky-100 hover:bg-sky-100 transition-all">
                      <HiOutlineArrowDownTray className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="px-5 py-3 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Transaction Details
                  </th>
                  <th className="px-5 py-3 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Reference
                  </th>
                  <th className="px-5 py-3 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Amount
                  </th>
                  <th className="px-5 py-3 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-5 py-3 text-[11px] font-bold text-slate-600 uppercase tracking-wider text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <AnimatePresence>
                  {filteredTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-slate-600 text-sm font-medium">
                        {ledger.length === 0 ? "No transactions yet." : "No matches for your search or filter."}
                      </td>
                    </tr>
                  ) : paginatedTransactions.map((txn, idx) => (
                    <motion.tr
                      key={txn.id || txn.ref || txn.reference || `txn-${idx}`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      onClick={() => {
                        setSelectedTxn(txn);
                        setIsDetailModalOpen(true);
                      }}
                      className="group hover:bg-slate-50/60 transition-all cursor-pointer">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={cn(
                              "h-10 w-10 rounded-lg flex items-center justify-center shrink-0",
                              txn.amount > 0
                                ? "bg-sky-50 text-sky-600"
                                : "bg-rose-50 text-rose-600",
                            )}>
                            {txn.amount > 0 ? (
                              <HiOutlineArrowDownLeft className="h-5 w-5" />
                            ) : (
                              <HiOutlineArrowUpRight className="h-5 w-5" />
                            )}
                          </div>
                          <div className="min-w-0 max-w-[260px]">
                            <p className="text-sm font-bold text-slate-900 group-hover:text-primary transition-colors truncate" title={String(txn.id ?? txn.ref ?? "—")}>
                              {txn.id ?? txn.ref ?? "—"}
                            </p>
                            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                              {txn.type ?? "—"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="text-xs font-bold text-slate-900">
                          {txn.customer ?? "—"}
                        </p>
                        <p className="text-[11px] text-slate-500 font-medium mt-0.5 flex items-center gap-1">
                          <HiOutlineCalendarDays className="h-3 w-3 shrink-0" />
                          {txnDate(txn)} • {txnTime(txn)}
                        </p>
                        <p className="text-[10px] text-slate-500 font-semibold mt-0.5 truncate max-w-[220px]" title={String(txn.ref ?? "—")}>
                          {txn.ref ?? "—"}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p
                          className={cn(
                            "text-sm font-black tracking-tight",
                            Number(txn.amount ?? 0) > 0
                              ? "text-emerald-600"
                              : "text-rose-600",
                          )}>
                          {Number(txn.amount ?? 0) > 0 ? "+" : ""}₹
                          {Math.abs(Number(txn.amount ?? 0)).toLocaleString()}
                        </p>
                        <p className="text-[10px] sm:text-xs font-bold text-slate-500 mt-0.5">
                          Settlement: {(txn.status ?? "") === "Settled" ? "Complete" : "T+2"}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={cn("inline-flex items-center px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wide", statusChipCls(txn.status))}>
                          {txn.status === "Settled" ? (
                            <HiOutlineCheckCircle className="mr-1 h-3 w-3" />
                          ) : (
                            <HiOutlineClock className="mr-1 h-3 w-3" />
                          )}
                          {txn.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownloadReceipt(txn);
                          }}
                          aria-label="Download receipt"
                          className="h-9 w-9 rounded-lg flex items-center justify-center bg-sky-50 text-sky-600 border border-sky-100 hover:bg-sky-100 transition-all ml-auto">
                          <HiOutlineArrowDownTray className="h-5 w-5" />
                        </button>
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          </div>

          {filteredTransactions.length > 0 && (
            <div className="p-2 sm:p-4 border-t border-slate-100 bg-slate-50/40 overflow-x-auto">
              <Pagination
                page={page}
                totalPages={Math.max(1, Math.ceil(filteredTransactions.length / pageSize))}
                total={filteredTransactions.length}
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

      {/* Transaction Detail Modal */}
      <Modal
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        title="Transaction Receipt">
        {selectedTxn && (
          <div className="space-y-6">
            <div className="text-center p-6 bg-slate-50 rounded-lg border border-slate-100">
              <p className="text-xs font-black text-slate-600 uppercase tracking-widest mb-1">
                Total Amount
              </p>
              <h2
                className={cn(
                  "text-4xl font-black tracking-tight",
                  Number(selectedTxn.amount ?? 0) > 0 ? "text-brand-600" : "text-rose-600",
                )}>
                {Number(selectedTxn.amount ?? 0) > 0 ? "+" : ""}₹
                {Math.abs(Number(selectedTxn.amount ?? 0)).toLocaleString()}
              </h2>
              <Badge className="mt-4 uppercase font-black text-[10px] sm:text-xs px-3 py-1">
                {selectedTxn.status ?? "—"}
              </Badge>
            </div>

            <div className="space-y-4">
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600 font-bold">Transaction ID</span>
                <span className="text-slate-900 font-black">
                  {selectedTxn.id ?? selectedTxn.ref ?? "—"}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600 font-bold">Type</span>
                <span className="text-slate-900 font-black">
                  {selectedTxn.type ?? "—"}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600 font-bold">
                  Customer/Recipient
                </span>
                <span className="text-slate-900 font-black">
                  {selectedTxn.customer ?? "—"}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600 font-bold">Reference</span>
                <span className="text-slate-900 font-black">
                  {selectedTxn.ref ?? "—"}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600 font-bold">Date & Time</span>
                <span className="text-slate-900 font-black">
                  {selectedTxn.date && selectedTxn.time
                    ? `${selectedTxn.date} at ${selectedTxn.time}`
                    : selectedTxn.createdAt
                      ? `${new Date(selectedTxn.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })} at ${new Date(selectedTxn.createdAt).toLocaleTimeString()}`
                      : "—"}
                </span>
              </div>
            </div>

            <div className="p-4 bg-amber-50 rounded-lg border border-amber-100 flex gap-3">
              <HiOutlineClock className="h-5 w-5 text-amber-600 shrink-0" />
              <p className="text-[10px] text-amber-800 font-bold leading-relaxed">
                This transaction is scheduled for settlement in your bank
                account via T+2 rolling cycle. Settlements usually occur before
                6:00 PM.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <Button
                variant="outline"
                onClick={() => window.print()}
                className="rounded-lg py-4 font-black bg-white">
                PRINT RECEIPT
              </Button>
              <Button
                onClick={() => setIsDetailModalOpen(false)}
                className="rounded-lg py-4 font-black shadow-xl shadow-primary/20">
                CLOSE
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default Transactions;
