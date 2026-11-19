import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { HiOutlineArrowPath, HiOutlineMagnifyingGlass, HiOutlineNoSymbol, HiOutlineArrowUturnLeft } from "react-icons/hi2";
import { adminApi } from "../services/adminApi";

/**
 * Suspended sellers (applicationStatus = "suspended").
 * Revoke → restores the seller to the status they had before suspension
 * (approved = live again, pending = back in "Waiting for Review").
 */
const SuspendedSellers = () => {
  const [sellers, setSellers] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [revoking, setRevoking] = useState(null);
  const [confirmSeller, setConfirmSeller] = useState(null);

  const load = async (q = search) => {
    setLoading(true);
    try {
      const res = await adminApi.getPendingSellers({ status: "suspended", q: q || undefined, limit: 100 });
      const payload = res.data.result || {};
      setSellers(Array.isArray(payload.items) ? payload.items : []);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load suspended sellers");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(""); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setTimeout(() => load(search), 400);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const revoke = async (seller) => {
    setRevoking(seller.id);
    try {
      const res = await adminApi.revokeSellerSuspension(seller.id);
      const restored = res.data.result?.status || res.data.result?.applicationStatus;
      toast.success(
        `Suspension revoked for "${seller.shopName}". ${restored === "pending" ? "Moved back to Waiting for Review." : "Seller is live again."}`,
      );
      setConfirmSeller(null);
      setSellers((prev) => prev.filter((s) => s.id !== seller.id));
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to revoke suspension");
    } finally {
      setRevoking(null);
    }
  };

  const restoreLabel = (s) =>
    (s.statusBeforeSuspension || (s.commissionValue !== null && s.commissionValue !== undefined ? "approved" : "pending")) === "approved"
      ? "Active Sellers"
      : "Waiting for Review";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900 flex items-center gap-2">
            Suspended Sellers
            <span className="text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded-lg bg-amber-100 text-amber-700">
              {sellers.length}
            </span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">Sellers blocked by admin. Revoke to restore their previous status.</p>
        </div>
        <button
          onClick={() => load(search)}
          className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-2"
        >
          <HiOutlineArrowPath className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm">
        <div className="p-4 border-b border-slate-100">
          <div className="relative max-w-md">
            <HiOutlineMagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by shop name, owner, phone..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 text-sm outline-none focus:ring-2 focus:ring-slate-200"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                <th className="px-5 py-3">Store</th>
                <th className="px-5 py-3">Contact</th>
                <th className="px-5 py-3">Reason</th>
                <th className="px-5 py-3">Suspended On</th>
                <th className="px-5 py-3">Restores To</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {sellers.map((s) => (
                <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                  <td className="px-5 py-4">
                    <p className="font-bold text-slate-900">{s.shopName}</p>
                    <p className="text-xs text-slate-500">{s.ownerName}</p>
                  </td>
                  <td className="px-5 py-4 text-xs text-slate-600">
                    <p>{s.phone || "-"}</p>
                    {s.email && <p className="text-slate-400">{s.email}</p>}
                  </td>
                  <td className="px-5 py-4 text-xs text-slate-600 max-w-[220px]">{s.rejectionReason || "Suspended by admin"}</td>
                  <td className="px-5 py-4 text-xs text-slate-600">
                    {s.reviewedAt ? new Date(s.reviewedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-"}
                  </td>
                  <td className="px-5 py-4">
                    <span className="text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg bg-slate-100 text-slate-600">{restoreLabel(s)}</span>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <button
                      onClick={() => setConfirmSeller(s)}
                      disabled={revoking === s.id}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <HiOutlineArrowUturnLeft className="h-4 w-4" /> Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && sellers.length === 0 && (
            <div className="py-16 text-center">
              <HiOutlineNoSymbol className="h-10 w-10 text-slate-200 mx-auto" />
              <p className="text-sm font-bold text-slate-500 mt-2">No suspended sellers.</p>
            </div>
          )}
        </div>
      </div>

      {confirmSeller && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6">
            <h3 className="text-base font-bold text-slate-900">Revoke Suspension</h3>
            <p className="text-xs text-slate-500 mt-1">The seller will be restored to: <b>{restoreLabel(confirmSeller)}</b></p>
            <div className="mt-4 p-3.5 bg-slate-50 rounded-xl border border-slate-100 text-xs">
              <p className="font-semibold text-slate-700">Store: <span className="font-bold text-slate-900">{confirmSeller.shopName}</span></p>
              <p className="text-slate-500 mt-1">Owner: {confirmSeller.ownerName}{confirmSeller.phone ? ` (${confirmSeller.phone})` : ""}</p>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setConfirmSeller(null)}
                disabled={!!revoking}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                onClick={() => revoke(confirmSeller)}
                disabled={!!revoking}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {revoking ? "Revoking..." : "Yes, Revoke"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SuspendedSellers;
