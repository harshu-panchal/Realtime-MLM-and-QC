import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronLeft,
  ShieldCheck,
  Clock,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@core/context/AuthContext";
import { driverApi } from "../services/driverApi";
import DriverDocumentUploadCard from "../components/DriverDocumentUploadCard";
import {
  DRIVER_DOC_ITEMS,
  DRIVER_VEHICLE_OPTIONS,
  getVerificationStatusMeta,
} from "../utils/driverFormatting";
import { cn } from "@/lib/utils";

const DriverVerification = () => {
  const navigate = useNavigate();
  const { user, refreshUser, updateUser } = useAuth();
  const [driver, setDriver] = useState(user);
  const [isSaving, setIsSaving] = useState(false);

  const [form, setForm] = useState({
    name: user?.name || "",
    city: user?.city || "",
    address: user?.address || "",
    vehicleType: user?.vehicleType || "two_wheeler",
    vehicleNumber: user?.vehicleNumber || "",
    drivingLicenseNumber: user?.drivingLicenseNumber || "",
    aadharNumber: user?.aadharNumber || "",
    panNumber: user?.panNumber || "",
  });
  const [files, setFiles] = useState({});

  useEffect(() => {
    refreshUser?.().then((fresh) => {
      if (fresh) {
        setDriver(fresh);
        setForm({
          name: fresh.name || "",
          city: fresh.city || "",
          address: fresh.address || "",
          vehicleType: fresh.vehicleType || "two_wheeler",
          vehicleNumber: fresh.vehicleNumber || "",
          drivingLicenseNumber: fresh.drivingLicenseNumber || "",
          aadharNumber: fresh.aadharNumber || "",
          panNumber: fresh.panNumber || "",
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentDriver = driver || user || {};
  const status = currentDriver.verificationStatus || "incomplete";
  const statusMeta = getVerificationStatusMeta(status);
  const isLockedApproved = status === "approved";
  const rejectedFields = Array.isArray(currentDriver.rejectedFields)
    ? currentDriver.rejectedFields
    : [];

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.vehicleNumber.trim() || !form.drivingLicenseNumber.trim()) {
      toast.error("Vehicle number plate and Driving License number are required");
      return;
    }

    setIsSaving(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (v !== undefined && v !== null) fd.append(k, String(v).trim());
      });
      Object.entries(files).forEach(([docKey, file]) => {
        if (file) fd.append(docKey, file);
      });

      const res = await driverApi.submitVerification(fd);
      const updated = res.data?.result;
      if (updated) {
        setDriver(updated);
        updateUser(updated);
      }
      setFiles({});
      toast.success(res.data?.message || "Verification submitted");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to submit verification");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/70 pb-8">
      {/* Top Bar */}
      <div className="sticky top-0 z-20 flex items-center gap-3 bg-white px-4 py-3.5 border-b border-slate-100">
        <button
          type="button"
          onClick={() => navigate("/driver/profile")}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-800 hover:bg-slate-200"
        >
          <ChevronLeft size={18} />
        </button>
        <div>
          <h1 className="text-base font-extrabold text-slate-900">Identity verification</h1>
          <p className="text-[11px] font-medium text-slate-500">
            Required before accepting laundry pickup &amp; drop jobs
          </p>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Status Banner Card */}
        <div className={cn("rounded-2xl border p-4 space-y-2", statusMeta.bannerClass)}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {status === "approved" ? (
                <CheckCircle2 size={18} />
              ) : status === "pending" ? (
                <Clock size={18} />
              ) : status === "rejected" || status === "suspended" ? (
                <AlertTriangle size={18} />
              ) : (
                <ShieldCheck size={18} />
              )}
              <span className="text-sm font-extrabold">{statusMeta.label}</span>
            </div>
            <span className="text-[11px] font-bold">
              {currentDriver.verificationSummary?.completedDocsCount ?? 0}/
              {currentDriver.verificationSummary?.totalRequiredDocs ?? 4} docs
            </span>
          </div>
          <p className="text-xs font-medium">{statusMeta.subtitle}</p>
          {status === "rejected" && currentDriver.rejectionReason && (
            <div className="rounded-xl bg-white/80 p-3 text-xs font-bold text-rose-700 border border-rose-200">
              Admin reason: {currentDriver.rejectionReason}
            </div>
          )}
          {status === "suspended" && currentDriver.suspensionReason && (
            <div className="rounded-xl bg-white/80 p-3 text-xs font-bold text-rose-700 border border-rose-200">
              Suspension reason: {currentDriver.suspensionReason}
            </div>
          )}
        </div>

        {/* Form: Vehicle & ID Numbers + Documents */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-2xl bg-white p-4 border border-slate-100 space-y-3 shadow-xs">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Driver &amp; Vehicle Details
            </h2>
            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700">Full Name</label>
                <input
                  type="text"
                  disabled={isLockedApproved}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="mt-1 w-full rounded-xl bg-slate-100 px-3.5 py-2.5 text-sm font-semibold outline-none disabled:opacity-70"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Vehicle Type</label>
                  <select
                    disabled={isLockedApproved}
                    value={form.vehicleType}
                    onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}
                    className="mt-1 w-full rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-semibold outline-none disabled:opacity-70"
                  >
                    {DRIVER_VEHICLE_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Number Plate</label>
                  <input
                    type="text"
                    disabled={isLockedApproved}
                    value={form.vehicleNumber}
                    onChange={(e) =>
                      setForm({ ...form, vehicleNumber: e.target.value.toUpperCase() })
                    }
                    placeholder="MP02AB1234"
                    className="mt-1 w-full rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-semibold uppercase outline-none disabled:opacity-70"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700">Driving License Number</label>
                <input
                  type="text"
                  disabled={isLockedApproved}
                  value={form.drivingLicenseNumber}
                  onChange={(e) =>
                    setForm({ ...form, drivingLicenseNumber: e.target.value.toUpperCase() })
                  }
                  className="mt-1 w-full rounded-xl bg-slate-100 px-3.5 py-2.5 text-sm font-semibold uppercase outline-none disabled:opacity-70"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Aadhaar Number</label>
                  <input
                    type="text"
                    maxLength={12}
                    disabled={isLockedApproved}
                    value={form.aadharNumber}
                    onChange={(e) =>
                      setForm({ ...form, aadharNumber: e.target.value.replace(/\D/g, "") })
                    }
                    className="mt-1 w-full rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-semibold outline-none disabled:opacity-70"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">PAN Number</label>
                  <input
                    type="text"
                    maxLength={10}
                    disabled={isLockedApproved}
                    value={form.panNumber}
                    onChange={(e) =>
                      setForm({ ...form, panNumber: e.target.value.toUpperCase() })
                    }
                    className="mt-1 w-full rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-semibold uppercase outline-none disabled:opacity-70"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700">City</label>
                <input
                  type="text"
                  disabled={isLockedApproved}
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="mt-1 w-full rounded-xl bg-slate-100 px-3.5 py-2.5 text-sm font-semibold outline-none disabled:opacity-70"
                />
              </div>
            </div>
          </div>

          {/* Documents Checklist */}
          <div className="rounded-2xl bg-white p-4 border border-slate-100 space-y-3 shadow-xs">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              KYC &amp; Vehicle Documents
            </h2>
            <div className="space-y-3">
              {DRIVER_DOC_ITEMS.map((doc) => {
                const check = currentDriver.documentChecks?.[doc.checkKey] || {};
                const highlighted =
                  status === "rejected" &&
                  (rejectedFields.includes(doc.checkKey) || check.status === "rejected");

                return (
                  <DriverDocumentUploadCard
                    key={doc.key}
                    docKey={doc.key}
                    label={doc.label}
                    required={doc.required}
                    file={files[doc.key]}
                    existingUrl={currentDriver.documents?.[doc.key] || ""}
                    checkStatus={check.status || "pending"}
                    checkNote={check.note || ""}
                    isHighlighted={highlighted}
                    disabled={isLockedApproved || status === "suspended"}
                    onSelectFile={(key, selected) =>
                      setFiles((prev) => ({ ...prev, [key]: selected }))
                    }
                  />
                );
              })}
            </div>
          </div>

          {!isLockedApproved && status !== "suspended" && (
            <button
              type="submit"
              disabled={isSaving}
              className="w-full rounded-2xl bg-[#0b4fe8] py-3.5 text-sm font-extrabold text-white shadow-md hover:bg-[#0942c9] active:scale-[0.99] transition-all disabled:opacity-60"
            >
              {isSaving
                ? "Uploading & submitting..."
                : status === "rejected"
                  ? "Resubmit for verification"
                  : "Submit for verification"}
            </button>
          )}
        </form>

        {/* Verification Timeline */}
        {Array.isArray(currentDriver.verificationTimeline) &&
          currentDriver.verificationTimeline.length > 0 && (
            <div className="rounded-2xl bg-white p-4 border border-slate-100 space-y-3 shadow-xs">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Verification Activity
              </h2>
              <div className="space-y-2.5">
                {[...currentDriver.verificationTimeline].reverse().map((entry, idx) => (
                  <div
                    key={idx}
                    className="flex items-start justify-between gap-3 border-l-2 border-blue-200 pl-3"
                  >
                    <div>
                      <p className="text-xs font-extrabold text-slate-800 capitalize">
                        {String(entry.status || "").replace(/_/g, " ")}
                      </p>
                      {entry.note && (
                        <p className="text-[11px] text-slate-500 mt-0.5">{entry.note}</p>
                      )}
                    </div>
                    <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                      {entry.createdAt
                        ? new Date(entry.createdAt).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                          })
                        : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
      </div>
    </div>
  );
};

export default DriverVerification;
