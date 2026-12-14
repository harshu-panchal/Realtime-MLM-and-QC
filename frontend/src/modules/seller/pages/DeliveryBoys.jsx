import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Truck, UserPlus, Trash2, RefreshCw, Bike, Users, Plus } from "lucide-react";
import { sellerApi } from "../services/sellerApi";

/**
 * Seller: own delivery boys (Free Delivery). Same APIs as the Profile page
 * section — just easier to find from the sidebar.
 */
const emptyForm = { name: "", phone: "", vehicleType: "bike", vehicleNumber: "" };
const listOf = (res) =>
  Array.isArray(res?.data?.results) ? res.data.results : Array.isArray(res?.data?.result) ? res.data.result : [];

const DeliveryBoys = () => {
  const [freeDelivery, setFreeDelivery] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [riders, setRiders] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState(null);

  const loadRiders = async () => {
    try {
      setRiders(listOf(await sellerApi.getDeliveryBoys()));
    } catch {
      setRiders([]);
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const res = await sellerApi.getProfile();
      const on = !!res.data?.result?.freeDelivery;
      setFreeDelivery(on);
      await loadRiders();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load delivery boys");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const toggleFreeDelivery = async () => {
    const next = !freeDelivery;
    setToggling(true);
    try {
      await sellerApi.updateProfile({ freeDelivery: next });
      setFreeDelivery(next);
      toast.success(next ? "Free Delivery turned ON" : "Free Delivery turned OFF");
      if (next) loadRiders();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update Free Delivery");
    } finally {
      setToggling(false);
    }
  };

  const addRider = async (e) => {
    e.preventDefault();
    if (form.name.trim().length < 2) return toast.error("Enter delivery boy's name");
    if (!/^[6-9]\d{9}$/.test(form.phone)) return toast.error("Enter a valid 10-digit mobile number");
    setAdding(true);
    try {
      await sellerApi.addDeliveryBoy(form);
      toast.success("Delivery boy added");
      setForm(emptyForm);
      setShowForm(false);
      loadRiders();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to add delivery boy");
    } finally {
      setAdding(false);
    }
  };

  const removeRider = async (rider) => {
    if (!window.confirm(`Remove ${rider.name}?`)) return;
    const id = rider._id || rider.id;
    setRemovingId(id);
    try {
      await sellerApi.removeDeliveryBoy(id);
      toast.success("Delivery boy removed");
      loadRiders();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to remove delivery boy");
    } finally {
      setRemovingId(null);
    }
  };

  const inputCls = "w-full px-4 py-3 bg-white rounded-xl text-sm font-medium outline-none border border-slate-200 focus:border-emerald-400";

  return (
    <div className="space-y-3 sm:space-y-5 pb-16">
      <div className="space-y-1">
        <h1 className="text-xl sm:text-3xl font-black text-slate-900 flex items-center gap-2 sm:gap-3">
          My Delivery Boys
          <span className="p-1.5 bg-emerald-100 rounded-lg"><Truck className="h-5 w-5 text-emerald-600" /></span>
        </h1>
        <div className="flex items-center justify-between gap-3">
          <p className="text-slate-600 text-xs sm:text-sm font-medium min-w-0">Add your own delivery boys and deliver your orders with Free Delivery.</p>
          <button onClick={load} className="px-3 sm:px-4 py-2 sm:py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shrink-0">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* Free Delivery switch */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 sm:p-5 flex items-center gap-3 sm:gap-4">
        <span className="h-12 w-12 sm:h-16 sm:w-16 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
          <Bike className="h-6 w-6 sm:h-8 sm:w-8" />
        </span>
        <div className="flex-1 min-w-0 sm:border-l sm:border-slate-200 sm:pl-4">
          <p className="text-sm sm:text-lg font-black text-slate-900">Free Delivery</p>
          <p className="text-[11px] sm:text-sm text-slate-600 mt-0.5 leading-snug">
            When ON, customers pay ₹0 delivery fee on your items and your orders go only to the delivery boys you add below.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={freeDelivery}
          disabled={toggling || loading}
          onClick={toggleFreeDelivery}
          className={`relative h-8 w-16 shrink-0 rounded-full transition-colors disabled:opacity-60 ${freeDelivery ? "bg-emerald-600" : "bg-slate-300"}`}
        >
          <span className={`absolute top-1/2 -translate-y-1/2 text-[10px] font-black text-white ${freeDelivery ? "left-2.5" : "right-2"}`}>
            {freeDelivery ? "ON" : "OFF"}
          </span>
          <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${freeDelivery ? "left-9" : "left-1"}`} />
        </button>
      </div>

      {!loading && !freeDelivery && (
        <div className="p-3 sm:p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs sm:text-sm font-bold">
          Turn ON Free Delivery above to add your own delivery boys.
        </div>
      )}

      {freeDelivery && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-3 sm:p-4 flex items-center justify-between gap-2">
            <p className="text-sm sm:text-lg font-black text-slate-900 flex items-center gap-2 min-w-0">
              <Users className="h-5 w-5 text-sky-600 shrink-0" />
              <span className="truncate">Delivery Boys ({riders.length})</span>
            </p>
            {!showForm && (
              <button onClick={() => setShowForm(true)} className="px-3 sm:px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                <Plus size={16} /> Add Delivery Boy
              </button>
            )}
          </div>

          {showForm && (
            <form onSubmit={addRider} className="p-3 sm:p-4 border-y border-slate-100 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Full name" className={inputCls} />
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                placeholder="10-digit mobile number"
                className={inputCls}
              />
              <select value={form.vehicleType} onChange={(e) => setForm({ ...form, vehicleType: e.target.value })} className={inputCls}>
                <option value="bike">Bike</option>
                <option value="scooter">Scooter</option>
                <option value="cycle">Cycle</option>
              </select>
              <input
                value={form.vehicleNumber}
                onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value.toUpperCase() })}
                placeholder="Vehicle no. (optional)"
                className={inputCls}
              />
              <p className="sm:col-span-2 text-[11px] text-slate-500">
                The delivery boy logs in to the Delivery app with this mobile number (OTP).
              </p>
              <div className="sm:col-span-2 flex gap-2 justify-end">
                <button type="button" onClick={() => { setShowForm(false); setForm(emptyForm); }} disabled={adding} className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100">
                  Cancel
                </button>
                <button type="submit" disabled={adding} className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50">
                  {adding ? "Adding..." : "Add Delivery Boy"}
                </button>
              </div>
            </form>
          )}

          <div className="px-2 sm:px-4 pb-2 sm:pb-4">
            <table className="w-full table-fixed sm:table-auto text-[11px] sm:text-sm border border-slate-100 rounded-lg overflow-hidden">
              <thead>
                <tr className="text-left text-[9px] sm:text-[11px] uppercase tracking-wide font-black text-slate-700 bg-sky-50">
                  <th className="px-1.5 sm:px-4 py-2 sm:py-3 w-[24%] sm:w-auto">Name</th>
                  <th className="px-1 sm:px-4 py-2 sm:py-3 w-[22%] sm:w-auto">Mobile</th>
                  <th className="px-1 sm:px-4 py-2 sm:py-3 w-[14%] sm:w-auto text-center sm:text-left">Vehicle</th>
                  <th className="px-1 sm:px-4 py-2 sm:py-3 w-[15%] sm:w-auto text-center sm:text-left">Added On</th>
                  <th className="px-1 sm:px-4 py-2 sm:py-3 w-[15%] sm:w-auto text-center">Status</th>
                  <th className="px-1 sm:px-4 py-2 sm:py-3 w-[10%] sm:w-auto text-center sm:text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {riders.map((r) => {
                  const id = r._id || r.id;
                  return (
                    <tr key={id} className="border-t border-slate-100">
                      <td className="px-1.5 sm:px-4 py-2.5 sm:py-3 font-bold text-slate-900 break-words">{r.name}</td>
                      <td className="px-1 sm:px-4 py-2.5 sm:py-3 text-slate-700 break-all">{r.phone}</td>
                      <td className="px-1 sm:px-4 py-2.5 sm:py-3 text-slate-700 capitalize text-center sm:text-left break-words">
                        {r.vehicleType}
                        {r.vehicleNumber ? <span className="block sm:inline text-[9px] sm:text-sm text-slate-500 sm:text-slate-700">{` • ${r.vehicleNumber}`}</span> : null}
                      </td>
                      <td className="px-1 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs text-slate-600 text-center sm:text-left">{r.createdAt ? new Date(r.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-"}</td>
                      <td className="px-1 sm:px-4 py-2.5 sm:py-3 text-center">
                        <span className={`inline-block text-[8px] sm:text-[10px] font-black uppercase px-1.5 sm:px-2.5 py-1 rounded-md ${r.isOnline ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-600"}`}>
                          {r.isOnline ? "Online" : "Offline"}
                        </span>
                      </td>
                      <td className="px-1 sm:px-4 py-2.5 sm:py-3 text-center sm:text-right">
                        <button
                          type="button"
                          onClick={() => removeRider(r)}
                          disabled={removingId === id}
                          title="Remove"
                          className="p-1.5 sm:p-2 rounded-lg bg-rose-50 text-red-500 hover:bg-rose-100 disabled:opacity-50"
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {riders.length === 0 && !showForm && (
              <p className="mt-2 py-8 sm:py-10 px-3 text-center text-xs sm:text-sm font-bold text-amber-700 bg-amber-50/50 rounded-lg">
                No delivery boys added yet. Add at least one, otherwise your orders will not be picked up.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default DeliveryBoys;
