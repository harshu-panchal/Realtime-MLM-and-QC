import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import {
  User,
  Mail,
  Phone,
  Store,
  Shield,
  Edit2,
  Save,
  X,
  Rocket,
  Globe,
  MapPin,
  CheckCircle,
  Image,
  Clock,
  Tag,
  Sparkles,
  Star,
  Upload,
  Trash2,
  Loader2,
  Truck,
  UserPlus,
} from "lucide-react";
import { sellerApi } from "../services/sellerApi";
import { useSettings } from "@core/context/SettingsContext";
import { toast } from "sonner";
import Card from "@shared/components/ui/Card";
import Button from "@shared/components/ui/Button";
import MapPicker from "../../../shared/components/MapPicker";
import PaymentDetailsCard from "../components/PaymentDetailsCard";

// Layout helper: label on the left, value on the right (stacks on very small screens).
const ProfileRow = ({ icon: Icon, label, alignTop, children }) => (
  <div
    className={`grid grid-cols-1 min-[420px]:grid-cols-[minmax(0,150px)_minmax(0,1fr)] sm:grid-cols-[220px_minmax(0,1fr)] gap-1 min-[420px]:gap-3 py-2.5 border-b border-slate-100 last:border-b-0 ${alignTop ? "min-[420px]:items-start" : "min-[420px]:items-center"}`}>
    <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-600 min-w-0">
      {Icon && <Icon size={16} className="text-slate-500 shrink-0" />}
      <span className="leading-snug">{label}</span>
    </div>
    <div className="min-w-0">{children}</div>
  </div>
);

