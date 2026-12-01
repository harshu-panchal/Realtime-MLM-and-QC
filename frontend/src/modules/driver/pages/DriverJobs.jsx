import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  MapPin,
  Navigation,
  PackageCheck,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@core/context/AuthContext";
import { driverApi } from "../services/driverApi";
import DriverTruckIllustration from "../components/DriverTruckIllustration";
import {
  formatDriverPhoneDisplay,
  formatInr,
  getVerificationStatusMeta,
} from "../utils/driverFormatting";

function formatAddress(addr) {
  if (!addr) return "Address not provided";
  if (typeof addr === "string") return addr;
  return [addr.addressLine, addr.area, addr.city, addr.pincode]
    .filter(Boolean)
    .join(", ");
}

function getNextStepMeta(status) {
  switch (status) {
    case "pickup_assigned":
      return {
        nextStatus: "pickup_started",
        label: "Start Pickup",
        requiresConfirmModal: false,
      };
    case "pickup_started":
      return {
        nextStatus: "picked_up",
        label: "Mark Picked Up",
        requiresConfirmModal: true,
        otpLabel: "Customer Pickup OTP (optional)",
        askWeight: true,
      };
    case "picked_up":
      return {
        nextStatus: "processing",
        label: "Drop at Laundry Hub",
        requiresConfirmModal: false,
      };
    case "drop_assigned":
    case "processing":
      return {
        nextStatus: "out_for_delivery",
        label: "Start Delivery",
        requiresConfirmModal: false,
      };
    case "out_for_delivery":
      return {
        nextStatus: "delivered",
        label: "Complete Delivery",
        requiresConfirmModal: true,
        otpLabel: "Customer Delivery OTP (optional)",
        askWeight: false,
      };
    default:
      return null;
  }
}

