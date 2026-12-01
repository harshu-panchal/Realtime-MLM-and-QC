import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  MapPin,
  Phone,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@core/context/AuthContext";
import { STORAGE_KEYS } from "@core/utils/storageKeys";
import { getJSON, setJSON } from "@core/utils/storage";
import { driverApi } from "../services/driverApi";
import {
  formatDriverPhoneDisplay,
  formatDriverVehicleType,
  getVerificationStatusMeta,
} from "../utils/driverFormatting";

async function reverseGeocodeArea(lat, lng) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
    );
    if (!res.ok) return null;
    const data = await res.json();
    const addr = data?.address || {};
    const area = addr.suburb || addr.neighbourhood || addr.road || "";
    const city = addr.city || addr.town || addr.state_district || "";
    return {
      address: data?.display_name || "",
      currentArea: [area, city].filter(Boolean).join(" · "),
      city,
    };
  } catch {
    return null;
  }
}

const DriverProfile = () => {
  const navigate = useNavigate();
  const { user, logout, refreshUser, updateUser } = useAuth();
  const [isRefreshingLoc, setIsRefreshingLoc] = useState(false);
  const [isHelplineOpen, setIsHelplineOpen] = useState(false);

  useEffect(() => {
    refreshUser?.();
  }, [refreshUser]);

  const coords = user?.location?.coordinates;
  const savedLoc = getJSON(STORAGE_KEYS.DRIVER_LAST_LOCATION);
  const lng = Array.isArray(coords) && coords.length === 2 ? Number(coords[0]) : savedLoc?.lng ?? null;
  const lat = Array.isArray(coords) && coords.length === 2 ? Number(coords[1]) : savedLoc?.lat ?? null;

  const verificationMeta = getVerificationStatusMeta(user?.verificationStatus || "incomplete");
  const isVerified = user?.verificationStatus === "approved" && user?.isVerified;
  const initialLetter = String(user?.name || "D").trim().charAt(0).toUpperCase();

  const handleRefreshLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Location is not supported on this device");
      return;
    }
    setIsRefreshingLoc(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const nextLat = Number(pos.coords.latitude.toFixed(5));
          const nextLng = Number(pos.coords.longitude.toFixed(5));
          const geo = await reverseGeocodeArea(nextLat, nextLng);
          const payload = {
            lat: nextLat,
            lng: nextLng,
            ...(geo?.address ? { address: geo.address } : {}),
            ...(geo?.currentArea ? { currentArea: geo.currentArea } : {}),
            ...(geo?.city ? { city: geo.city } : {}),
          };
          const res = await driverApi.updateLocation(payload);
          const updated = res.data?.result;
          if (updated) {
            updateUser(updated);
          }
          setJSON(STORAGE_KEYS.DRIVER_LAST_LOCATION, {
            lat: nextLat,
            lng: nextLng,
            updatedAt: Date.now(),
          });
          toast.success("Location updated");
        } catch (error) {
          toast.error(error.response?.data?.message || "Failed to save location");
        } finally {
          setIsRefreshingLoc(false);
        }
      },
      (err) => {
        setIsRefreshingLoc(false);
        toast.error(err.message || "Unable to fetch GPS location");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="min-h-full bg-white pb-6">
      {/* Top Bar */}
      <div className="flex items-center gap-3 px-4 pt-5 pb-3">
        <button
          type="button"
          onClick={() => navigate("/driver/jobs")}
          className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800"
          aria-label="Back to Jobs"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <h1 className="text-[19px] font-bold text-slate-950">My profile</h1>
      </div>

      <div className="px-4 space-y-5">
        {/* Driver Avatar & Identity */}
        <div className="flex items-center gap-4 pt-1">
          <div className="w-16 h-16 rounded-full bg-[#0b4fe8] text-white flex items-center justify-center text-2xl font-bold shrink-0">
            {initialLetter}
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-950 truncate">
              {user?.name || "Driver Partner"}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {formatDriverPhoneDisplay(user?.phone)}
            </p>
          </div>
        </div>

        {/* Identity Verification card */}
        <Link
          to="/driver/verification"
          className="bg-slate-50 hover:bg-slate-100/80 border border-slate-100 rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                isVerified
                  ? "bg-[#0d7c59] text-white"
                  : user?.verificationStatus === "rejected"
                    ? "bg-rose-600 text-white"
                    : "bg-[#0b4fe8] text-white"
              }`}
            >
              {isVerified ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <ShieldAlert className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-950">Identity verification</div>
              <div className="text-xs text-slate-500 truncate mt-0.5">
                {verificationMeta.subtitle}
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
        </Link>

        {/* Current Location Card */}
        <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0b4fe8]">
              <MapPin className="h-3.5 w-3.5" />
              <span>Current location</span>
            </div>
            <button
              type="button"
              onClick={handleRefreshLocation}
              disabled={isRefreshingLoc}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#0b4fe8] hover:underline disabled:opacity-60"
            >
              {isRefreshingLoc && <RefreshCw className="h-3 w-3 animate-spin" />}
              {isRefreshingLoc ? "Updating..." : "Refresh"}
            </button>
          </div>

          <p className="text-[13px] font-semibold text-slate-900 leading-relaxed">
            {user?.address || "Tap Refresh to update your live dispatch location."}
          </p>

          {(user?.currentArea || user?.city) && (
            <p className="text-xs text-slate-500">
              {user.currentArea || user.city}
            </p>
          )}

          {Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) && (
            <p className="text-[11px] font-mono text-slate-400">
              GPS: {lat.toFixed(5)}, {lng.toFixed(5)}
            </p>
          )}
        </div>

        {/* Vehicle Details */}
        <div className="space-y-2">
          <h3 className="text-[15px] font-bold text-slate-950">Details</h3>
          <div className="bg-slate-50 border border-slate-100 rounded-2xl divide-y divide-slate-200/70">
            <div className="px-4 py-3.5 flex items-center justify-between text-[13px]">
              <span className="text-slate-500">Vehicle</span>
              <span className="font-bold text-slate-950">
                {formatDriverVehicleType(user?.vehicleType)}
              </span>
            </div>
            <div className="px-4 py-3.5 flex items-center justify-between text-[13px]">
              <span className="text-slate-500">Number plate</span>
              <span className="font-bold text-slate-950">
                {user?.vehicleNumber || "Not added"}
              </span>
            </div>
          </div>
        </div>

        {/* Help & Policies */}
        <div className="space-y-2">
          <h3 className="text-[15px] font-bold text-slate-950">Help &amp; Policies</h3>
          <div className="bg-slate-50 border border-slate-100 rounded-2xl divide-y divide-slate-200/70">
            <button
              type="button"
              onClick={() => setIsHelplineOpen(true)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-100/70 transition-colors rounded-t-2xl"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-100/70 text-[#0b4fe8] flex items-center justify-center shrink-0">
                  <Phone className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-slate-950">
                    Driver helpline &amp; support
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    Dispatch desk, WhatsApp &amp; partner FAQs
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
            </button>

            <Link
              to="/driver/terms"
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-100/70 transition-colors rounded-b-2xl"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-100/70 text-[#0b4fe8] flex items-center justify-center shrink-0">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-slate-950">
                    Terms, conditions &amp; privacy
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    Partner guidelines &amp; location policy
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
            </Link>
          </div>
        </div>

        {/* Log out */}
        <button
          type="button"
          onClick={logout}
          className="w-full py-3.5 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold text-sm transition-colors"
        >
          Log out
        </button>
      </div>

      {/* Partner Helpline Modal */}
      {isHelplineOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PhoneCall className="h-5 w-5 text-[#0b4fe8]" />
                <h3 className="text-base font-bold text-slate-950">Driver Partner Helpline</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsHelplineOpen(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Need help with document verification, pickup routing, COD cash deposit, or hub drop?
              Reach our laundry dispatch desk daily from 7 AM to 10 PM.
            </p>
            <div className="bg-slate-50 rounded-2xl p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Dispatch Desk</span>
                <a href="tel:+911800123456" className="font-bold text-[#0b4fe8]">
                  +91 1800-123-456
                </a>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Partner Support</span>
                <span className="font-semibold text-slate-800">drivers@realtimelaundry.in</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsHelplineOpen(false)}
              className="w-full py-2.5 rounded-2xl bg-slate-950 text-white text-xs font-bold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default DriverProfile;