const SellerProfile = () => {
  const { settings } = useSettings();
  const [profile, setProfile] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isMapOpen, setIsMapOpen] = useState(false);
  const [isRequestingTypeChange, setIsRequestingTypeChange] = useState(false);
  const [changeReason, setChangeReason] = useState("");
  const [isSubmittingChangeRequest, setIsSubmittingChangeRequest] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    shopName: "",
    phone: "",
    email: "",
    lat: null,
    lng: null,
    radius: 5,
    address: "",
    bannerImages: [],
    logo: "",
    deliveryTime: "15-25 mins",
    offerTitle: "20% OFF up to ₹50",
    offerSubtitle: "Use code WELCOME20 on orders above ₹199",
    category: "",
    rating: 4.4,
  });

  const logoInputRef = React.useRef(null);
  const bannerFileInputRef = React.useRef(null);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingBanners, setIsUploadingBanners] = useState(false);
  const MAX_BANNERS = 8;

  const handleFileUpload = async (file, targetField) => {
    if (!file) return;

    if (targetField === "logo") setIsUploadingLogo(true);

    try {
      const data = new FormData();
      data.append("file", file);
      const res = await sellerApi.uploadMedia(data);
      const uploadedUrl = res.data?.result?.secureUrl || res.data?.result?.url;

      if (uploadedUrl) {
        setFormData((prev) => ({ ...prev, [targetField]: uploadedUrl }));
        toast.success("Shop logo uploaded!");
      } else {
        throw new Error("No URL returned");
      }
    } catch (err) {
      const reader = new FileReader();
      reader.onload = (e) => {
        setFormData((prev) => ({ ...prev, [targetField]: e.target.result }));
        toast.success("Shop logo selected!");
      };
      reader.readAsDataURL(file);
    } finally {
      if (targetField === "logo") setIsUploadingLogo(false);
    }
  };

  const handleBannerFilesSelected = async (fileList) => {
    const remainingSlots = MAX_BANNERS - formData.bannerImages.length;
    const files = Array.from(fileList || []).slice(0, Math.max(remainingSlots, 0));
    if (files.length === 0) return;

    setIsUploadingBanners(true);
    try {
      const uploaded = await Promise.all(
        files.map(async (file) => {
          try {
            const data = new FormData();
            data.append("file", file);
            const res = await sellerApi.uploadMedia(data);
            return res.data?.result?.secureUrl || res.data?.result?.url || null;
          } catch (err) {
            return null;
          }
        })
      );
      const urls = uploaded.filter(Boolean);
      if (urls.length > 0) {
        setFormData((prev) => ({ ...prev, bannerImages: [...prev.bannerImages, ...urls] }));
        toast.success(`${urls.length} banner${urls.length > 1 ? "s" : ""} uploaded!`);
      }
      if (urls.length < files.length) {
        toast.error("Some banner images failed to upload");
      }
    } finally {
      setIsUploadingBanners(false);
    }
  };

  const handleRemoveBanner = (index) => {
    setFormData((prev) => ({
      ...prev,
      bannerImages: prev.bannerImages.filter((_, i) => i !== index),
    }));
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    try {
      const response = await sellerApi.getProfile();
      const data = response.data.result;
      setProfile(data);
      setFormData({
        name: data.name,
        shopName: data.shopName,
        phone: data.phone,
        email: data.email,
        lat: data.location?.coordinates[1] || null,
        lng: data.location?.coordinates[0] || null,
        radius: data.serviceRadius || 5,
        address: data.address || "",
        bannerImages:
          Array.isArray(data.bannerImages) && data.bannerImages.length > 0
            ? data.bannerImages
            : data.bannerImage
            ? [data.bannerImage]
            : [],
        logo: data.logo || "",
        deliveryTime: data.deliveryTime || "15-25 mins",
        offerTitle: data.offerTitle || "20% OFF up to ₹50",
        offerSubtitle: data.offerSubtitle || "Use code WELCOME20 on orders above ₹199",
        category: data.category || "",
        rating: data.rating || 4.4,
      });
    } catch (error) {
      toast.error("Failed to fetch profile");
    } finally {
      setIsLoading(false);
    }
  };

  const handleLocationSelect = (location) => {
    setFormData((prev) => ({
      ...prev,
      lat: location.lat,
      lng: location.lng,
      radius: location.radius,
      address: location.address,
    }));
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === "name") {
      // Disallow numbers in seller name
      const cleaned = value.replace(/[0-9]/g, "");
      setFormData({ ...formData, [name]: cleaned });
    } else if (name === "phone") {
      // Allow only digits, max 10 characters
      const digitsOnly = value.replace(/[^0-9]/g, "").slice(0, 10);
      setFormData({ ...formData, [name]: digitsOnly });
    } else if (name === "email") {
      // Trim spaces, keep as-is otherwise; HTML5 type=email will help validate shape
      setFormData({ ...formData, [name]: value.trimStart() });
    } else {
      setFormData({ ...formData, [name]: value });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Basic phone validation: must be exactly 10 digits
    if (!/^[0-9]{10}$/.test(formData.phone)) {
      toast.error("Please enter a valid 10-digit phone number.");
      return;
    }
    // Basic email validation
    if (!formData.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      toast.error("Please enter a valid email address.");
      return;
    }
    setIsSaving(true);
    try {
      const payload = {
        ...formData,
        lat: formData.lat,
        lng: formData.lng,
        radius: formData.radius,
      };
      await sellerApi.updateProfile(payload);
      toast.success("Profile updated successfully");
      setIsEditing(false);
      fetchProfile();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to update profile");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRequestBusinessTypeChange = async () => {
    const requestedType = profile?.businessType === "ecommerce" ? "quick_commerce" : "ecommerce";
    setIsSubmittingChangeRequest(true);
    try {
      await sellerApi.requestBusinessTypeChange({ requestedType, reason: changeReason });
      toast.success("Change request submitted for admin review");
      setIsRequestingTypeChange(false);
      setChangeReason("");
      fetchProfile();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to submit change request");
    } finally {
      setIsSubmittingChangeRequest(false);
    }
  };

  // ---- Free Delivery + own delivery boys ----
  const [deliveryBoys, setDeliveryBoys] = useState([]);
  const [isTogglingFreeDelivery, setIsTogglingFreeDelivery] = useState(false);
  const [isAddingRider, setIsAddingRider] = useState(false);
  const [showRiderForm, setShowRiderForm] = useState(false);
  const [riderForm, setRiderForm] = useState({ name: "", phone: "", vehicleType: "bike", vehicleNumber: "" });

  const fetchDeliveryBoys = async () => {
    try {
      const res = await sellerApi.getDeliveryBoys();
      setDeliveryBoys(Array.isArray(res.data?.results) ? res.data.results : Array.isArray(res.data?.result) ? res.data.result : []);
    } catch {
      setDeliveryBoys([]);
    }
  };

  useEffect(() => {
    if (profile?.freeDelivery) fetchDeliveryBoys();
  }, [profile?.freeDelivery]);

  const toggleFreeDelivery = async () => {
    const next = !profile?.freeDelivery;
    setIsTogglingFreeDelivery(true);
    try {
      await sellerApi.updateProfile({ freeDelivery: next });
      setProfile((prev) => ({ ...prev, freeDelivery: next }));
      toast.success(next ? "Free Delivery turned ON" : "Free Delivery turned OFF");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to update Free Delivery");
    } finally {
      setIsTogglingFreeDelivery(false);
    }
  };

  const [isTogglingTakeaway, setIsTogglingTakeaway] = useState(false);
  const toggleTakeaway = async () => {
    const next = profile?.takeawayEnabled === false;
    setIsTogglingTakeaway(true);
    try {
      await sellerApi.updateProfile({ takeawayEnabled: next });
      setProfile((prev) => ({ ...prev, takeawayEnabled: next }));
      toast.success(next ? "Takeaway turned ON" : "Takeaway turned OFF");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to update Takeaway");
    } finally {
      setIsTogglingTakeaway(false);
    }
  };

  const handleAddRider = async (e) => {
    e.preventDefault();
    if (riderForm.name.trim().length < 2) return toast.error("Enter delivery boy name");
    if (!/^[6-9]\d{9}$/.test(riderForm.phone)) return toast.error("Enter a valid 10-digit mobile number");
    setIsAddingRider(true);
    try {
      await sellerApi.addDeliveryBoy(riderForm);
      toast.success("Delivery boy added. He can log in to the Delivery app with this number.");
      setRiderForm({ name: "", phone: "", vehicleType: "bike", vehicleNumber: "" });
      setShowRiderForm(false);
      fetchDeliveryBoys();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to add delivery boy");
    } finally {
      setIsAddingRider(false);
    }
  };

  const handleRemoveRider = async (rider) => {
    if (!window.confirm(`Remove ${rider.name} (${rider.phone})? He will no longer be able to log in.`)) return;
    try {
      await sellerApi.removeDeliveryBoy(rider._id || rider.id);
      toast.success("Delivery boy removed");
      fetchDeliveryBoys();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to remove delivery boy");
    }
  };

  const toggleStatus = async () => {
    try {
      const newStatus = !profile.isActive;
      await sellerApi.updateProfile({ isActive: newStatus });
      setProfile((prev) => ({ ...prev, isActive: newStatus }));
      toast.success(`Shop is now ${newStatus ? "Active" : "Inactive"}`);
    } catch (error) {
      toast.error("Failed to update shop status");
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900"></div>
      </div>
    );
  }

  const cardCls = "bg-white rounded-2xl border border-slate-200 shadow-sm";
  const fieldCls = isEditing
    ? "w-full min-w-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold text-slate-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all"
    : "w-full min-w-0 px-0 py-1 bg-transparent border border-transparent text-sm font-semibold text-slate-800 outline-none disabled:opacity-100 disabled:text-slate-800 cursor-default";

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-8">
      {/* Header Section */}
      <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 text-white shadow-lg p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
            {/* Avatar */}
            <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-white p-1 shadow-lg shrink-0">
              <div className="h-full w-full rounded-xl bg-slate-50 flex items-center justify-center overflow-hidden">
                {profile?.logo ? (
                  <img src={profile.logo} alt={profile?.shopName || "Store"} className="h-full w-full object-cover" />
                ) : (
                  <span className="text-3xl sm:text-4xl font-black text-slate-900">
                    {profile?.name?.charAt(0)}
                  </span>
                )}
              </div>
            </div>

            {/* Info Block */}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="px-2.5 py-0.5 bg-sky-500 text-white text-[10px] font-bold uppercase tracking-wider rounded-md">
                  {profile?.role}
                </span>
                <button
                  onClick={toggleStatus}
                  className={`flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-md transition-all active:scale-95 ${
                    profile?.isActive ? "bg-emerald-500 text-white" : "bg-rose-500 text-white"
                  }`}>
                  <span
                    className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                      profile?.isActive ? "bg-emerald-100" : "bg-rose-100"
                    }`}
                  />
                  {profile?.isActive ? "Active" : "Inactive"}
                </button>
              </div>
              <h1 className="text-xl sm:text-2xl font-black text-white leading-tight break-words">
                {profile?.name}
              </h1>
              <p className="text-sm text-white/70 font-semibold truncate">
                {profile?.shopName}
              </p>
            </div>
          </div>

          {/* Action Button */}
          <div className="w-full sm:w-auto shrink-0">
            {!isEditing ? (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white text-slate-900 text-sm font-bold shadow hover:bg-slate-100 transition-colors">
                <Edit2 size={16} /> Edit Profile
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  aria-label="Cancel editing"
                  className="h-11 w-11 shrink-0 flex items-center justify-center rounded-xl bg-white/10 text-white border border-white/20 hover:bg-white hover:text-slate-900 transition-colors">
                  <X size={20} />
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={isSaving}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 h-11 rounded-xl bg-white text-slate-900 text-sm font-bold shadow hover:bg-slate-100 transition-colors disabled:opacity-60">
                  {isSaving ? (
                    "Updating..."
                  ) : (
                    <>
                      <Save size={16} /> Save Changes
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Business Profile */}
      <div className={cardCls}>
        <div className="flex items-center gap-2 px-4 sm:px-5 py-3 border-b border-slate-100">
          <Store size={20} className="text-sky-600" />
          <h3 className="text-base sm:text-lg font-black text-slate-900">Business Profile</h3>
        </div>
        <form className="px-4 sm:px-5 py-1">
          <ProfileRow icon={User} label="Seller Identity">
            <input
              type="text"
              name="name"
              maxLength={50}
              pattern="[a-zA-Z\s]*"
              value={formData.name}
              onChange={(e) => {
                  e.target.value = e.target.value.replace(/[^a-zA-Z\s]/g, '');
                  handleChange(e);
              }}
              disabled={!isEditing}
              className={fieldCls}
            />
          </ProfileRow>
          <ProfileRow icon={Store} label="Store Name">
            <input
              type="text"
              name="shopName"
              value={formData.shopName}
              onChange={handleChange}
              disabled={!isEditing}
              className={fieldCls}
            />
          </ProfileRow>
          <ProfileRow icon={Phone} label="Contact Number">
            <input
              type="tel"
              name="phone"
              value={formData.phone}
              onChange={handleChange}
              disabled={!isEditing}
              className={fieldCls}
            />
          </ProfileRow>
          <ProfileRow icon={Mail} label="Email Address">
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              disabled={!isEditing}
              className={fieldCls}
            />
          </ProfileRow>
        </form>
      </div>

      {/* Location & Radius Settings */}
      <div className={cardCls}>
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin size={20} className="text-sky-600 shrink-0" />
            <h3 className="text-base sm:text-lg font-black text-slate-900">Location & Service Settings</h3>
          </div>
          {!isEditing && (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-xs font-bold hover:bg-sky-100 transition-colors shrink-0">
              <Edit2 size={13} /> Manage
            </button>
          )}
        </div>
        <div className="px-4 sm:px-5 py-1">
          <ProfileRow icon={MapPin} label={formData.lat ? "Store Location" : "Location Not Defined"} alignTop>
            <div className="flex flex-col sm:flex-row sm:items-start gap-2">
              <p className="flex-1 min-w-0 text-sm font-semibold text-slate-800 leading-relaxed">
                {formData.address ||
                  "Click change to precisely mark your shop location on the map for delivery accuracy."}
              </p>
              {isEditing && (
                <button
                  type="button"
                  onClick={() => setIsMapOpen(true)}
                  className="w-fit px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-bold hover:border-slate-900 transition-colors whitespace-nowrap">
                  Change Pin
                </button>
              )}
            </div>
          </ProfileRow>
          {formData.lat && (
            <>
              <ProfileRow icon={Globe} label="Service Radius">
                <span className="text-sm font-bold text-slate-900">{formData.radius} KM</span>
              </ProfileRow>
              <ProfileRow icon={MapPin} label="Latitude">
                <span className="text-sm font-semibold text-slate-800 tabular-nums">{formData.lat.toFixed(6)}</span>
              </ProfileRow>
              <ProfileRow icon={MapPin} label="Longitude">
                <span className="text-sm font-semibold text-slate-800 tabular-nums">{formData.lng.toFixed(6)}</span>
              </ProfileRow>
            </>
          )}
        </div>
        <div className="mx-4 sm:mx-5 mb-4 flex items-start gap-2 p-3 bg-amber-50 rounded-xl border border-amber-100">
          <Shield size={15} className="text-amber-600 mt-0.5 shrink-0" />
          <p className="text-xs text-amber-700 font-medium leading-relaxed">
            Your shop location and service radius determine which
            customers can view your products. Ensure the marker is placed
            exactly at your physical storefront for accurate delivery
            assignments.
          </p>
        </div>
      </div>

      {/* Storefront Branding & Promotions */}
      <div className={cardCls}>
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3 border-b border-slate-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles size={20} className="text-amber-500 shrink-0" />
              <h3 className="text-base sm:text-lg font-black text-slate-900">Storefront Branding & Promotions</h3>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 font-medium mt-0.5">
              Customize your cover banner, store logo, estimated delivery time, and active deal strips shown on customer app cards & storefront.
            </p>
          </div>
          {!isEditing && (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-xs font-bold hover:bg-sky-100 transition-colors shrink-0 whitespace-nowrap">
              <Edit2 size={13} /> Edit Branding
            </button>
          )}
        </div>

        <div className="px-4 sm:px-5 py-1">
          {/* Storefront Cover Banners (Carousel) */}
          <ProfileRow icon={Image} label="Storefront Cover Banners (Carousel)" alignTop>
            <input
              type="file"
              ref={bannerFileInputRef}
              accept="image/*"
              multiple
              onChange={(e) => {
                handleBannerFilesSelected(e.target.files);
                e.target.value = "";
              }}
              className="hidden"
            />
            <p className="text-[11px] font-semibold text-slate-400 mb-2">
              Add up to {MAX_BANNERS} images — customers see them as a rotating carousel on your storefront page.
            </p>
            <div className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
              {formData.bannerImages.map((url, index) => (
                <div
                  key={`${url}-${index}`}
                  className="relative w-32 sm:w-40 aspect-video shrink-0 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 group"
                >
                  <img src={url} alt={`Banner ${index + 1}`} className="w-full h-full object-cover" />
                  {isEditing && (
                    <button
                      type="button"
                      onClick={() => handleRemoveBanner(index)}
                      className="absolute top-1.5 right-1.5 p-1.5 bg-black/60 text-white rounded-lg opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-rose-600"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                  {index === 0 && (
                    <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 bg-black/60 text-white text-[9px] font-black uppercase tracking-wider rounded-md">
                      Cover
                    </span>
                  )}
                </div>
              ))}

              {isEditing && formData.bannerImages.length < MAX_BANNERS && (
                <button
                  type="button"
                  disabled={isUploadingBanners}
                  onClick={() => bannerFileInputRef.current?.click()}
                  className="w-32 sm:w-40 aspect-video shrink-0 rounded-xl border-2 border-dashed border-slate-300 hover:border-primary bg-slate-50 flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50"
                >
                  {isUploadingBanners ? (
                    <>
                      <Loader2 className="animate-spin text-slate-700" size={18} />
                      <span className="text-[10px] font-bold text-slate-600">Uploading...</span>
                    </>
                  ) : (
                    <>
                      <Upload size={16} className="text-slate-500" />
                      <span className="text-[10px] font-black text-slate-600">Add Banner</span>
                    </>
                  )}
                </button>
              )}
            </div>
            {formData.bannerImages.length === 0 && !isEditing && (
              <p className="text-xs text-slate-400 font-medium italic">No banners added yet.</p>
            )}
          </ProfileRow>

          {/* Shop Logo File Upload */}
          <ProfileRow icon={Store} label="Shop Logo Image File">
            <input
              type="file"
              ref={logoInputRef}
              accept="image/*"
              onChange={(e) => handleFileUpload(e.target.files?.[0], "logo")}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
                {formData.logo ? (
                  <img src={formData.logo} alt="Logo" className="w-full h-full object-cover" />
                ) : (
                  <Store size={24} className="text-slate-300" />
                )}
              </div>
              {isUploadingLogo ? (
                <div className="flex items-center gap-2">
                  <Loader2 className="animate-spin text-slate-700" size={16} />
                  <span className="text-xs font-bold text-slate-600">Uploading logo...</span>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    disabled={!isEditing}
                    onClick={() => logoInputRef.current?.click()}
                    className="flex items-center gap-1.5 w-fit px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-xs font-bold hover:bg-sky-100 transition-colors disabled:opacity-50"
                  >
                    <Upload size={13} /> Select Logo File
                  </button>
                  {formData.logo && isEditing && (
                    <button
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, logo: "" }))}
                      className="text-[11px] font-bold text-rose-600 hover:underline w-fit"
                    >
                      Remove Logo
                    </button>
                  )}
                </div>
              )}
            </div>
          </ProfileRow>

          <ProfileRow icon={Clock} label="Estimated Delivery Time">
            <input
              type="text"
              name="deliveryTime"
              placeholder="e.g. 15-25 mins"
              value={formData.deliveryTime}
              onChange={handleChange}
              disabled={!isEditing}
              className={fieldCls}
            />
          </ProfileRow>
          <ProfileRow icon={Tag} label="Active Offer Title">
            <input
              type="text"
              name="offerTitle"
              placeholder="e.g. 20% OFF up to ₹50"
              value={formData.offerTitle}
              onChange={handleChange}
              disabled={!isEditing}
              className={fieldCls}
            />
          </ProfileRow>
          <ProfileRow icon={Tag} label="Offer Details / Promo Code">
            <input
              type="text"
              name="offerSubtitle"
              placeholder="e.g. Use code WELCOME20 on orders above ₹199"
              value={formData.offerSubtitle}
              onChange={handleChange}
              disabled={!isEditing}
              className={fieldCls}
            />
          </ProfileRow>
          <ProfileRow icon={Sparkles} label="Store Tagline / Category">
            <input
              type="text"
              name="category"
              placeholder="e.g. Grocery & Supermarket"
              value={formData.category}
              onChange={handleChange}
              disabled={!isEditing}
              className={fieldCls}
            />
          </ProfileRow>
          <ProfileRow icon={Star} label="Display Rating">
            <input
              type="number"
              step="0.1"
              min="1.0"
              max="5.0"
              name="rating"
              placeholder="e.g. 4.4"
              value={formData.rating}
              onChange={handleChange}
              disabled={!isEditing}
              className={fieldCls}
            />
          </ProfileRow>
        </div>
      </div>

      {/* Security & Trust */}
      <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 shadow-lg p-3 sm:p-4">
        <div className="flex items-center gap-2 px-1 pb-3">
          <Shield size={20} className="text-white" />
          <h3 className="text-base sm:text-lg font-black text-white">Security & Trust</h3>
        </div>
        <div className="bg-white rounded-xl px-3 sm:px-4 py-1">
          <ProfileRow icon={CheckCircle} label="Verification">
            <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${profile?.isVerified ? "bg-emerald-600 text-white" : "bg-amber-100 text-amber-700"}`}>
              {profile?.isVerified
                ? "Verified Merchant"
                : "Verification Pending"}
            </span>
          </ProfileRow>
          <ProfileRow icon={Rocket} label="Partner Tier">
            <span className="text-sm font-semibold text-slate-800">Standard Growth</span>
          </ProfileRow>
          <ProfileRow icon={Tag} label="Platform Commission">
            <span className="text-sm font-bold text-slate-900">
              {profile?.commissionValue != null ? `${profile.commissionValue}%` : "Default (10%)"}
            </span>
          </ProfileRow>
          <ProfileRow icon={Sparkles} label="Onboarding Fee">
            <span className="text-sm font-bold text-slate-900">
              ₹{profile?.onboardingPayment?.amount ?? 1000}{" "}
              <span className={`text-xs font-bold ${profile?.onboardingPayment?.status === "completed" ? "text-emerald-600" : profile?.onboardingPayment?.status === "exempt" ? "text-indigo-600" : "text-amber-600"}`}>
                ({profile?.onboardingPayment?.status === "completed" ? "Paid" : profile?.onboardingPayment?.status === "exempt" ? "Exempt" : "Pending"})
              </span>
            </span>
          </ProfileRow>
          <ProfileRow icon={Clock} label="Daily Subscription">
            <span className="text-sm font-bold text-slate-900">
              ₹{Number(profile?.dailySubscriptionFee) || Number(settings?.sellerSubscriptionFee) || 0} / order day
            </span>
          </ProfileRow>
          {/* Dedicated Legal & Privacy Policy Link */}
          <a
            href="/seller/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-3 py-3 group"
          >
            <span className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700">
              <Shield size={16} className="text-slate-500" />
              Seller Privacy Policy
            </span>
            <span className="text-xs font-bold text-sky-600 group-hover:underline">
              View &rarr;
            </span>
          </a>
        </div>
      </div>

      {/* Business Type */}
      <div className={`${cardCls} p-4 sm:p-5`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-sky-50 flex items-center justify-center shrink-0">
              {profile?.businessType === "ecommerce" ? (
                <Globe size={20} className="text-sky-600" />
              ) : (
                <Rocket size={20} className="text-sky-600" />
              )}
            </div>
            <div className="min-w-0">
              <h4 className="text-sm sm:text-base font-black text-slate-900">Business Type</h4>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500">
                Currently registered as{" "}
                <span className="font-bold text-slate-800">
                  {profile?.businessType === "ecommerce" ? "E-commerce" : "Quick Commerce"}
                </span>
              </p>
            </div>
          </div>
          {profile?.businessTypeChangeRequest?.status !== "pending" && !isRequestingTypeChange && (
            <button
              type="button"
              onClick={() => setIsRequestingTypeChange(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-xs font-bold hover:bg-sky-100 transition-colors shrink-0 whitespace-nowrap">
              Request Change
            </button>
          )}
        </div>

        {profile?.businessTypeChangeRequest?.status === "pending" ? (
          <div className="mt-3 p-3 rounded-xl bg-amber-50 text-amber-700 text-xs font-bold">
            Change to{" "}
            {profile.businessTypeChangeRequest.requestedType === "ecommerce"
              ? "E-commerce"
              : "Quick Commerce"}{" "}
            pending admin review.
          </div>
        ) : isRequestingTypeChange ? (
          <div className="mt-3 space-y-3">
            <p className="text-xs font-semibold text-slate-500">
              Request to switch to{" "}
              <span className="font-bold text-slate-800">
                {profile?.businessType === "ecommerce" ? "Quick Commerce" : "E-commerce"}
              </span>
              . Subject to admin approval.
            </p>
            <textarea
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              placeholder="Reason (optional)"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none resize-none focus:border-primary"
              rows={2}
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsRequestingTypeChange(false)}
                disabled={isSubmittingChangeRequest}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleRequestBusinessTypeChange}
                isLoading={isSubmittingChangeRequest}
              >
                Submit Request
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Takeaway (customer collects from shop) */}
      <div className={`${cardCls} p-4 sm:p-5`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-sky-50 flex items-center justify-center shrink-0">
              <Store size={20} className="text-sky-600" />
            </div>
            <div className="min-w-0">
              <h4 className="text-sm sm:text-base font-black text-slate-900">Takeaway</h4>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500">Customers can collect orders from your shop</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={profile?.takeawayEnabled !== false}
            disabled={isTogglingTakeaway}
            onClick={toggleTakeaway}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${profile?.takeawayEnabled !== false ? "bg-emerald-500" : "bg-slate-300"}`}
          >
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${profile?.takeawayEnabled !== false ? "left-6" : "left-1"}`} />
          </button>
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed mt-2 sm:pl-[52px]">
          Takeaway orders: accept → set status "Ready for Pickup" → "Picked Up" when the customer collects.
        </p>
      </div>

      {/* Free Delivery + own delivery boys */}
      <div className={`${cardCls} p-4 sm:p-5`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-sky-50 flex items-center justify-center shrink-0">
              <Truck size={20} className="text-sky-600" />
            </div>
            <div className="min-w-0">
              <h4 className="text-sm sm:text-base font-black text-slate-900">Free Delivery</h4>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500">Deliver with your own delivery boys</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!!profile?.freeDelivery}
            disabled={isTogglingFreeDelivery}
            onClick={toggleFreeDelivery}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${profile?.freeDelivery ? "bg-emerald-500" : "bg-slate-300"}`}
          >
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${profile?.freeDelivery ? "left-6" : "left-1"}`} />
          </button>
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed mt-2 sm:pl-[52px]">
          When ON, customers pay ₹0 delivery fee on your items and your orders go only to the delivery boys you add below.
        </p>

        {profile?.freeDelivery && (
          <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <UserPlus size={18} className="text-sky-600" />
                <h4 className="text-sm sm:text-base font-black text-slate-900">
                  My Delivery Boys ({deliveryBoys.length})
                </h4>
              </div>
              {!showRiderForm && (
                <button
                  type="button"
                  onClick={() => setShowRiderForm(true)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-xs font-bold hover:bg-sky-100 transition-colors">
                  <UserPlus size={13} /> Add
                </button>
              )}
            </div>

            {showRiderForm && (
              <form onSubmit={handleAddRider} className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-100">
                <input
                  value={riderForm.name}
                  onChange={(e) => setRiderForm({ ...riderForm, name: e.target.value })}
                  placeholder="Full name"
                  className="w-full px-3 py-2 bg-white rounded-lg text-sm font-medium outline-none border border-slate-200 focus:border-primary"
                />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={riderForm.phone}
                  onChange={(e) => setRiderForm({ ...riderForm, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2 bg-white rounded-lg text-sm font-medium outline-none border border-slate-200 focus:border-primary"
                />
                <div className="flex gap-2">
                  <select
                    value={riderForm.vehicleType}
                    onChange={(e) => setRiderForm({ ...riderForm, vehicleType: e.target.value })}
                    className="flex-1 min-w-0 px-3 py-2 bg-white rounded-lg text-sm font-medium outline-none border border-slate-200"
                  >
                    <option value="bike">Bike</option>
                    <option value="scooter">Scooter</option>
                    <option value="cycle">Cycle</option>
                  </select>
                  <input
                    value={riderForm.vehicleNumber}
                    onChange={(e) => setRiderForm({ ...riderForm, vehicleNumber: e.target.value.toUpperCase() })}
                    placeholder="Vehicle no. (optional)"
                    className="flex-1 min-w-0 px-3 py-2 bg-white rounded-lg text-sm font-medium outline-none border border-slate-200"
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowRiderForm(false)} disabled={isAddingRider}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" isLoading={isAddingRider}>
                    Add Delivery Boy
                  </Button>
                </div>
              </form>
            )}

            {deliveryBoys.length === 0 && !showRiderForm ? (
              <div className="p-3 rounded-xl bg-amber-50 text-amber-700 text-xs font-bold">
                No delivery boys added yet. Add at least one, otherwise your orders will not be picked up.
              </div>
            ) : (
              deliveryBoys.map((rider) => (
                <div key={rider._id || rider.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-100 bg-slate-50/50">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-full bg-sky-100 text-sky-600 flex items-center justify-center shrink-0">
                      <User size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{rider.name}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {rider.phone} • {rider.vehicleType}{rider.vehicleNumber ? ` • ${rider.vehicleNumber}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${rider.isOnline ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                      {rider.isOnline ? "Online" : "Offline"}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveRider(rider)}
                      title="Remove"
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Payment details: customers pay the shop directly (QR / UPI / bank) */}
      <PaymentDetailsCard />

      {isMapOpen && (
        <MapPicker
          isOpen={isMapOpen}
          onClose={() => setIsMapOpen(false)}
          onConfirm={handleLocationSelect}
          initialLocation={
            formData.lat ? { lat: formData.lat, lng: formData.lng } : null
          }
          initialRadius={formData.radius}
        />
      )}
    </div>
  );
};

export default SellerProfile;
