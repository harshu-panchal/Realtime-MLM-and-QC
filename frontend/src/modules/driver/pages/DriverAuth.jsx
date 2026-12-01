import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, CheckCircle2, PhoneCall, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@core/context/AuthContext";
import { useSettings } from "@core/context/SettingsContext";
import { ROLES, setActiveRole } from "@core/auth/activeRoleStore";
import { driverApi } from "../services/driverApi";
import DriverTruckIllustration from "../components/DriverTruckIllustration";
import DriverDocumentUploadCard from "../components/DriverDocumentUploadCard";
import { DRIVER_DOC_ITEMS, DRIVER_VEHICLE_OPTIONS } from "../utils/driverFormatting";

const normalizePhoneDigits = (val) => String(val || "").replace(/\D/g, "").slice(-10);

const DriverAuth = () => {
  const navigate = useNavigate();
  const { login, isAuthenticated, role } = useAuth();
  const { settings } = useSettings();

  useEffect(() => {
    setActiveRole(ROLES.DRIVER);
  }, []);

  useEffect(() => {
    if (isAuthenticated && role === ROLES.DRIVER) {
      navigate("/driver/jobs", { replace: true });
    }
  }, [isAuthenticated, role, navigate]);

  const [viewMode, setViewMode] = useState("login"); // "login" | "register"
  const [registerStep, setRegisterStep] = useState(1); // 1: info, 2: vehicle/id, 3: docs, 4: otp

  // Login state
  const [loginPhone, setLoginPhone] = useState("");
  const [loginOtp, setLoginOtp] = useState("");
  const [loginOtpSent, setLoginOtpSent] = useState(false);

  // Registration state
  const [regForm, setRegForm] = useState({
    name: "",
    phone: "",
    email: "",
    city: "",
    address: "",
    vehicleType: "two_wheeler",
    vehicleNumber: "",
    drivingLicenseNumber: "",
    aadharNumber: "",
    panNumber: "",
  });
  const [docFiles, setDocFiles] = useState({});
  const [regOtp, setRegOtp] = useState("");
  const [agreed, setAgreed] = useState(true);
  const [didSkipKyc, setDidSkipKyc] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isHelplineOpen, setIsHelplineOpen] = useState(false);

  const appName = settings?.appName || "Realtime";

  const handleSendLoginOtp = async () => {
    const phone = normalizePhoneDigits(loginPhone);
    if (phone.length !== 10) {
      toast.error("Enter a valid 10-digit mobile number");
      return;
    }
    setIsSubmitting(true);
    try {
      await driverApi.sendLoginOtp({ phone });
      setLoginOtpSent(true);
      toast.success("OTP sent to your registered mobile number");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to send OTP");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    const phone = normalizePhoneDigits(loginPhone);
    if (phone.length !== 10) {
      toast.error("Enter your 10-digit registered mobile number");
      return;
    }

    if (!loginOtpSent && !loginOtp.trim()) {
      await handleSendLoginOtp();
      return;
    }

    if (loginOtp.trim().length < 4) {
      toast.error("Enter the 4-digit OTP");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await driverApi.verifyOtp({ phone, otp: loginOtp.trim() });
      const { token, driver } = res.data?.result || {};
      if (!token || !driver) throw new Error("Missing login response");
      login({ ...driver, role: "driver", token });
      toast.success(`Welcome back, ${driver.name || "Driver"}`);
      navigate("/driver/jobs", { replace: true });
    } catch (error) {
      toast.error(error.response?.data?.message || "Invalid or expired OTP");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNextRegStep = () => {
    if (registerStep === 1) {
      const phone = normalizePhoneDigits(regForm.phone);
      if (!regForm.name.trim() || phone.length !== 10) {
        toast.error("Full name and 10-digit mobile number are required");
        return;
      }
      setRegisterStep(2);
      return;
    }

    if (registerStep === 2) {
      if (
        !regForm.vehicleNumber.trim() ||
        !regForm.drivingLicenseNumber.trim() ||
        !/^\d{12}$/.test(regForm.aadharNumber.trim()) ||
        !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(regForm.panNumber.trim())
      ) {
        toast.error("Enter valid vehicle number, DL, 12-digit Aadhaar, and 10-char PAN");
        return;
      }
      setRegisterStep(3);
    }
  };

  const handleSubmitRegistration = async ({ skipKyc = false } = {}) => {
    const phone = normalizePhoneDigits(regForm.phone);
    if (!regForm.name.trim() || phone.length !== 10) {
      toast.error("Enter your full name and 10-digit mobile number first");
      setRegisterStep(1);
      return;
    }

    if (!agreed) {
      toast.error("Please accept the Driver Terms & Conditions");
      return;
    }

    if (!skipKyc) {
      const missingRequired = ["selfie", "aadharFront", "panCard", "drivingLicense"].filter(
        (key) => !docFiles[key],
      );
      if (missingRequired.length > 0) {
        toast.error("Please upload Selfie, Aadhaar Front, PAN Card, and Driving License");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const fd = new FormData();
      Object.entries({ ...regForm, phone }).forEach(([k, v]) => {
        if (v !== undefined && v !== null && String(v).trim() !== "") {
          fd.append(k, String(v).trim());
        }
      });
      if (!skipKyc) {
        Object.entries(docFiles).forEach(([key, file]) => {
          if (file) fd.append(key, file);
        });
      }

      await driverApi.sendSignupOtp(fd);
      setDidSkipKyc(skipKyc);
      toast.success(
        skipKyc
          ? "OTP sent! Verify your mobile number and complete KYC anytime later."
          : "OTP sent to verify your mobile number",
      );
      setRegisterStep(4);
    } catch (error) {
      toast.error(error.response?.data?.message || "Registration failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyRegistrationOtp = async (e) => {
    e.preventDefault();
    const phone = normalizePhoneDigits(regForm.phone);
    if (regOtp.trim().length < 4) {
      toast.error("Enter the 4-digit OTP");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await driverApi.verifyOtp({ phone, otp: regOtp.trim() });
      const { token, driver } = res.data?.result || {};
      if (!token || !driver) throw new Error("Verification failed");
      login({ ...driver, role: "driver", token });
      const isIncomplete = driver.verificationStatus === "incomplete";
      toast.success(
        isIncomplete
          ? "Registered! Complete verification from Profile before going online."
          : "Account created! Your documents are submitted for admin review.",
      );
      navigate(isIncomplete ? "/driver/jobs" : "/driver/verification", { replace: true });
    } catch (error) {
      toast.error(error.response?.data?.message || "Invalid or expired OTP");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-lg min-h-screen flex flex-col">
        {/* Top Hero Gradient */}
        <div className="relative bg-gradient-to-b from-[#0636c4] via-[#1d63f2] to-white px-5 pt-7 pb-6 text-center">
          <div className="flex items-center justify-center gap-2 text-white">
            {settings?.logoUrl ? (
              <img src={settings.logoUrl} alt={appName} className="h-7 w-7 rounded-full bg-white p-0.5 object-contain" />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/60 text-xs font-black">
                R
              </span>
            )}
            <span className="text-lg font-extrabold tracking-tight">{appName}</span>
          </div>
          <div className="mt-2">
            <span className="inline-block rounded-full bg-white/20 px-3.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-white backdrop-blur-xs">
              DRIVER
            </span>
          </div>

          <div className="mt-3 flex justify-center">
            <DriverTruckIllustration className="w-48 h-32" />
          </div>
        </div>

        {/* Main Card Body */}
        <div className="flex-1 px-6 pb-8">
          {viewMode === "login" ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div className="text-center mb-5">
                <h1 className="text-[26px] font-extrabold text-slate-900 leading-tight">
                  Welcome back
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  Your pickups and deliveries, one job at a time.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-800">
                  Registered mobile number
                </label>
                <div className="relative flex items-center">
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={loginPhone}
                    onChange={(e) => setLoginPhone(e.target.value)}
                    placeholder="78288 89678"
                    className="w-full rounded-2xl bg-slate-100/90 px-4 py-3.5 pr-24 text-sm font-semibold text-slate-900 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <button
                    type="button"
                    onClick={handleSendLoginOtp}
                    disabled={isSubmitting}
                    className="absolute right-2 rounded-xl bg-white px-3 py-1.5 text-[11px] font-extrabold text-[#0b4fe8] shadow-xs hover:bg-blue-50 disabled:opacity-50"
                  >
                    {loginOtpSent ? "Resend" : "Send OTP"}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-slate-800">
                  OTP
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={loginOtp}
                  onChange={(e) => setLoginOtp(e.target.value)}
                  placeholder="4-digit code"
                  className="w-full rounded-2xl bg-slate-100/90 px-4 py-3.5 text-sm font-semibold text-slate-900 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="mt-2 w-full rounded-2xl bg-slate-950 py-3.5 text-sm font-extrabold text-white shadow-md hover:bg-slate-900 active:scale-[0.99] transition-all disabled:opacity-60"
              >
                {isSubmitting ? "Please wait..." : "Log in"}
              </button>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode("register");
                    setRegisterStep(1);
                  }}
                  className="text-xs font-extrabold text-[#0b4fe8] hover:underline"
                >
                  New driver? Register and get verified
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    registerStep > 1 ? setRegisterStep((s) => s - 1) : setViewMode("login")
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900"
                >
                  <ArrowLeft size={15} />
                  Back
                </button>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-extrabold text-[#0b4fe8]">
                    Step {registerStep} of 4
                  </span>
                  {registerStep < 4 && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleSubmitRegistration({ skipKyc: true })}
                      className="rounded-full bg-slate-100 hover:bg-slate-200 px-3 py-1 text-[11px] font-extrabold text-slate-700 transition-colors disabled:opacity-50"
                    >
                      Skip
                    </button>
                  )}
                </div>
              </div>

              <div>
                <h2 className="text-xl font-extrabold text-slate-900">
                  {registerStep === 1 && "Driver registration"}
                  {registerStep === 2 && "Vehicle & ID numbers"}
                  {registerStep === 3 && "Upload verification documents"}
                  {registerStep === 4 && "Verify mobile OTP"}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {registerStep === 1 && "Enter your contact details or skip KYC steps to complete later."}
                  {registerStep === 2 && "Required for admin background & vehicle verification, or skip for now."}
                  {registerStep === 3 && "Admin will verify these before activating pickups & drops."}
                  {registerStep === 4 && `Enter the 4-digit OTP sent to ${regForm.phone}.`}
                </p>
              </div>

              {registerStep === 1 && (
                <div className="space-y-3">
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="Full Name *"
                    value={regForm.name}
                    onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="10-digit Mobile Number *"
                    value={regForm.phone}
                    onChange={(e) =>
                      setRegForm({ ...regForm, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })
                    }
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <input
                    type="email"
                    maxLength={120}
                    placeholder="Email (optional)"
                    value={regForm.email}
                    onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="City / Area"
                    value={regForm.city}
                    onChange={(e) => setRegForm({ ...regForm, city: e.target.value })}
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <textarea
                    rows={2}
                    maxLength={250}
                    placeholder="Residential Address"
                    value={regForm.address}
                    onChange={(e) => setRegForm({ ...regForm, address: e.target.value })}
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <button
                    type="button"
                    onClick={handleNextRegStep}
                    className="w-full rounded-2xl bg-slate-950 py-3.5 text-sm font-extrabold text-white"
                  >
                    Continue
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleSubmitRegistration({ skipKyc: true })}
                    className="w-full rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 py-3 text-xs font-extrabold text-slate-700 transition-colors disabled:opacity-60"
                  >
                    {isSubmitting ? "Sending OTP..." : "Skip registration details for now"}
                  </button>
                </div>
              )}

              {registerStep === 2 && (
                <div className="space-y-3">
                  <select
                    value={regForm.vehicleType}
                    onChange={(e) => setRegForm({ ...regForm, vehicleType: e.target.value })}
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  >
                    {DRIVER_VEHICLE_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    maxLength={16}
                    placeholder="Number Plate (e.g. MP02AB1234) *"
                    value={regForm.vehicleNumber}
                    onChange={(e) =>
                      setRegForm({ ...regForm, vehicleNumber: e.target.value.toUpperCase() })
                    }
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold uppercase outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <input
                    type="text"
                    maxLength={24}
                    placeholder="Driving License Number *"
                    value={regForm.drivingLicenseNumber}
                    onChange={(e) =>
                      setRegForm({ ...regForm, drivingLicenseNumber: e.target.value.toUpperCase() })
                    }
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold uppercase outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    placeholder="12-digit Aadhaar Number *"
                    value={regForm.aadharNumber}
                    onChange={(e) =>
                      setRegForm({ ...regForm, aadharNumber: e.target.value.replace(/\D/g, "") })
                    }
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <input
                    type="text"
                    maxLength={10}
                    placeholder="10-character PAN Number *"
                    value={regForm.panNumber}
                    onChange={(e) =>
                      setRegForm({ ...regForm, panNumber: e.target.value.toUpperCase() })
                    }
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-semibold uppercase outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <button
                    type="button"
                    onClick={handleNextRegStep}
                    className="w-full rounded-2xl bg-slate-950 py-3.5 text-sm font-extrabold text-white"
                  >
                    Continue to documents
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleSubmitRegistration({ skipKyc: true })}
                    className="w-full rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 py-3 text-xs font-extrabold text-slate-700 transition-colors disabled:opacity-60"
                  >
                    {isSubmitting ? "Sending OTP..." : "Skip for now"}
                  </button>
                </div>
              )}

              {registerStep === 3 && (
                <div className="space-y-3">
                  {DRIVER_DOC_ITEMS.map((doc) => (
                    <DriverDocumentUploadCard
                      key={doc.key}
                      docKey={doc.key}
                      label={doc.label}
                      required={doc.required}
                      file={docFiles[doc.key]}
                      onSelectFile={(key, selected) =>
                        setDocFiles((prev) => ({ ...prev, [key]: selected }))
                      }
                    />
                  ))}

                  <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => setAgreed(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-[#0b4fe8]"
                    />
                    <span>
                      I confirm these documents are genuine and agree to the{" "}
                      <Link to="/driver/terms" className="font-bold text-[#0b4fe8] hover:underline">
                        Driver Terms &amp; Conditions
                      </Link>
                      .
                    </span>
                  </label>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleSubmitRegistration({ skipKyc: false })}
                    className="w-full rounded-2xl bg-slate-950 py-3.5 text-sm font-extrabold text-white disabled:opacity-60"
                  >
                    {isSubmitting ? "Submitting..." : "Submit & Send OTP"}
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleSubmitRegistration({ skipKyc: true })}
                    className="w-full rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 py-3 text-xs font-extrabold text-slate-700 transition-colors disabled:opacity-60"
                  >
                    {isSubmitting ? "Sending OTP..." : "Skip document upload for now"}
                  </button>
                </div>
              )}

              {registerStep === 4 && (
                <form onSubmit={handleVerifyRegistrationOtp} className="space-y-4">
                  <div className="rounded-2xl bg-blue-50 p-3.5 text-xs font-semibold text-[#0b4fe8] flex items-center gap-2">
                    <CheckCircle2 size={16} className="shrink-0" />
                    <span>
                      {didSkipKyc
                        ? "KYC skipped for now. Verify your mobile OTP to enter the app and complete verification anytime."
                        : "Documents attached. Verify your mobile OTP to complete submission."}
                    </span>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Enter 4-digit OTP"
                    value={regOtp}
                    onChange={(e) => setRegOtp(e.target.value)}
                    className="w-full rounded-2xl bg-slate-100 px-4 py-3.5 text-center text-base font-extrabold tracking-widest outline-none focus:ring-2 focus:ring-[#0b4fe8]/30"
                  />
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full rounded-2xl bg-slate-950 py-3.5 text-sm font-extrabold text-white disabled:opacity-60"
                  >
                    {isSubmitting ? "Verifying..." : "Verify & Continue"}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="mt-6 text-center text-xs text-slate-500 leading-relaxed">
            By continuing, you agree to the{" "}
            <Link to="/driver/terms" className="font-bold text-[#0b4fe8] hover:underline">
              Driver Terms &amp; Conditions
            </Link>
            . Need onboarding help?{" "}
            <button
              type="button"
              onClick={() => setIsHelplineOpen(true)}
              className="font-bold text-[#0b4fe8] hover:underline"
            >
              Partner Helpline
            </button>
          </div>
        </div>
      </div>

      {isHelplineOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-4"
          onClick={() => setIsHelplineOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Partner Helpline</h3>
              <button
                type="button"
                onClick={() => setIsHelplineOpen(false)}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Reach our laundry driver onboarding &amp; dispatch desk for verification help.
            </p>
            <div className="rounded-2xl bg-blue-50 p-3.5 flex items-center gap-3">
              <PhoneCall size={18} className="text-[#0b4fe8]" />
              <div>
                <p className="text-xs font-extrabold text-slate-900">Dispatch Support Desk</p>
                <p className="text-xs font-semibold text-[#0b4fe8]">
                  {settings?.supportPhone || settings?.contactPhone || "+91 1800 000 000"}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DriverAuth;