function formatStatusLabel(status) {
  return String(status || "pending")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

const DriverJobs = () => {
  const { user, updateUser } = useAuth();
  const [activeTab, setActiveTab] = useState("pickups");
  const [jobsData, setJobsData] = useState({
    verificationStatus: user?.verificationStatus || "incomplete",
    isVerified: Boolean(user?.isVerified),
    isOnline: Boolean(user?.isOnline),
    stats: { assigned: 0, pending: 0, done: 0 },
    pickups: [],
    deliveries: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isTogglingOnline, setIsTogglingOnline] = useState(false);
  const [busyJobId, setBusyJobId] = useState(null);

  // Confirm modal state (for picked_up / delivered / decline)
  const [actionModal, setActionModal] = useState(null); // { type: 'status' | 'decline', job, nextMeta }
  const [modalOtp, setModalOtp] = useState("");
  const [modalWeight, setModalWeight] = useState("");
  const [modalNote, setModalNote] = useState("");
  const [modalCodCollected, setModalCodCollected] = useState(true);

  const loadJobs = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsLoading(true);
    try {
      const res = await driverApi.getJobs();
      const result = res.data?.result;
      if (result) {
        setJobsData(result);
      }
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to load jobs");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await driverApi.getJobs();
        const result = res.data?.result;
        if (active && result) {
          setJobsData(result);
        }
      } catch {
        // Handled silently on initial mount; user can pull-refresh
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const firstName = String(user?.name || "Driver").trim().split(" ")[0];
  const todayLabel = new Date().toLocaleDateString("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  const verificationStatus = jobsData.verificationStatus || user?.verificationStatus || "incomplete";
  const isVerified = Boolean(jobsData.isVerified && user?.isActive !== false);
  const isOnline = Boolean(jobsData.isOnline && isVerified);
  const statusMeta = getVerificationStatusMeta(verificationStatus);

  const handleToggleOnline = async () => {
    if (!isVerified) {
      toast.error("Complete admin verification before going online.");
      return;
    }
    const nextOnline = !isOnline;
    setIsTogglingOnline(true);
    try {
      const res = await driverApi.updateProfile({ isOnline: nextOnline });
      const updated = res.data?.result;
      if (updated) {
        updateUser(updated);
      }
      setJobsData((prev) => ({ ...prev, isOnline: nextOnline }));
      toast.success(nextOnline ? "You are now online for laundry jobs" : "You are now offline");
      await loadJobs(false);
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not update availability");
    } finally {
      setIsTogglingOnline(false);
    }
  };

  const handleAccept = async (jobId) => {
    setBusyJobId(jobId);
    try {
      await driverApi.acceptJob(jobId);
      toast.success("Pickup job accepted!");
      await loadJobs(false);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to accept job");
    } finally {
      setBusyJobId(null);
    }
  };

  const openDeclineModal = (job) => {
    setModalNote("");
    setActionModal({ type: "decline", job });
  };

  const handleStatusTrigger = async (job) => {
    const nextMeta = getNextStepMeta(job.status);
    if (!nextMeta) return;

    if (nextMeta.requiresConfirmModal) {
      setModalOtp("");
      setModalWeight(job.pickupWeightKg ? String(job.pickupWeightKg) : "");
      setModalNote("");
      setModalCodCollected(true);
      setActionModal({ type: "status", job, nextMeta });
      return;
    }

    setBusyJobId(job._id);
    try {
      await driverApi.updateJobStatus(job._id, { status: nextMeta.nextStatus });
      toast.success(`Job marked as ${formatStatusLabel(nextMeta.nextStatus)}`);
      await loadJobs(false);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to update job status");
    } finally {
      setBusyJobId(null);
    }
  };

  const submitActionModal = async (e) => {
    e.preventDefault();
    if (!actionModal?.job) return;
    const jobId = actionModal.job._id;
    setBusyJobId(jobId);

    try {
      if (actionModal.type === "decline") {
        await driverApi.declineJob(jobId, {
          reason: modalNote.trim() || "Unavailable right now",
        });
        toast.success("Request declined");
      } else if (actionModal.type === "status" && actionModal.nextMeta) {
        const payload = {
          status: actionModal.nextMeta.nextStatus,
          otp: modalOtp.trim() || undefined,
          note: modalNote.trim() || undefined,
          codCollected: modalCodCollected,
        };
        if (actionModal.nextMeta.askWeight && Number(modalWeight) > 0) {
          payload.pickupWeightKg = Number(modalWeight);
        }
        await driverApi.updateJobStatus(jobId, payload);
        toast.success(`Marked as ${formatStatusLabel(actionModal.nextMeta.nextStatus)}`);
      }
      setActionModal(null);
      await loadJobs(false);
    } catch (error) {
      toast.error(error.response?.data?.message || "Action failed");
    } finally {
      setBusyJobId(null);
    }
  };

  const activeList = activeTab === "pickups" ? jobsData.pickups || [] : jobsData.deliveries || [];

  return (
    <div className="min-h-full bg-white">
      {/* Top blue hero matching reference screen 2 */}
      <div className="bg-gradient-to-b from-[#0b4fe8] via-[#0a46d6] to-[#0838b5] rounded-b-[28px] px-4 pt-5 pb-6 text-white shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-bold tracking-tight leading-tight">
              Hi, {firstName}
            </h1>
            <p className="text-xs text-blue-100/90 font-medium mt-0.5">{todayLabel}</p>
          </div>

          <button
            type="button"
            onClick={handleToggleOnline}
            disabled={isTogglingOnline}
            aria-label={isOnline ? "Go offline" : "Go online"}
            className="bg-white/15 hover:bg-white/20 backdrop-blur-sm rounded-full pl-3.5 pr-1.5 py-1.5 flex items-center gap-2.5 transition-colors disabled:opacity-60"
          >
            <span className="text-xs font-bold">{isOnline ? "Online" : "Offline"}</span>
            <span
              className={`w-10 h-5.5 rounded-full p-0.5 flex items-center transition-colors ${
                isOnline ? "bg-emerald-400 justify-end" : "bg-white/30 justify-start"
              }`}
            >
              <span className="w-4.5 h-4.5 rounded-full bg-white shadow-sm block" />
            </span>
          </button>
        </div>

        {/* Summary white card */}
        <div className="mt-5 bg-white text-slate-900 rounded-2xl py-4 px-2 grid grid-cols-3 divide-x divide-slate-100 shadow-sm text-center">
          <div>
            <div className="text-[22px] font-extrabold text-slate-950 leading-none">
              {jobsData.stats?.assigned ?? 0}
            </div>
            <div className="text-[11px] font-medium text-slate-500 mt-1.5">Assigned</div>
          </div>
          <div>
            <div className="text-[22px] font-extrabold text-slate-950 leading-none">
              {jobsData.stats?.pending ?? 0}
            </div>
            <div className="text-[11px] font-medium text-slate-500 mt-1.5">Pending</div>
          </div>
          <div>
            <div className="text-[22px] font-extrabold text-emerald-600 leading-none">
              {jobsData.stats?.done ?? 0}
            </div>
            <div className="text-[11px] font-medium text-slate-500 mt-1.5">Done</div>
          </div>
        </div>
      </div>

      {/* Main body */}
      <div className="px-4 py-4 space-y-4">
        {/* Verification status banner when not yet approved */}
        {!isVerified && (
          <div className={`border rounded-2xl p-4 space-y-2.5 ${statusMeta.bannerClass}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {verificationStatus === "rejected" || verificationStatus === "suspended" ? (
                  <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
                ) : (
                  <Clock className="h-5 w-5 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wide">
                    Verification: {statusMeta.label}
                  </div>
                  <p className="text-xs mt-1 leading-relaxed">
                    {verificationStatus === "rejected"
                      ? user?.rejectionReason ||
                        "Some documents were rejected by Admin. Re-upload them to get verified."
                      : verificationStatus === "pending"
                        ? "Your KYC documents are under admin review. Going online & accepting laundry pickups unlock once verified."
                        : verificationStatus === "suspended"
                          ? user?.suspensionReason ||
                            "Your driver account has been suspended. Contact support for help."
                          : "Upload your KYC and vehicle documents to activate pickup & delivery jobs."}
                  </p>
                </div>
              </div>
            </div>
            <Link
              to="/driver/verification"
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-white/90 hover:bg-white text-slate-900 px-3.5 py-2 rounded-xl border border-black/10 transition-colors"
            >
              {verificationStatus === "rejected" || verificationStatus === "incomplete"
                ? "Complete Verification"
                : "View Verification Status"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        {/* Offline banner matching reference screen 2 */}
        {!isOnline && (
          <div className="bg-[#fff4d6] border border-[#f8e1a6] rounded-2xl px-4 py-3 text-[13px] font-medium text-[#755100] flex items-center justify-between gap-3">
            <span>You are offline. Go online to receive new requests.</span>
            <button
              type="button"
              onClick={() => loadJobs(true)}
              className="p-1.5 rounded-lg hover:bg-amber-200/50 text-[#755100] shrink-0"
              title="Refresh jobs"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        )}

        {/* Segmented pill switch */}
        <div className="bg-slate-100 p-1 rounded-2xl grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("pickups")}
            className={`py-2.5 rounded-xl text-[13px] font-bold transition-all ${
              activeTab === "pickups"
                ? "bg-slate-950 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Pickups ({jobsData.pickups?.length || 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("deliveries")}
            className={`py-2.5 rounded-xl text-[13px] font-bold transition-all ${
              activeTab === "deliveries"
                ? "bg-slate-950 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Deliveries ({jobsData.deliveries?.length || 0})
          </button>
        </div>

        {/* Job list or empty state */}
        {isLoading ? (
          <div className="bg-slate-50 rounded-3xl py-12 flex flex-col items-center justify-center text-slate-400 text-xs font-medium">
            <RefreshCw className="h-6 w-6 animate-spin mb-2 text-[#0b4fe8]" />
            Loading laundry requests...
          </div>
        ) : activeList.length === 0 ? (
          <div className="bg-[#e8effc]/70 rounded-3xl py-10 px-6 flex flex-col items-center justify-center text-center">
            <DriverTruckIllustration className="w-40 h-32 mb-2" />
            <p className="text-sm font-medium text-slate-500">
              {activeTab === "pickups"
                ? "No pending pickups right now."
                : "No pending deliveries right now."}
            </p>
            {isOnline && (
              <button
                type="button"
                onClick={() => loadJobs(true)}
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#0b4fe8] hover:underline"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh requests
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3 pb-2">
            {activeList.map((job) => {
              const targetAddress =
                activeTab === "pickups" ? job.pickupAddress : job.dropAddress || job.pickupAddress;
              const nextMeta = getNextStepMeta(job.status);
              const isBusy = busyJobId === job._id;
              const hasCoords =
                Number.isFinite(Number(targetAddress?.lat)) &&
                Number.isFinite(Number(targetAddress?.lng));
              const mapQuery = hasCoords
                ? `${targetAddress.lat},${targetAddress.lng}`
                : encodeURIComponent(formatAddress(targetAddress));

              return (
                <div
                  key={job._id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-[#0b4fe8]">
                          {job.bookingNumber}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {formatStatusLabel(job.status)}
                        </span>
                        {job.isAvailableBroadcast && (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            New Request
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 mt-1">
                        {job.serviceName || "Laundry Pickup & Drop"}
                      </h3>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-extrabold text-emerald-700">
                        Trip {formatInr(job.driverEarning || job.driverTripFee || 40)}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500 mt-0.5">
                        {job.paymentMode === "COD"
                          ? `COD ${formatInr(job.codAmount || job.totalAmount)}`
                          : "Paid Online"}
                      </div>
                    </div>
                  </div>

                  {/* Customer & Address */}
                  <div className="bg-slate-50 rounded-xl p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{job.customerName}</span>
                      {job.customerPhone && (
                        <a
                          href={`tel:${job.customerPhone}`}
                          className="inline-flex items-center gap-1 text-[#0b4fe8] font-bold hover:underline"
                        >
                          <Phone className="h-3.5 w-3.5" />
                          {formatDriverPhoneDisplay(job.customerPhone)}
                        </a>
                      )}
                    </div>
                    <div className="flex items-start gap-2 text-slate-600">
                      <MapPin className="h-3.5 w-3.5 text-[#0b4fe8] shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{formatAddress(targetAddress)}</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                      <span>
                        Slot:{" "}
                        <strong className="text-slate-700">
                          {(activeTab === "pickups" ? job.pickupSlot : job.dropSlot) ||
                            "As scheduled"}
                        </strong>
                      </span>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-[#0b4fe8] hover:underline"
                      >
                        <Navigation className="h-3 w-3" />
                        Directions
                      </a>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center gap-2 pt-1">
                    {job.isAvailableBroadcast ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openDeclineModal(job)}
                          className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                        >
                          Decline
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAccept(job._id)}
                          className="flex-[2] py-2.5 rounded-xl bg-[#0b4fe8] hover:bg-[#0943c7] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Accept Pickup
                        </button>
                      </>
                    ) : (
                      <>
                        {job.status === "pickup_assigned" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openDeclineModal(job)}
                            className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-60"
                          >
                            Decline
                          </button>
                        )}
                        {nextMeta ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusTrigger(job)}
                            className="flex-1 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                          >
                            <PackageCheck className="h-4 w-4" />
                            {nextMeta.label}
                          </button>
                        ) : (
                          <div className="flex-1 py-2 px-3 rounded-xl bg-blue-50 text-[#0b4fe8] text-xs font-semibold flex items-center justify-center gap-1.5">
                            <ShieldCheck className="h-4 w-4" />
                            At Laundry Hub — Awaiting Drop Dispatch
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      {actionModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={submitActionModal}
            className="w-full max-w-md bg-white rounded-3xl p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-950">
                {actionModal.type === "decline"
                  ? "Decline Pickup Request"
                  : actionModal.nextMeta?.label}
              </h3>
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {actionModal.type === "decline" ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-600">
                  Booking <strong>{actionModal.job.bookingNumber}</strong> will be returned to the
                  dispatch pool.
                </p>
                <textarea
                  rows={3}
                  value={modalNote}
                  onChange={(e) => setModalNote(e.target.value)}
                  placeholder="Reason for declining (e.g. vehicle issue, too far)"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-100 text-sm outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {actionModal.nextMeta?.otpLabel || "Verification OTP"}
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={modalOtp}
                    onChange={(e) => setModalOtp(e.target.value)}
                    placeholder="Enter 4-digit customer OTP if provided"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-100 text-sm outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                </div>

                {actionModal.nextMeta?.askWeight && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Collected Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={modalWeight}
                      onChange={(e) => setModalWeight(e.target.value)}
                      placeholder="e.g. 4.5"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-100 text-sm outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                    />
                  </div>
                )}

                {actionModal.nextMeta?.nextStatus === "delivered" &&
                  actionModal.job.paymentMode === "COD" && (
                    <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={modalCodCollected}
                        onChange={(e) => setModalCodCollected(e.target.checked)}
                        className="rounded border-amber-400"
                      />
                      <span>
                        Collected COD cash:{" "}
                        <strong>
                          {formatInr(actionModal.job.codAmount || actionModal.job.totalAmount)}
                        </strong>
                      </span>
                    </label>
                  )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Handover Note (optional)
                  </label>
                  <input
                    type="text"
                    value={modalNote}
                    onChange={(e) => setModalNote(e.target.value)}
                    placeholder="e.g. 2 laundry bags sealed"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-100 text-sm outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="flex-1 py-3 rounded-2xl bg-slate-100 text-xs font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyJobId === actionModal.job._id}
                className={`flex-[2] py-3 rounded-2xl text-xs font-bold text-white disabled:opacity-60 ${
                  actionModal.type === "decline" ? "bg-rose-600" : "bg-[#0b4fe8]"
                }`}
              >
                {busyJobId === actionModal.job._id ? "Saving..." : "Confirm"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default DriverJobs;
