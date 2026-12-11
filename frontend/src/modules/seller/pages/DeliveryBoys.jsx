import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Truck, UserPlus, Trash2, RefreshCw } from "lucide-react";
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
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900 flex items-center gap-3">
            My Delivery Boys
            <span className="p-1.5 bg-emerald-100 rounded-lg"><Truck className="h-5 w-5 text-emerald-600" /></span>
          </h1>
          <p className="text-slate-600 text-sm mt-1 font-medium">Add your own delivery boys and deliver your orders with Free Delivery.</p>
        </div>
        <button onClick={load} className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-2">
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {/* Free Delivery switch */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-black text-slate-900">Free Delivery</p>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            When ON, customers pay ₹0 delivery fee on your items and your orders go only to the delivery boys you add below.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={freeDelivery}
          disabled={toggling || loading}
          onClick={toggleFreeDelivery}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${freeDelivery ? "bg-emerald-500" : "bg-slate-300"}`}
        >
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${freeDelivery ? "left-6" : "left-1"}`} />
        </button>
      </div>

      {!loading && !freeDelivery && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-sm font-bold">
          Turn ON Free Delivery above to add your own delivery boys.
        </div>
      )}

      {freeDelivery && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <p className="text-sm font-black text-slate-900">Delivery Boys ({riders.length})</p>
            {!showForm && (
              <button onClick={() => setShowForm(true)} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5">
                <UserPlus size={14} /> Add Delivery Boy
              </button>
            )}
          </div>

          {showForm && (
            <form onSubmit={addRider} className="p-4 border-b border-slate-100 bg-slate-50 grid grid-cols-1 sm:grid-cols-2 gap-3">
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

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                  <th className="px-5 py-3">Name</th>
                  <th className="px-5 py-3">Mobile</th>
                  <th className="px-5 py-3">Vehicle</th>
                  <th className="px-5 py-3">Added On</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {riders.map((r) => {
                  const id = r._id || r.id;
                  return (
                    <tr key={id} className="border-b border-slate-50">
                      <td className="px-5 py-3 font-bold text-slate-900">{r.name}</td>
                      <td className="px-5 py-3 text-slate-700">{r.phone}</td>
                      <td className="px-5 py-3 text-slate-700 capitalize">{r.vehicleType}{r.vehicleNumber ? ` • ${r.vehicleNumber}` : ""}</td>
                      <td className="px-5 py-3 text-xs text-slate-500">{r.createdAt ? new Date(r.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-"}</td>
                      <td className="px-5 py-3">
                        <span className={`text-[10px] font-black uppercase px-2 py-1 rounded-lg ${r.isOnline ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500"}`}>
                          {r.isOnline ? "Online" : "Offline"}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => removeRider(r)}
                          disabled={removingId === id}
                          title="Remove"
                          className="p-2 rounded-lg text-red-500 hover:bg-red-50 disabled:opacity-50"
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
              <p className="py-10 text-center text-sm font-bold text-amber-700 bg-amber-50/50">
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
