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
import { toast } from "sonner";
import Card from "@shared/components/ui/Card";
import Button from "@shared/components/ui/Button";
import MapPicker from "../../../shared/components/MapPicker";
import PaymentDetailsCard from "../components/PaymentDetailsCard";

const SellerProfile = () => {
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

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-8 font-['Outfit']">
      {/* Header Section */}
      <div className="relative mb-24 px-4">
        {/* Banner Background */}
        <div className="bg-linear-to-r from-slate-900 via-slate-950 to-black h-64 rounded-lg shadow-2xl relative overflow-hidden">
          <div className="absolute inset-0 opacity-20">
            <div className="absolute top-0 left-0 w-64 h-64 bg-white/10 rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
            <div className="absolute bottom-0 right-0 w-96 h-96 bg-slate-500/10 rounded-full blur-3xl translate-x-1/2 translate-y-1/2" />
          </div>
        </div>

        {/* Profile Info Row */}
        <div className="absolute bottom-8 left-4 right-4 md:left-8 md:right-8 lg:left-12 lg:right-12 grid grid-cols-1 md:grid-cols-[176px_minmax(0,1fr)_auto] items-center md:items-end gap-6 md:gap-8">
          {/* Avatar Container */}
          <div className="h-44 w-44 rounded-full bg-white p-2 shadow-[0_30px_70px_rgba(0,0,0,0.15)] flex-shrink-0 mx-auto md:mx-0">
            <div className="h-full w-full rounded-full bg-slate-50 flex items-center justify-center border-4 border-slate-50">
              <span className="text-7xl font-black text-slate-900">
                {profile?.name?.charAt(0)}
              </span>
            </div>
          </div>

          {/* Info Block */}
          <div className="min-w-0 pb-2 md:pb-4 text-center md:text-left">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 mb-3">
              <span className="px-4 py-1.5 bg-white/10 backdrop-blur-xl text-white text-[10px] font-black uppercase tracking-[2px] rounded-full border border-white/20">
                {profile?.role}
              </span>
              <button
                onClick={toggleStatus}
                className={`group flex items-center gap-2 px-4 py-1.5 text-[10px] font-black uppercase tracking-[2px] rounded-full border transition-all hover:scale-105 active:scale-95 ${
                  profile?.isActive
                    ? "bg-emerald-500 text-white border-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.4)]"
                    : "bg-rose-500 text-white border-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.4)]"
                }`}>
                <div
                  className={`w-2 h-2 rounded-full animate-pulse ${
                    profile?.isActive ? "bg-emerald-200" : "bg-rose-200"
                  }`}
                />
                {profile?.isActive ? "Active" : "Inactive"}
              </button>
            </div>
            <h1 className="text-4xl md:text-5xl lg:text-6xl font-black text-white tracking-tighter drop-shadow-sm mb-1 break-words">
              {profile?.name}
            </h1>
            <p className="text-white/60 font-black tracking-[1px] text-lg">
              {profile?.shopName}
            </p>
          </div>

          {/* Action Button */}
          <div className="pb-2 md:pb-4 w-full md:w-auto">
            {!isEditing ? (
              <Button
                onClick={() => setIsEditing(true)}
                className="w-full md:w-auto bg-white/10 backdrop-blur-md text-white border border-white/20 hover:bg-white hover:text-slate-950 transition-all rounded-lg px-6 lg:px-12 py-4 md:py-5 flex items-center justify-center gap-3 md:gap-4 font-black tracking-[2px] md:tracking-[3px] text-xs shadow-[0_20px_40px_rgba(0,0,0,0.1)] hover:scale-[1.03] active:scale-[0.95] whitespace-nowrap">
                <Edit2 size={18} /> EDIT PROFILE
              </Button>
            ) : (
              <div className="w-full md:w-auto flex gap-3 md:gap-4 justify-center md:justify-end">
                <Button
                  onClick={() => setIsEditing(false)}
                  variant="outline"
                  className="h-[64px] w-[64px] flex items-center justify-center bg-white/5 text-white border border-white/20 hover:bg-white hover:text-slate-900 rounded-lg shadow-lg transition-all backdrop-blur-md">
                  <X size={24} className="stroke-[2.5]" />
                </Button>
                <Button
                  onClick={handleSubmit}
                  disabled={isSaving}
                  className="min-w-0 max-w-full bg-white text-slate-950 hover:bg-slate-100 rounded-lg px-5 md:px-8 lg:px-12 py-4 md:py-5 font-black tracking-[2px] md:tracking-[3px] text-xs flex items-center gap-3 md:gap-4 shadow-[0_25px_50px_rgba(0,0,0,0.15)] h-[64px] whitespace-nowrap">
                  {isSaving ? (
                    "UPDATING..."
                  ) : (
                    <>
                      <Save size={20} /> SAVE CHANGES
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        {/* Main Info Card */}
        <div className="md:col-span-2 space-y-8">
          <Card className="p-8 border-none shadow-[0_20px_50px_rgba(0,0,0,0.05)] rounded-lg">
            <h3 className="text-xl font-black text-slate-900 mb-8 border-b border-slate-50 pb-4">
              Business Profile
            </h3>

            <form className="space-y-8">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1">
                    Seller Identity
                  </label>
                  <div className="relative group">
                    <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-slate-900 transition-colors">
                      <User size={18} />
                    </div>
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
                      className="w-full pl-14 pr-6 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-100 transition-all disabled:opacity-70"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1">
                    Store Name
                  </label>
                  <div className="relative group">
                    <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-slate-900 transition-colors">
                      <Store size={18} />
                    </div>
                    <input
                      type="text"
                      name="shopName"
                      value={formData.shopName}
                      onChange={handleChange}
                      disabled={!isEditing}
                      className="w-full pl-14 pr-6 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-100 transition-all disabled:opacity-70"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1">
                    Contact Number
                  </label>
                  <div className="relative group">
                    <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-slate-900 transition-colors">
                      <Phone size={18} />
                    </div>
                    <input
                      type="tel"
                      name="phone"
                      value={formData.phone}
                      onChange={handleChange}
                      disabled={!isEditing}
                      className="w-full pl-14 pr-6 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-100 transition-all disabled:opacity-70"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1">
                    Email Address
                  </label>
                  <div className="relative group">
                    <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300">
                      <Mail size={18} />
                    </div>
                    <input
                      type="email"
                      name="email"
                      value={formData.email}
                      onChange={handleChange}
                      disabled={!isEditing}
                      className="w-full pl-14 pr-6 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-100 transition-all disabled:opacity-70"
                    />
                  </div>
                </div>
              </div>
            </form>
          </Card>

          {/* Location & Radius Settings Card */}
          <Card className="p-8 border-none shadow-[0_20px_50px_rgba(0,0,0,0.05)] rounded-lg">
            <div className="flex justify-between items-center mb-8 border-b border-slate-50 pb-4">
              <h3 className="text-xl font-black text-slate-900">
                Location & Service Settings
              </h3>
              {!isEditing && (
                <Button
                  onClick={() => setIsEditing(true)}
                  className="bg-slate-900 text-white hover:bg-black rounded-lg px-6 py-2 text-[10px] font-black tracking-[2px]">
                  MANAGE
                </Button>
              )}
            </div>

            <div className="space-y-6">
              <div className="bg-slate-50 p-6 rounded-2xl border-2 border-slate-100/50 space-y-6">
                <div className="flex items-center justify-between gap-6">
                  <div className="flex items-center gap-4">
                    <div
                      className={`h-12 w-12 rounded-xl flex items-center justify-center transition-all ${
                        formData.lat
                          ? "bg-brand-100 text-brand-600 shadow-[0_8px_20px_-6px_rgba(16,185,129,0.3)]"
                          : "bg-white text-slate-400 shadow-sm"
                      }`}>
                      <MapPin size={24} />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-black text-slate-900">
                        {formData.lat
                          ? "Store Location Pin"
                          : "Location Not Defined"}
                      </p>
                      <p className="text-xs text-slate-500 font-medium max-w-[400px] leading-relaxed">
                        {formData.address ||
                          "Click change to precisely mark your shop location on the map for delivery accuracy."}
                      </p>
                    </div>
                  </div>
                  {isEditing && (
                    <Button
                      type="button"
                      onClick={() => setIsMapOpen(true)}
                      className="bg-white text-slate-900 border-2 border-slate-200 hover:border-slate-900 rounded-lg px-8 py-3 text-[10px] font-black tracking-[2px] shadow-sm hover:shadow-md transition-all whitespace-nowrap">
                      CHANGE PIN
                    </Button>
                  )}
                </div>

                {formData.lat && (
                  <div className="pt-6 border-t border-slate-200/60 flex flex-wrap gap-8">
                    <div className="space-y-2">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                        Service Radius
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-lg font-black text-slate-900">
                          {formData.radius}
                        </span>
                        <span className="text-xs font-bold text-slate-500 bg-slate-200/50 px-2 py-0.5 rounded-md">
                          KM
                        </span>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                        Latitude
                      </span>
                      <span className="text-sm font-bold text-slate-700 tabular-nums">
                        {formData.lat.toFixed(6)}
                      </span>
                    </div>
                    <div className="space-y-2">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                        Longitude
                      </span>
                      <span className="text-sm font-bold text-slate-700 tabular-nums">
                        {formData.lng.toFixed(6)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-start gap-3 p-4 bg-amber-50 rounded-xl border border-amber-100">
                <Shield size={16} className="text-amber-600 mt-0.5" />
                <p className="text-xs text-amber-700 font-medium leading-relaxed">
                  Your shop location and service radius determine which
                  customers can view your products. Ensure the marker is placed
                  exactly at your physical storefront for accurate delivery
                  assignments.
                </p>
              </div>
            </div>
          </Card>

          {/* Storefront Branding & Dynamic Store Settings Card */}
          <Card className="p-8 border-none shadow-[0_20px_50px_rgba(0,0,0,0.05)] rounded-lg">
            <div className="flex justify-between items-center mb-8 border-b border-slate-50 pb-4">
              <div>
                <h3 className="text-xl font-black text-slate-900 flex items-center gap-2">
                  <Sparkles className="text-amber-500" size={22} />
                  Storefront Branding & Promotions
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-1">
                  Customize your cover banner, store logo, estimated delivery time, and active deal strips shown on customer app cards & storefront.
                </p>
              </div>
              {!isEditing && (
                <Button
                  onClick={() => setIsEditing(true)}
                  className="bg-slate-900 text-white hover:bg-black rounded-lg px-6 py-2 text-[10px] font-black tracking-[2px]"
                >
                  EDIT BRANDING
                </Button>
              )}
            </div>

            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Storefront Cover Banners (Carousel) File Upload */}
                <div className="space-y-3 md:col-span-2">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1 flex items-center gap-1.5">
                    <Image size={14} className="text-slate-400" />
                    Storefront Cover Banners (Carousel)
                  </label>
                  <p className="text-[11px] font-semibold text-slate-400 -mt-1 ml-1">
                    Add up to {MAX_BANNERS} images — customers see them as a rotating carousel on your storefront page.
                  </p>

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

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {formData.bannerImages.map((url, index) => (
                      <div
                        key={`${url}-${index}`}
                        className="relative aspect-video rounded-xl overflow-hidden border border-slate-200 bg-slate-50 group"
                      >
                        <img src={url} alt={`Banner ${index + 1}`} className="w-full h-full object-cover" />
                        {isEditing && (
                          <button
                            type="button"
                            onClick={() => handleRemoveBanner(index)}
                            className="absolute top-1.5 right-1.5 p-1.5 bg-black/60 text-white rounded-lg opacity-0 group-hover:opacity-100 transition-opacity hover:bg-rose-600"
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
                        className="aspect-video rounded-xl border-2 border-dashed border-slate-200 hover:border-slate-400 bg-slate-50 flex flex-col items-center justify-center gap-1.5 transition-all disabled:opacity-50"
                      >
                        {isUploadingBanners ? (
                          <>
                            <Loader2 className="animate-spin text-slate-700" size={20} />
                            <span className="text-[10px] font-bold text-slate-600">Uploading...</span>
                          </>
                        ) : (
                          <>
                            <Upload size={18} className="text-slate-500" />
                            <span className="text-[10px] font-black text-slate-600">Add Banner</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {formData.bannerImages.length === 0 && !isEditing && (
                    <p className="text-xs text-slate-400 font-medium italic ml-1">No banners added yet.</p>
                  )}
                </div>

                {/* Shop Logo File Upload */}
                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1 flex items-center gap-1.5">
                    <Store size={14} className="text-slate-400" />
                    Shop Logo Image File
                  </label>

                  <input
                    type="file"
                    ref={logoInputRef}
                    accept="image/*"
                    onChange={(e) => handleFileUpload(e.target.files?.[0], "logo")}
                    className="hidden"
                  />

                  <div className="border-2 border-dashed border-slate-200 hover:border-slate-400 rounded-2xl p-4 bg-slate-50 flex items-center gap-4 transition-all min-h-[100px] relative overflow-hidden group">
                    <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0 shadow-sm relative">
                      {formData.logo ? (
                        <img src={formData.logo} alt="Logo" className="w-full h-full object-cover" />
                      ) : (
                        <Store size={28} className="text-slate-300" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      {isUploadingLogo ? (
                        <div className="flex items-center gap-2">
                          <Loader2 className="animate-spin text-slate-700" size={18} />
                          <span className="text-xs font-bold text-slate-600">Uploading logo...</span>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-1.5">
                          <button
                            type="button"
                            disabled={!isEditing}
                            onClick={() => logoInputRef.current?.click()}
                            className="px-3.5 py-2 bg-slate-900 text-white font-black text-xs rounded-xl shadow-xs flex items-center gap-1.5 w-fit hover:bg-black transition-colors disabled:opacity-50"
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
                  </div>
                </div>

                {/* Estimated Delivery Time */}
                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1 flex items-center gap-1.5">
                    <Clock size={14} className="text-slate-400" />
                    Estimated Delivery Time
                  </label>
                  <input
                    type="text"
                    name="deliveryTime"
                    placeholder="e.g. 15-25 mins"
                    value={formData.deliveryTime}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="w-full px-5 py-3.5 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all disabled:opacity-70"
                  />
                </div>

                {/* Active Offer Title */}
                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1 flex items-center gap-1.5">
                    <Tag size={14} className="text-slate-400" />
                    Active Offer Title
                  </label>
                  <input
                    type="text"
                    name="offerTitle"
                    placeholder="e.g. 20% OFF up to ₹50"
                    value={formData.offerTitle}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="w-full px-5 py-3.5 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all disabled:opacity-70"
                  />
                </div>

                {/* Active Offer Subtitle / Promo Code */}
                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1 flex items-center gap-1.5">
                    <Tag size={14} className="text-slate-400" />
                    Offer Details / Promo Code
                  </label>
                  <input
                    type="text"
                    name="offerSubtitle"
                    placeholder="e.g. Use code WELCOME20 on orders above ₹199"
                    value={formData.offerSubtitle}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="w-full px-5 py-3.5 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all disabled:opacity-70"
                  />
                </div>

                {/* Category / Store Tagline */}
                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1 flex items-center gap-1.5">
                    <Sparkles size={14} className="text-slate-400" />
                    Store Tagline / Category
                  </label>
                  <input
                    type="text"
                    name="category"
                    placeholder="e.g. Grocery & Supermarket"
                    value={formData.category}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="w-full px-5 py-3.5 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all disabled:opacity-70"
                  />
                </div>

                {/* Display Rating */}
                <div className="space-y-3">
                  <label className="text-xs font-black uppercase tracking-widest text-slate-600 ml-1 flex items-center gap-1.5">
                    <Star size={14} className="text-slate-400" />
                    Display Rating
                  </label>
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
                    className="w-full px-5 py-3.5 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all disabled:opacity-70"
                  />
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Sidebar Card */}
        <div className="space-y-8">
          <Card className="p-8 border-none shadow-[0_20px_50px_rgba(0,0,0,0.05)] rounded-[40px] bg-gradient-to-br from-slate-900 via-slate-900/95 to-slate-800 text-white">
            <h4 className="text-[10px] font-black uppercase tracking-[4px] text-white/40 mb-6">
              Security & Trust
            </h4>
            <div className="space-y-6">
              <div className="flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center">
                  <Shield size={20} className="text-white" />
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-white/60">
                    Verification
                  </p>
                  <p className="text-sm font-bold">
                    {profile?.isVerified
                      ? "Verified Merchant"
                      : "Verification Pending"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center">
                  <Rocket size={20} className="text-white" />
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-white/60">
                    Partner Tier
                  </p>
                  <p className="text-sm font-bold">Standard Growth</p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center">
                  <Tag size={20} className="text-emerald-400" />
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-white/60">
                    Platform Commission
                  </p>
                  <p className="text-sm font-bold text-emerald-300">
                    {profile?.commissionValue != null ? `${profile.commissionValue}%` : "Default (10%)"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center">
                  <Sparkles size={20} className="text-sky-400" />
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-white/60">
                    Onboarding Fee
                  </p>
                  <p className="text-sm font-bold text-sky-300">
                    ₹{profile?.onboardingPayment?.amount ?? 1000}{" "}
                    <span className="text-[10px] font-normal text-white/70">
                      ({profile?.onboardingPayment?.status === "completed" ? "Paid" : profile?.onboardingPayment?.status === "exempt" ? "Exempt" : "Pending"})
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center">
                  <Clock size={20} className="text-amber-400" />
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-white/60">
                    Daily Subscription
                  </p>
                  <p className="text-sm font-bold text-amber-300">
                    ₹{profile?.dailySubscriptionFee ?? 0}/day
                  </p>
                </div>
              </div>

              {/* Dedicated Legal & Privacy Policy Link */}
              <div className="pt-4 border-t border-white/10">
                <a
                  href="/seller/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-white/10 hover:bg-white/15 text-white transition-all group"
                >
                  <div className="flex items-center gap-3">
                    <Shield size={16} className="text-amber-400" />
                    <span className="text-xs font-bold">Seller Privacy Policy</span>
                  </div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 group-hover:underline">
                    View &rarr;
                  </span>
                </a>
              </div>
            </div>
          </Card>

          <Card className="p-8 border-none shadow-[0_20px_50px_rgba(0,0,0,0.05)] rounded-lg">
            <h4 className="text-[10px] font-black uppercase tracking-[4px] text-slate-400 mb-6">
              Business Type
            </h4>
            <div className="flex items-center gap-4 mb-5">
              <div className="h-10 w-10 rounded-xl bg-slate-100 flex items-center justify-center">
                {profile?.businessType === "ecommerce" ? (
                  <Globe size={20} className="text-slate-700" />
                ) : (
                  <Rocket size={20} className="text-slate-700" />
                )}
              </div>
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-slate-400">
                  Currently registered as
                </p>
                <p className="text-sm font-bold text-slate-900">
                  {profile?.businessType === "ecommerce" ? "E-commerce" : "Quick Commerce"}
                </p>
              </div>
            </div>

            {profile?.businessTypeChangeRequest?.status === "pending" ? (
              <div className="p-3 rounded-xl bg-amber-50 text-amber-700 text-xs font-bold">
                Change to{" "}
                {profile.businessTypeChangeRequest.requestedType === "ecommerce"
                  ? "E-commerce"
                  : "Quick Commerce"}{" "}
                pending admin review.
              </div>
            ) : isRequestingTypeChange ? (
              <div className="space-y-3">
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
                  className="w-full px-3 py-2 bg-slate-50 border-none rounded-xl text-xs font-medium outline-none resize-none"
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
            ) : (
              <Button variant="outline" size="sm" onClick={() => setIsRequestingTypeChange(true)}>
                Request Change
              </Button>
            )}
          </Card>

          {/* Takeaway (customer collects from shop) */}
          <Card className="p-8 border-none shadow-[0_20px_50px_rgba(0,0,0,0.05)] rounded-lg">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-orange-50 flex items-center justify-center">
                  <Store size={20} className="text-orange-600" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900">Takeaway</h4>
                  <p className="text-[11px] font-medium text-slate-500">Customers can collect orders from your shop</p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={profile?.takeawayEnabled !== false}
                disabled={isTogglingTakeaway}
                onClick={toggleTakeaway}
                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${profile?.takeawayEnabled !== false ? "bg-orange-500" : "bg-slate-300"}`}
              >
                <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${profile?.takeawayEnabled !== false ? "left-6" : "left-1"}`} />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed mt-3">
              Takeaway orders: accept → set status "Ready for Pickup" → "Picked Up" when the customer collects.
            </p>
          </Card>

          {/* Payment details: customers pay the shop directly (QR / UPI / bank) */}
          <PaymentDetailsCard />

          {/* Free Delivery + own delivery boys */}
          <Card className="p-8 border-none shadow-[0_20px_50px_rgba(0,0,0,0.05)] rounded-lg">
            <div className="flex items-start justify-between gap-4 mb-2">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-50 flex items-center justify-center">
                  <Truck size={20} className="text-emerald-600" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900">Free Delivery</h4>
                  <p className="text-[11px] font-medium text-slate-500">Deliver with your own delivery boys</p>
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
            <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
              When ON, customers pay ₹0 delivery fee on your items and your orders go only to the delivery boys you add below.
            </p>

            {profile?.freeDelivery && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-black uppercase tracking-[3px] text-slate-400">
                    My Delivery Boys ({deliveryBoys.length})
                  </p>
                  {!showRiderForm && (
                    <Button size="sm" variant="outline" onClick={() => setShowRiderForm(true)}>
                      <UserPlus size={14} className="mr-1" /> Add
                    </Button>
                  )}
                </div>

                {showRiderForm && (
                  <form onSubmit={handleAddRider} className="space-y-2 p-3 rounded-xl bg-slate-50">
                    <input
                      value={riderForm.name}
                      onChange={(e) => setRiderForm({ ...riderForm, name: e.target.value })}
                      placeholder="Full name"
                      className="w-full px-3 py-2 bg-white rounded-lg text-xs font-medium outline-none border border-slate-200 focus:border-emerald-400"
                    />
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={riderForm.phone}
                      onChange={(e) => setRiderForm({ ...riderForm, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                      placeholder="10-digit mobile number"
                      className="w-full px-3 py-2 bg-white rounded-lg text-xs font-medium outline-none border border-slate-200 focus:border-emerald-400"
                    />
                    <div className="flex gap-2">
                      <select
                        value={riderForm.vehicleType}
                        onChange={(e) => setRiderForm({ ...riderForm, vehicleType: e.target.value })}
                        className="flex-1 px-3 py-2 bg-white rounded-lg text-xs font-medium outline-none border border-slate-200"
                      >
                        <option value="bike">Bike</option>
                        <option value="scooter">Scooter</option>
                        <option value="cycle">Cycle</option>
                      </select>
                      <input
                        value={riderForm.vehicleNumber}
                        onChange={(e) => setRiderForm({ ...riderForm, vehicleNumber: e.target.value.toUpperCase() })}
                        placeholder="Vehicle no. (optional)"
                        className="flex-1 min-w-0 px-3 py-2 bg-white rounded-lg text-xs font-medium outline-none border border-slate-200"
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
                    <div key={rider._id || rider.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-100">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{rider.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {rider.phone} • {rider.vehicleType}{rider.vehicleNumber ? ` • ${rider.vehicleNumber}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ${rider.isOnline ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-400"}`}>
                          {rider.isOnline ? "Online" : "Offline"}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveRider(rider)}
                          title="Remove"
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </Card>
        </div>
      </div>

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
