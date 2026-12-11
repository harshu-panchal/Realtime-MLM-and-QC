import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@core/context/AuthContext";
import { useSettings } from "@core/context/SettingsContext";
import { UserRole } from "@core/constants/roles";
import {
  Mail,
  Lock,
  User,
  Phone,
  ArrowRight,
  Store,
  ShoppingBag,
  TrendingUp,
  Rocket,
  Globe,
  MapPin,
  LayoutList,
  FileText,
  Upload,
  CheckCircle,
  AlertCircle,
  Navigation,
  Loader2,
  Eye,
  EyeOff,
  CreditCard,
} from "lucide-react";
import { toast } from "sonner";
import Lottie from "lottie-react";
import sellerAnimation from "../../../assets/INSTANT_6.json";
import { sellerApi } from "../services/sellerApi";
import MapPicker from "../../../shared/components/MapPicker";

// --- Live Standard Input Validation Helpers ---
const isValidEmail = (val) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((val || "").trim());
const isValidPhone = (val) => /^[6-9]\d{9}$/.test((val || "").trim()) || /^\d{10}$/.test((val || "").trim());
const isValidLoginIdentifier = (val) => isValidEmail(val) || isValidPhone(val);
const isValidPassword = (val) => (val || "").trim().length >= 6;
const isValidName = (val) => (val || "").trim().length >= 2;
const isValidShopName = (val) => (val || "").trim().length >= 3;
const isValidPincode = (val) => /^\d{6}$/.test((val || "").trim());

const loadRazorpayScript = () => {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

const createInitialVerificationState = () => ({
  status: "idle",
  otp: "",
  token: "",
  isOtpVisible: false,
  isSending: false,
  isVerifying: false,
  verifiedValue: "",
  exists: false,
});

const REQUIRED_DOCUMENT_CONFIG = [
  { id: "tradeLicense", label: "Trade License" },
  { id: "gstCertificate", label: "GST Certificate" },
  { id: "idProof", label: "ID Proof" },
];

// Step 1: identity/OTP, Step 2: business type, Step 3: address/service area,
// Step 4: documents.
const TOTAL_SIGNUP_STEPS = 4;

const BUSINESS_TYPE_OPTIONS = [
  {
    value: "quick_commerce",
    title: "Quick Commerce",
    description: "Hyperlocal delivery to nearby customers, like Blinkit/Zomato.",
    icon: Rocket,
  },
  {
    value: "ecommerce",
    title: "E-commerce",
    description: "Nationwide shipping to customers anywhere, like Amazon/Flipkart.",
    icon: Globe,
  },
];

const Auth = () => {
  const [isLogin, setIsLogin] = useState(() => {
    const saved = sessionStorage.getItem("seller_isLogin");
    return saved !== null ? JSON.parse(saved) : true;
  });
  const [isLoading, setIsLoading] = useState(false);
  // Same email / mobile with more than one shop: seller picks which shop to open.
  const [shopChoices, setShopChoices] = useState([]);
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState(() => {
    const saved = sessionStorage.getItem("seller_formData");
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return {
      email: "",
      password: "",
      name: "",
      shopName: "",
      phone: "",
      locality: "",
      pincode: "",
      city: "",
      state: "",
      category: "",
      businessType: "",
      headerCategoryId: "",
      description: "",
      lat: null,
      lng: null,
      radius: 5,
      address: "",
    };
  });

  // Header categories (admin, from DB) for the selected business type
  const [headerCategories, setHeaderCategories] = useState([]);
  const [headerCategoriesLoading, setHeaderCategoriesLoading] = useState(false);
  useEffect(() => {
    if (!formData.businessType) { setHeaderCategories([]); return undefined; }
    let cancelled = false;
    setHeaderCategoriesLoading(true);
    sellerApi.getHeaderCategories(formData.businessType)
      .then((res) => {
        if (cancelled) return;
        const raw = res.data?.results || res.data?.result || [];
        const list = Array.isArray(raw) ? raw : [];
        setHeaderCategories(list);
        // Clear a picked category that is not valid for this business type
        setFormData((prev) => (prev.headerCategoryId && !list.some((h) => String(h._id || h.id) === String(prev.headerCategoryId)) ? { ...prev, headerCategoryId: "" } : prev));
      })
      .catch(() => { if (!cancelled) setHeaderCategories([]); })
      .finally(() => { if (!cancelled) setHeaderCategoriesLoading(false); });
    return () => { cancelled = true; };
  }, [formData.businessType]);

  const [touched, setTouched] = useState({
    email: false,
    phone: false,
    password: false,
    name: false,
    shopName: false,
    pincode: false,
  });

  const markTouched = (fieldName) => {
    setTouched((prev) => ({ ...prev, [fieldName]: true }));
  };

  const getFieldBorderClass = (fieldName, isValid) => {
    if (!touched[fieldName] || !formData[fieldName]) {
      return "border-transparent focus:bg-white focus:border-slate-200";
    }
    return isValid
      ? "border-emerald-500 bg-emerald-50/20 focus:border-emerald-600 focus:bg-white"
      : "border-rose-400 bg-rose-50/20 focus:border-rose-500 focus:bg-white";
  };
  const { login } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const appName = settings?.appName || "App";
  const logoUrl = settings?.logoUrl || "";
  const [signupStep, setSignupStep] = useState(() => {
    const saved = sessionStorage.getItem("seller_signupStep");
    return saved !== null ? JSON.parse(saved) : 1;
  });
  const [isMapOpen, setIsMapOpen] = useState(false);
  const [paymentToken, setPaymentToken] = useState(() => {
    return sessionStorage.getItem("seller_paymentToken") || "";
  });
  const [isPaying, setIsPaying] = useState(false);
  const [paymentDetails, setPaymentDetails] = useState(null);
  const [verifications, setVerifications] = useState(() => {
    const saved = sessionStorage.getItem("seller_verifications");
    if (saved) {
      try { return JSON.parse(saved); } catch(e) {}
    }
    return {
      email: createInitialVerificationState(),
      phone: createInitialVerificationState(),
    };
  });
  
  useEffect(() => {
    sessionStorage.setItem("seller_isLogin", JSON.stringify(isLogin));
  }, [isLogin]);

  useEffect(() => {
    sessionStorage.setItem("seller_signupStep", JSON.stringify(signupStep));
  }, [signupStep]);

  useEffect(() => {
    sessionStorage.setItem("seller_formData", JSON.stringify(formData));
  }, [formData]);

  useEffect(() => {
    sessionStorage.setItem("seller_verifications", JSON.stringify(verifications));
  }, [verifications]);
  const [forgotPasswordStep, setForgotPasswordStep] = useState(0);
  const [resetData, setResetData] = useState({
    channel: "email",
    rawValue: "",
    otp: "",
    newPassword: "",
    confirmPassword: "",
    token: "",
    isSending: false,
    isVerifying: false,
    isResetting: false,
    shops: [],
    sellerId: "",
  });

  const handlePayOnboardingFee = async () => {
    const fee = Number(settings?.vendorRegistrationFee ?? 1000);
    if (fee <= 0) {
      toast.success("Onboarding fee is free!");
      setPaymentToken("exempt");
      sessionStorage.setItem("seller_paymentToken", "exempt");
      return;
    }

    try {
      setIsPaying(true);
      const isLoaded = await loadRazorpayScript();
      if (!isLoaded) {
        toast.error("Razorpay SDK failed to load. Please check your internet connection.");
        setIsPaying(false);
        return;
      }

      const res = await sellerApi.createOnboardingOrder({
        email: formData.email,
        phone: formData.phone,
      });

      if (res.data?.result?.exempt) {
        setPaymentToken("exempt");
        sessionStorage.setItem("seller_paymentToken", "exempt");
        toast.success("Onboarding fee is waived!");
        setIsPaying(false);
        return;
      }

      const { razorpayOrderId, amount, currency, keyId } = res.data?.result || {};

      if (!razorpayOrderId) {
        throw new Error("Order ID not received from payment gateway");
      }

      const options = {
        key: keyId || import.meta.env.VITE_RAZORPAY_KEY_ID || "rzp_test_b0PSRa7kNhbHj3",
        amount: Math.round(amount * 100),
        currency: currency || "INR",
        name: appName || "Realtime",
        description: "Seller Onboarding Registration Fee",
        image: logoUrl || "",
        order_id: razorpayOrderId,
        prefill: {
          name: formData.name || "",
          email: formData.email || "",
          contact: formData.phone || "",
        },
        theme: {
          color: "#0f172a",
        },
        handler: async (response) => {
          try {
            const verifyRes = await sellerApi.verifyOnboardingPayment({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });

            if (verifyRes.data?.result?.paymentToken) {
              const token = verifyRes.data.result.paymentToken;
              setPaymentToken(token);
              sessionStorage.setItem("seller_paymentToken", token);
              setPaymentDetails({
                paymentId: response.razorpay_payment_id,
                orderId: response.razorpay_order_id,
              });
              toast.success("Payment successful! You can now proceed to the next step.");
            } else {
              toast.error("Payment verification failed. Please contact support.");
            }
          } catch (err) {
            console.error("Verification error:", err);
            toast.error(err.response?.data?.message || "Payment verification failed.");
          } finally {
            setIsPaying(false);
          }
        },
        modal: {
          ondismiss: () => {
            setIsPaying(false);
            toast.info("Payment was cancelled. Onboarding fee payment is required to proceed.");
          },
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.on("payment.failed", (response) => {
        setIsPaying(false);
        toast.error(`Payment failed: ${response.error?.description || "Transaction declined"}`);
      });
      rzp.open();
    } catch (error) {
      console.error("Payment init error:", error);
      setIsPaying(false);
      toast.error(error.response?.data?.message || error.message || "Failed to start payment");
    }
  };

  const handleLocationSelect = (location) => {
    setFormData((prev) => ({
      ...prev,
      lat: location.lat,
      lng: location.lng,
      radius: location.radius,
      address: location.address,
      locality: location.locality || prev.locality,
      pincode: location.pincode || prev.pincode,
      city: location.city || prev.city,
      state: location.state || prev.state,
    }));
  };

  const [documents, setDocuments] = useState({
    tradeLicense: null,
    gstCertificate: null,
    idProof: null,
  });

  const getMissingRequiredDocuments = () =>
    REQUIRED_DOCUMENT_CONFIG.filter((doc) => !documents[doc.id]);

  const updateVerificationState = (field, updates) => {
    setVerifications((prev) => ({
      ...prev,
      [field]: {
        ...prev[field],
        ...updates,
      },
    }));
  };

  const resetVerificationState = (field) => {
    setVerifications((prev) => ({
      ...prev,
      [field]: createInitialVerificationState(),
    }));
  };

  const getVerificationPayload = (field) => {
    const channel = field === "email" ? "email" : "phone";
    return channel === "email"
      ? { channel, email: formData.email }
      : { channel, phone: formData.phone };
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    markTouched(name);
    if (name === "name") {
      // Owner name: only alphabets and spaces
      const cleaned = value.replace(/[^a-zA-Z\s]/g, "");
      setFormData({ ...formData, [name]: cleaned });
    } else if (name === "email") {
      // Business email: trim leading spaces, disallow spaces inside
      const cleaned = value.replace(/\s+/g, "").toLowerCase();
      if (cleaned !== formData.email) {
        resetVerificationState("email");
      }
      setFormData({ ...formData, [name]: cleaned });
    } else if (name === "phone") {
      // Contact number: only digits, max 10 characters
      const digitsOnly = value.replace(/[^0-9]/g, "").slice(0, 10);
      if (digitsOnly !== formData.phone) {
        resetVerificationState("phone");
      }
      setFormData({ ...formData, [name]: digitsOnly });
    } else if (name === "city" || name === "state") {
      // City & State: only alphabets and spaces
      const cleaned = value.replace(/[^a-zA-Z\s]/g, "");
      setFormData({ ...formData, [name]: cleaned });
    } else if (name === "pincode") {
      const digitsOnly = value.replace(/[^0-9]/g, "").slice(0, 6);
      setFormData({ ...formData, [name]: digitsOnly });
    } else if (name === "password") {
      // Password: allow any characters, min length 6
      setFormData({ ...formData, [name]: value });
    } else {
      setFormData({ ...formData, [name]: value });
    }
  };

  const handleBlur = async (e) => {
    const { name, value } = e.target;
    markTouched(name);
    if (isLogin) return;
    
    if ((name === "email" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) || 
        (name === "phone" && /^\d{10}$/.test(value))) {
      try {
        const res = await sellerApi.checkExists({ [name]: value });
        if (res.data?.result?.exists) {
          updateVerificationState(name, { exists: true });
          toast.error(`A seller with this ${name} already exists.`);
        } else {
          updateVerificationState(name, { exists: false });
        }

        if (res.data?.result && res.data.result.userExists === false) {
          toast.warning("Please create a customer account first. Only registered users can register as a seller.");
        }
      } catch (err) {
        // ignore errors on blur
      }
    }
  };

  const handleDocumentChange = (e, docName) => {
    setDocuments({ ...documents, [docName]: e.target.files[0] });
  };

  const handleSendVerificationOtp = async (field) => {
    const currentValue = formData[field];
    const isEmailField = field === "email";

    if (
      (isEmailField &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(currentValue || "")) ||
      (!isEmailField && !/^[0-9]{10}$/.test(currentValue || ""))
    ) {
      toast.error(
        isEmailField
          ? "Enter a valid email before requesting OTP."
          : "Enter a valid 10-digit phone number before requesting OTP.",
      );
      return;
    }

    updateVerificationState(field, {
      isSending: true,
      isOtpVisible: true,
      otp: "",
      token: "",
      status: "sending",
    });

    try {
      await sellerApi.sendVerificationOtp(getVerificationPayload(field));
      updateVerificationState(field, {
        isSending: false,
        isOtpVisible: true,
        status: "otp-sent",
      });
      toast.success(
        isEmailField
          ? "Verification OTP sent to your email."
          : "Verification OTP sent to your phone.",
      );
    } catch (error) {
      updateVerificationState(field, {
        isSending: false,
        isOtpVisible: false,
        status: "idle",
      });
      toast.error(error.response?.data?.message || "Failed to send OTP");
    }
  };

  const handleVerifyOtp = async (field) => {
    const verificationState = verifications[field];
    if (!/^\d{4}$/.test(verificationState.otp || "")) {
      toast.error("Enter a valid 4-digit OTP.");
      return;
    }

    updateVerificationState(field, {
      isVerifying: true,
    });

    try {
      const response = await sellerApi.verifyVerificationOtp({
        ...getVerificationPayload(field),
        otp: verificationState.otp,
      });
      const verificationToken =
        response.data?.result?.verificationToken || "";

      updateVerificationState(field, {
        isVerifying: false,
        isOtpVisible: false,
        status: "verified",
        otp: "",
        token: verificationToken,
        verifiedValue: formData[field],
      });
      toast.success(
        field === "email"
          ? "Email verified successfully."
          : "Phone number verified successfully.",
      );
    } catch (error) {
      updateVerificationState(field, {
        isVerifying: false,
      });
      toast.error(error.response?.data?.message || "Failed to verify OTP");
    }
  };

  const handlePanelWheel = (e) => {
    const panel = e.currentTarget;
    if (panel.scrollHeight <= panel.clientHeight) {
      return;
    }

    e.preventDefault();
    panel.scrollTop += e.deltaY;
  };


  // --- Forgot Password Handlers ---
  const handleSendResetOtp = async (e) => {
    e.preventDefault();
    if (!resetData.rawValue) return;
    setResetData(prev => ({ ...prev, isSending: true }));
    try {
      await sellerApi.sendResetOtp({ channel: resetData.channel, rawValue: resetData.rawValue });
      toast.success(`OTP sent to ${resetData.rawValue}`);
      setForgotPasswordStep(2);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to send OTP");
    } finally {
      setResetData(prev => ({ ...prev, isSending: false }));
    }
  };

  const handleVerifyResetOtp = async (e) => {
    e.preventDefault();
    if (resetData.otp.length !== 4) return;
    setResetData(prev => ({ ...prev, isVerifying: true }));
    try {
      const payload = {
        channel: resetData.channel,
        rawValue: resetData.rawValue,
        otp: resetData.otp
      };
      const response = await sellerApi.verifyResetOtp(payload);
      const resetShops = Array.isArray(response.data?.result?.shops) ? response.data.result.shops : [];
      setResetData(prev => ({
        ...prev,
        token: response.data?.result?.verificationToken || response.data?.result?.token || response.data?.verificationToken,
        shops: resetShops,
        sellerId: resetShops.length === 1 ? String(resetShops[0]._id) : "",
      }));
      toast.success("OTP verified successfully");
      setForgotPasswordStep(3);
    } catch (error) {
      toast.error(error.response?.data?.message || "Invalid OTP");
    } finally {
      setResetData(prev => ({ ...prev, isVerifying: false }));
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (resetData.newPassword !== resetData.confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    if ((resetData.shops || []).length > 1 && !resetData.sellerId) {
      toast.error("Please choose the shop whose password you want to reset.");
      return;
    }
    setResetData(prev => ({ ...prev, isResetting: true }));
    try {
      await sellerApi.resetPassword({
        channel: resetData.channel,
        rawValue: resetData.rawValue,
        token: resetData.token,
        newPassword: resetData.newPassword,
        ...(resetData.sellerId ? { sellerId: resetData.sellerId } : {}),
      });
      toast.success("Password reset successfully. Please login.");
      setForgotPasswordStep(0);
      setResetData({ channel: "email", rawValue: "", otp: "", newPassword: "", confirmPassword: "", token: "", isSending: false, isVerifying: false, isResetting: false, shops: [], sellerId: "" });
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to reset password");
    } finally {
      setResetData(prev => ({ ...prev, isResetting: false }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    try {
      if (isLogin) {
        markTouched("email");
        markTouched("password");
        if (!isValidLoginIdentifier(formData.email)) {
          toast.error("Please enter a valid email address or 10-digit mobile number.");
          return;
        }
        if (!isValidPassword(formData.password)) {
          toast.error("Password must be at least 6 characters.");
          return;
        }
      }

      // Basic client-side validation for signup
      if (!isLogin) {
        const email = formData.email || "";
        const phone = formData.phone || "";
        if (!isValidEmail(email)) {
          toast.error("Please enter a valid business email address.");
          setIsLoading(false);
          return;
        }
        if (!isValidPhone(phone)) {
          toast.error("Please enter a valid 10-digit contact number.");
          return;
        }
        if (verifications.email.status !== "verified" || !verifications.email.token) {
          toast.error("Please verify your business email before continuing.");
          return;
        }
        if (verifications.phone.status !== "verified" || !verifications.phone.token) {
          toast.error("Please verify your contact number before continuing.");
          return;
        }
      }
      // Password: min 6 characters
      const pwd = (formData.password || "").trim();
      if (pwd.length < 6) {
        toast.error(
          "Password must be at least 6 characters.",
        );
        return;
      }

      // Same email / mobile can have more than one shop, but each shop needs its own password.
      if (!isLogin && signupStep === 1) {
        setIsLoading(true);
        let passwordCheck = null;
        try {
          const res = await sellerApi.checkExists({
            email: formData.email,
            phone: formData.phone,
            password: formData.password,
            emailVerificationToken: verifications.email.token,
            phoneVerificationToken: verifications.phone.token,
          });
          passwordCheck = res.data?.result || null;
        } catch (err) {
          passwordCheck = null; // final signup also checks this
        } finally {
          setIsLoading(false);
        }
        if (passwordCheck?.passwordTaken) {
          toast.error(
            passwordCheck.passwordMessage ||
              "Please use a different password for the new shop.",
          );
          return;
        }
      }

      if (!isLogin && signupStep === 2) {
        if (!formData.businessType) {
          toast.error("Please select a business type to continue.");
          return;
        }
        if (!formData.headerCategoryId) {
          toast.error("Please select your shop category to continue.");
          return;
        }

        const fee = Number(settings?.vendorRegistrationFee ?? 1000);
        if (fee > 0 && !paymentToken) {
          toast.error("Please pay the Platform Onboarding Fee with Razorpay to proceed.");
          return;
        }
      }

      if (!isLogin && signupStep < TOTAL_SIGNUP_STEPS) {
        setSignupStep((prev) => prev + 1);
        return;
      }

      if (!isLogin) {
        const missingRequiredDocuments = getMissingRequiredDocuments();
        if (missingRequiredDocuments.length > 0) {
          toast.error(
            `Please upload all required documents: ${missingRequiredDocuments
              .map((doc) => doc.label)
              .join(", ")}`,
          );
          return;
        }
      }

      setIsLoading(true);
      // Note: backend expects a single address string, derive from city + state
      const address =
        formData.address ||
        [
          formData.locality,
          formData.city,
          formData.state,
          formData.pincode,
        ]
          .filter(Boolean)
          .join(", ");

      const response = isLogin
        ? await sellerApi.login({
          emailOrPhone: formData.email,
          password: formData.password,
        })
        : await (() => {
          const signupPayload = new FormData();

          Object.entries({
            ...formData,
            address,
            lat: formData.lat,
            lng: formData.lng,
            radius: formData.radius,
            emailVerificationToken: verifications.email.token,
            phoneVerificationToken: verifications.phone.token,
            paymentToken: paymentToken || "",
          }).forEach(([key, value]) => {
            if (value !== null && value !== undefined && value !== "") {
              signupPayload.append(key, value);
            }
          });

          Object.entries(documents).forEach(([key, file]) => {
            if (file) {
              signupPayload.append(key, file);
            }
          });

          return sellerApi.signup(signupPayload);
        })();

      if (isLogin) {
        finishSellerLogin(response);
      } else {
        setIsLogin(true);
        setSignupStep(1);
        setDocuments({
          tradeLicense: null,
          gstCertificate: null,
          idProof: null,
        });
        setVerifications({
          email: createInitialVerificationState(),
          phone: createInitialVerificationState(),
        });
        setFormData((prev) => ({
          ...prev,
          password: "",
        }));
        toast.success(
          "Application submitted. Login is enabled only after admin approval.",
        );
        navigate("/seller/pending-approval", {
          replace: true,
          state: {
            approvalRequired: true,
            applicationStatus: "pending",
          },
        });
      }
    } catch (error) {
      if (isLogin && error.response?.status === 409 && error.response?.data?.result?.multipleShops) {
        setShopChoices(error.response.data.result.shops || []);
        return;
      }
      handleSellerLoginError(error);
    } finally {
      setIsLoading(false);
    }
  };

  function finishSellerLogin(response) {
    const { token, seller } = response.data.result;
    login({
      ...seller,
      token,
      role: "seller",
    });
    if (seller?.walletSuspended) {
      // Wallet ran out (commission) → go straight to recharge.
      toast.warning("Your wallet balance is exhausted. Please recharge to activate your shop.");
      navigate("/seller/withdrawals", { replace: true });
    } else {
      toast.success("Welcome back, Partner!");
      navigate("/seller", { replace: true });
    }
  }

  function handleSellerLoginError(error) {
    if (isLogin && error.response?.status === 403) {
      const applicationStatus =
        error.response?.data?.result?.applicationStatus || "pending";
      const rejectionReason =
        error.response?.data?.result?.rejectionReason || "";
      navigate("/seller/pending-approval", {
        replace: true,
        state: {
          approvalRequired: true,
          applicationStatus,
          rejectionReason,
        },
      });
    }
    toast.error(error.response?.data?.message || "Authentication failed");
  }

  const handlePickShop = async (shopId) => {
    setIsLoading(true);
    try {
      const response = await sellerApi.login({
        emailOrPhone: formData.email,
        password: formData.password,
        sellerId: shopId,
      });
      setShopChoices([]);
      finishSellerLogin(response);
    } catch (error) {
      setShopChoices([]);
      handleSellerLoginError(error);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-start sm:justify-center bg-white px-4 pt-4 pb-8 sm:py-8 font-['Outfit']">
      <div className="w-full max-w-md space-y-8">
        <div className="sticky top-0 bg-white z-50 pt-2 pb-4 -mx-4 px-4 sm:-mx-0 sm:px-0 border-b border-gray-100 sm:border-0 shadow-sm sm:shadow-none mb-6">
          <div className="flex flex-col items-center justify-center mb-6">
            {logoUrl ? (
              <img src={logoUrl} alt={`${appName} logo`} className="h-24 sm:h-32 w-auto object-contain" />
            ) : (
              <Store size={64} className="text-slate-700" />
            )}
          </div>
          
          <div className="text-left space-y-2">
            <span className="inline-block px-4 py-1 bg-slate-100 text-slate-800 rounded-full text-[10px] font-black uppercase tracking-widest border border-slate-200">
              {isLogin
                ? "Welcome Back"
                : `New Partnership - Step ${signupStep} of ${TOTAL_SIGNUP_STEPS}`}
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tighter">
              Seller{" "}
              <span className="text-slate-900">
                {isLogin ? "Login" : "Signup"}
              </span>
            </h1>
            <p className="text-slate-600 font-medium text-sm sm:text-base leading-relaxed hidden sm:block">
              {isLogin
                ? "Access your unified Seller Dashboard and manage orders."
                : signupStep === 1
                  ? "Register your store and Start Operating instantly."
                  : signupStep === 2
                    ? "Choose the business model that fits how you'll sell."
                    : signupStep === 3
                      ? formData.businessType === "ecommerce"
                        ? "Set your business address for records and shipping."
                        : "Set your shop address and service area precisely."
                      : "Upload verification documents to complete your application."}
            </p>
          </div>
        </div>

                            {forgotPasswordStep > 0 ? (
                <div className="space-y-4">
                  {forgotPasswordStep === 1 && (
                    <form onSubmit={handleSendResetOtp} className="space-y-4">
                      <div>
                        <div className="relative group">
                          <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                            <User size={18} />
                          </div>
                          <input
                            type="text"
                            required
                            placeholder="Email or Phone Number"
                            className={`w-full pl-12 pr-6 py-4 bg-slate-50 border-2 rounded-lg text-sm font-bold text-slate-700 outline-none transition-all placeholder:text-slate-300 ${
                              resetData.rawValue
                                ? isValidLoginIdentifier(resetData.rawValue)
                                  ? "border-emerald-500 bg-emerald-50/20 focus:border-emerald-600 focus:bg-white"
                                  : "border-rose-400 bg-rose-50/20 focus:border-rose-500 focus:bg-white"
                                : "border-transparent focus:bg-white focus:border-slate-200"
                            }`}
                            value={resetData.rawValue}
                            onChange={(e) => {
                              const val = e.target.value;
                              const isPhone = /^\d/.test(val);
                              setResetData({ ...resetData, rawValue: val, channel: isPhone ? 'phone' : 'email' });
                            }}
                          />
                        </div>
                        {resetData.rawValue && (
                          <div className="mt-1.5 px-1 text-xs font-semibold transition-all">
                            {isValidEmail(resetData.rawValue) ? (
                              <span className="text-emerald-600 flex items-center gap-1.5">
                                <CheckCircle size={14} className="shrink-0" /> Standard Email format detected
                              </span>
                            ) : isValidPhone(resetData.rawValue) ? (
                              <span className="text-emerald-600 flex items-center gap-1.5">
                                <CheckCircle size={14} className="shrink-0" /> Standard 10-digit Mobile number detected
                              </span>
                            ) : (
                              <span className="text-rose-500 flex items-center gap-1.5">
                                <AlertCircle size={14} className="shrink-0" /> Enter a valid email or 10-digit phone number
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="submit"
                        disabled={resetData.isSending || !isValidLoginIdentifier(resetData.rawValue)}
                        className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white p-4 rounded-xl text-sm font-black uppercase tracking-widest hover:bg-black transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {resetData.isSending ? <Loader2 className="w-5 h-5 animate-spin" /> : "Send OTP"}
                        <ArrowRight size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setForgotPasswordStep(0)}
                        className="w-full flex items-center justify-center bg-slate-100 text-slate-700 p-4 rounded-xl text-sm font-black uppercase tracking-widest hover:bg-slate-200 transition-colors"
                      >
                        Back to Login
                      </button>
                    </form>
                  )}
                  {forgotPasswordStep === 2 && (
                    <form onSubmit={handleVerifyResetOtp} className="space-y-4">
                      <div className="relative group">
                        <input
                          type="text"
                          required
                          maxLength={4}
                          placeholder="Enter 4-digit OTP"
                          className="w-full px-6 py-4 text-center tracking-[0.5em] bg-slate-50 border-2 border-transparent rounded-lg text-xl font-black text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all placeholder:text-slate-300 placeholder:tracking-normal placeholder:font-bold placeholder:text-sm"
                          value={resetData.otp}
                          onChange={(e) => setResetData({ ...resetData, otp: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={resetData.isVerifying || resetData.otp.length !== 4}
                        className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white p-4 rounded-xl text-sm font-black uppercase tracking-widest hover:bg-black transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {resetData.isVerifying ? <Loader2 className="w-5 h-5 animate-spin" /> : "Verify OTP"}
                        <ArrowRight size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setForgotPasswordStep(1)}
                        className="w-full flex items-center justify-center bg-slate-100 text-slate-700 p-4 rounded-xl text-sm font-black uppercase tracking-widest hover:bg-slate-200 transition-colors"
                      >
                        Change Contact Info
                      </button>
                    </form>
                  )}
                  {forgotPasswordStep === 3 && (
                    <form onSubmit={handleResetPassword} className="space-y-4">
                      {(resetData.shops || []).length > 1 && (
                        <div className="space-y-2">
                          <p className="text-xs font-bold text-slate-600">You have more than one shop. Choose the shop whose password you want to reset:</p>
                          {resetData.shops.map((shop) => {
                            const selected = String(resetData.sellerId) === String(shop._id);
                            return (
                              <button
                                key={shop._id}
                                type="button"
                                onClick={() => setResetData({ ...resetData, sellerId: String(shop._id) })}
                                className={`w-full text-left rounded-xl border-2 px-4 py-3 transition-all ${selected ? "border-slate-900 bg-slate-50" : "border-slate-100 hover:border-slate-300"}`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-sm text-slate-900 truncate">{shop.shopName}</span>
                                  {shop.businessType && (
                                    <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide rounded-full bg-slate-100 text-slate-700 px-2 py-0.5">
                                      {shop.businessType === "ecommerce" ? "E-Commerce" : "Quick Commerce"}
                                    </span>
                                  )}
                                </div>
                                {shop.address && <p className="text-xs text-slate-500 mt-1 line-clamp-2">{shop.address}</p>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <div className="relative group">
                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                          <Lock size={18} />
                        </div>
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          placeholder="New Password"
                          className="w-full pl-12 pr-14 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all placeholder:text-slate-300"
                          value={resetData.newPassword}
                          onChange={(e) => setResetData({ ...resetData, newPassword: e.target.value })}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-600 transition-colors px-2"
                        >
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                      <div className="relative group">
                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                          <Lock size={18} />
                        </div>
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          placeholder="Confirm New Password"
                          className="w-full pl-12 pr-14 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all placeholder:text-slate-300"
                          value={resetData.confirmPassword}
                          onChange={(e) => setResetData({ ...resetData, confirmPassword: e.target.value })}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={resetData.isResetting}
                        className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white p-4 rounded-xl text-sm font-black uppercase tracking-widest hover:bg-black transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {resetData.isResetting ? <Loader2 className="w-5 h-5 animate-spin" /> : "Reset Password"}
                        <ArrowRight size={18} />
                      </button>
                    </form>
                  )}
                </div>
              ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {/* LOGIN OR SIGNUP STEP 1 */}
                {(isLogin || signupStep === 1) && (
                  <>
                    {!isLogin && (
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <div className="relative group">
                            <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                              <User size={18} />
                            </div>
                            <input
                              type="text"
                              name="name"
                              required
                              maxLength={50}
                              pattern="[a-zA-Z\s]*"
                              placeholder="Owner Name"
                              className={`w-full pl-12 pr-6 py-4 bg-slate-50 border-2 rounded-lg text-sm font-bold text-slate-700 outline-none transition-all placeholder:text-slate-300 ${getFieldBorderClass("name", isValidName(formData.name))}`}
                              value={formData.name}
                              onChange={(e) => {
                                e.target.value = e.target.value.replace(/[^a-zA-Z\s]/g, "");
                                handleChange(e);
                              }}
                              onBlur={handleBlur}
                            />
                          </div>
                          {touched.name && formData.name && (
                            <div className="mt-1 px-1 text-xs font-semibold">
                              {isValidName(formData.name) ? (
                                <span className="text-emerald-600 flex items-center gap-1">
                                  <CheckCircle size={13} className="shrink-0" /> Valid Owner Name
                                </span>
                              ) : (
                                <span className="text-rose-500 flex items-center gap-1">
                                  <AlertCircle size={13} className="shrink-0" /> Min 2 letters required
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <div>
                          <div className="relative group">
                            <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                              <Store size={18} />
                            </div>
                            <input
                              type="text"
                              name="shopName"
                              required
                              placeholder="Shop / Business Name"
                              className={`w-full pl-12 pr-6 py-4 bg-slate-50 border-2 rounded-lg text-sm font-bold text-slate-700 outline-none transition-all placeholder:text-slate-300 ${getFieldBorderClass("shopName", isValidShopName(formData.shopName))}`}
                              value={formData.shopName}
                              onChange={handleChange}
                              onBlur={handleBlur}
                            />
                          </div>
                          {touched.shopName && formData.shopName && (
                            <div className="mt-1 px-1 text-xs font-semibold">
                              {isValidShopName(formData.shopName) ? (
                                <span className="text-emerald-600 flex items-center gap-1">
                                  <CheckCircle size={13} className="shrink-0" /> Valid Business Name
                                </span>
                              ) : (
                                <span className="text-rose-500 flex items-center gap-1">
                                  <AlertCircle size={13} className="shrink-0" /> Min 3 characters required
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    <div>
                      <div className="relative group">
                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                          <Mail size={18} />
                        </div>
                        <input
                          type={isLogin ? "text" : "email"}
                          name="email"
                          required
                          inputMode={isLogin ? "text" : "email"}
                          autoComplete="email"
                          placeholder={isLogin ? "Email or Phone Number" : "Business Email"}
                          className={`w-full pl-12 ${!isLogin ? "pr-28" : "pr-6"} py-4 bg-slate-50 border-2 rounded-lg text-sm font-bold text-slate-700 outline-none transition-all placeholder:text-slate-300 ${getFieldBorderClass("email", isLogin ? isValidLoginIdentifier(formData.email) : isValidEmail(formData.email))}`}
                          value={formData.email}
                          onChange={handleChange}
                          onBlur={handleBlur}
                        />
                        {!isLogin && (
                          <button
                            type="button"
                            onClick={() => handleSendVerificationOtp("email")}
                            disabled={
                              verifications.email.isSending ||
                              verifications.email.status === "verified" ||
                              verifications.email.exists ||
                              !isValidEmail(formData.email)
                            }
                            className={`absolute right-3 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-md text-[10px] font-black uppercase tracking-wider transition-all ${verifications.email.status === "verified"
                              ? "bg-brand-100 text-brand-700 cursor-default"
                              : "bg-slate-900 text-white hover:bg-black disabled:opacity-50 disabled:cursor-not-allowed"
                              }`}>
                            {verifications.email.isSending ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : verifications.email.status === "verified" ? (
                              "Verified"
                            ) : verifications.email.isOtpVisible ? (
                              "Resend"
                            ) : (
                              "Verify"
                            )}
                          </button>
                        )}
                      </div>
                      {/* Live Validation Feedback for Email / Identifier */}
                      {touched.email && formData.email && (
                        <div className="mt-1.5 px-1 text-xs font-semibold transition-all">
                          {isLogin ? (
                            isValidEmail(formData.email) ? (
                              <span className="text-emerald-600 flex items-center gap-1.5">
                                <CheckCircle size={14} className="shrink-0" /> Standard Email format detected
                              </span>
                            ) : isValidPhone(formData.email) ? (
                              <span className="text-emerald-600 flex items-center gap-1.5">
                                <CheckCircle size={14} className="shrink-0" /> Standard 10-digit Mobile number detected
                              </span>
                            ) : (
                              <span className="text-rose-500 flex items-center gap-1.5">
                                <AlertCircle size={14} className="shrink-0" /> Enter a valid email (e.g. name@domain.com) or 10-digit mobile number
                              </span>
                            )
                          ) : isValidEmail(formData.email) ? (
                            <span className="text-emerald-600 flex items-center gap-1.5">
                              <CheckCircle size={14} className="shrink-0" /> Standard Business Email format
                            </span>
                          ) : (
                            <span className="text-rose-500 flex items-center gap-1.5">
                              <AlertCircle size={14} className="shrink-0" /> Please enter a valid business email address
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {!isLogin && verifications.email.isOtpVisible && verifications.email.status !== "verified" && (
                      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          placeholder="Enter email OTP"
                          value={verifications.email.otp}
                          onChange={(e) =>
                            updateVerificationState("email", {
                              otp: e.target.value.replace(/\D/g, "").slice(0, 4),
                            })
                          }
                          className="flex-1 bg-transparent text-sm font-bold text-slate-700 outline-none placeholder:text-slate-400"
                        />
                        <button
                          type="button"
                          onClick={() => handleVerifyOtp("email")}
                          disabled={verifications.email.isVerifying || verifications.email.otp.length !== 4}
                          className="rounded-md bg-white px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100 disabled:opacity-50"
                        >
                          {verifications.email.isVerifying ? "Checking..." : "Confirm OTP"}
                        </button>
                      </div>
                    )}
                    {!isLogin && verifications.email.status === "verified" && (
                      <div className="flex items-center gap-2 text-[11px] font-bold text-brand-600">
                        <CheckCircle className="h-4 w-4" />
                        <span>Email verified successfully.</span>
                      </div>
                    )}

                    {!isLogin && (
                      <>
                        <div>
                          <div className="relative group">
                            <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                              <Phone size={18} />
                            </div>
                            <input
                              type="tel"
                              name="phone"
                              required
                              placeholder="Contact Number"
                              className={`w-full pl-12 pr-28 py-4 bg-slate-50 border-2 rounded-lg text-sm font-bold text-slate-700 outline-none transition-all placeholder:text-slate-300 ${getFieldBorderClass("phone", isValidPhone(formData.phone))}`}
                              value={formData.phone}
                              onChange={handleChange}
                              onBlur={handleBlur}
                            />
                            <button
                              type="button"
                              onClick={() => handleSendVerificationOtp("phone")}
                              disabled={
                                verifications.phone.isSending ||
                                verifications.phone.status === "verified" ||
                                verifications.phone.exists ||
                                !isValidPhone(formData.phone)
                              }
                              className={`absolute right-3 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-md text-[10px] font-black uppercase tracking-wider transition-all ${verifications.phone.status === "verified"
                                ? "bg-brand-100 text-brand-700 cursor-default"
                                : "bg-slate-900 text-white hover:bg-black disabled:opacity-50 disabled:cursor-not-allowed"
                                }`}>
                              {verifications.phone.isSending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : verifications.phone.status === "verified" ? (
                                "Verified"
                              ) : verifications.phone.isOtpVisible ? (
                                "Resend"
                              ) : (
                                "Verify"
                              )}
                            </button>
                          </div>
                          {touched.phone && formData.phone && (
                            <div className="mt-1.5 px-1 text-xs font-semibold transition-all">
                              {isValidPhone(formData.phone) ? (
                                <span className="text-emerald-600 flex items-center gap-1.5">
                                  <CheckCircle size={14} className="shrink-0" /> Standard 10-digit Mobile number
                                </span>
                              ) : (
                                <span className="text-rose-500 flex items-center gap-1.5">
                                  <AlertCircle size={14} className="shrink-0" /> Enter a valid 10-digit mobile number ({formData.phone.length}/10)
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        {verifications.phone.isOtpVisible && verifications.phone.status !== "verified" && (
                          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={4}
                              placeholder="Enter phone OTP"
                              value={verifications.phone.otp}
                              onChange={(e) =>
                                updateVerificationState("phone", {
                                  otp: e.target.value.replace(/\D/g, "").slice(0, 4),
                                })
                              }
                              className="flex-1 bg-transparent text-sm font-bold text-slate-700 outline-none placeholder:text-slate-400"
                            />
                            <button
                              type="button"
                              onClick={() => handleVerifyOtp("phone")}
                              disabled={verifications.phone.isVerifying || verifications.phone.otp.length !== 4}
                              className="rounded-md bg-white px-3 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100 disabled:opacity-50"
                            >
                              {verifications.phone.isVerifying ? "Checking..." : "Confirm OTP"}
                            </button>
                          </div>
                        )}
                        {verifications.phone.status === "verified" && (
                          <div className="flex items-center gap-2 text-[11px] font-bold text-brand-600">
                            <CheckCircle className="h-4 w-4" />
                            <span>Phone number verified successfully.</span>
                          </div>
                        )}
                      </>
                    )}

                    <div>
                      <div className="relative group">
                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                          <Lock size={18} />
                        </div>
                        <input
                          type={showPassword ? "text" : "password"}
                          name="password"
                          required
                          minLength={6}
                          autoComplete="current-password"
                          placeholder="Enter your password"
                          className={`w-full pl-12 pr-14 py-4 bg-slate-50 border-2 rounded-lg text-sm font-bold text-slate-700 outline-none transition-all placeholder:text-slate-300 ${getFieldBorderClass("password", isValidPassword(formData.password))}`}
                          value={formData.password}
                          onChange={handleChange}
                          onBlur={handleBlur}
                        />

                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-600 transition-colors px-2"
                          tabIndex={-1}>
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                      {touched.password && formData.password && (
                        <div className="mt-1.5 px-1 text-xs font-semibold transition-all">
                          {isValidPassword(formData.password) ? (
                            <span className="text-emerald-600 flex items-center gap-1.5">
                              <CheckCircle size={14} className="shrink-0" /> Password format valid ({formData.password.length} characters)
                            </span>
                          ) : (
                            <span className="text-rose-500 flex items-center gap-1.5">
                              <AlertCircle size={14} className="shrink-0" /> Password must be at least 6 characters ({formData.password.length}/6)
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    {isLogin && (
                      <div className="flex justify-end mt-1">
                        <button
                          type="button"
                          onClick={() => setForgotPasswordStep(1)}
                          className="text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors"
                        >
                          Forgot Password?
                        </button>
                      </div>
                    )}
                  </>
                )}

                {/* SIGNUP STEP 2 (Business type selection) */}
                {!isLogin && signupStep === 2 && (
                  <div className="space-y-4">
                    <div className="pt-2 space-y-3">
                      {BUSINESS_TYPE_OPTIONS.map((option) => {
                        const Icon = option.icon;
                        const isSelected = formData.businessType === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({ ...prev, businessType: option.value }))
                            }
                            className={`w-full flex items-start gap-4 p-4 rounded-lg border-2 text-left transition-all ${isSelected
                              ? "border-brand-500 bg-brand-50/50"
                              : "border-slate-200 bg-slate-50 hover:border-slate-300"
                              }`}>
                            <div
                              className={`p-2.5 rounded-md ${isSelected ? "bg-brand-100 text-brand-600" : "bg-white text-slate-600 shadow-sm"}`}>
                              <Icon className="w-5 h-5" />
                            </div>
                            <div className="flex-1">
                              <p
                                className={`text-sm font-black ${isSelected ? "text-brand-700" : "text-slate-800"}`}>
                                {option.title}
                              </p>
                              <p className="text-xs text-slate-600 font-medium mt-0.5">
                                {option.description}
                              </p>
                            </div>
                            {isSelected && (
                              <CheckCircle className="w-5 h-5 text-brand-600 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Shop category = admin header categories (from DB) */}
                    {formData.businessType && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-black text-slate-600 uppercase tracking-widest">Shop Category</label>
                        <select
                          name="headerCategoryId"
                          value={formData.headerCategoryId || ""}
                          onChange={(e) => setFormData((prev) => ({ ...prev, headerCategoryId: e.target.value }))}
                          className="w-full px-4 py-3.5 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200"
                        >
                          <option value="">{headerCategoriesLoading ? "Loading categories..." : "Select your shop category"}</option>
                          {headerCategories.map((h) => (
                            <option key={h._id || h.id} value={h._id || h.id}>{h.name}</option>
                          ))}
                        </select>
                        <p className="text-[11px] text-slate-500 font-medium">You can add products only in this category.</p>
                      </div>
                    )}

                    {/* Dynamic Onboarding Fee Notice & Razorpay Pay Button */}
                    <div className="mt-4 p-4 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50/70 to-orange-50/50 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="space-y-0.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-full inline-block">
                            Platform Onboarding Fee
                          </span>
                          <p className="text-xs text-slate-600 font-medium pt-1">
                            {paymentToken ? "Payment verified successfully" : "Mandatory registration fee to proceed"}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="text-xl font-black text-slate-900">
                            ₹{settings?.vendorRegistrationFee ?? 1000}
                          </span>
                          <p className="text-[10px] text-slate-500 font-medium">One-time registration</p>
                        </div>
                      </div>

                      {/* Payment Action / Status */}
                      <div className="pt-2 border-t border-amber-200/60 flex items-center justify-between">
                        {paymentToken ? (
                          <div className="w-full flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                            <span className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                              <CheckCircle size={16} className="text-emerald-600" />
                              Payment Completed (Razorpay Verified)
                            </span>
                            <span className="text-[10px] uppercase font-black text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                              PAID
                            </span>
                          </div>
                        ) : (
                          <div className="w-full flex items-center justify-between gap-3">
                            <p className="text-[11px] text-amber-800 font-semibold">
                              Complete payment to unlock next step
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                if (!formData.businessType) {
                                  setFormData((prev) => ({ ...prev, businessType: "quick_commerce" }));
                                }
                                handlePayOnboardingFee();
                              }}
                              disabled={isPaying}
                              className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-lg shadow-md flex items-center gap-2 cursor-pointer transition-all active:scale-95"
                            >
                              {isPaying ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Opening Razorpay...</span>
                                </>
                              ) : (
                                <>
                                  <CreditCard className="w-4 h-4 text-emerald-400" />
                                  <span>Pay with Razorpay</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* SIGNUP STEP 3 (Shop/business address and service area) */}
                {!isLogin && signupStep === 3 && (
                  <div className="space-y-4">
                    <div className="pt-2">
                      <p className="text-sm font-black text-slate-600 uppercase tracking-widest mb-3">
                        {formData.businessType === "ecommerce"
                          ? "Business Address"
                          : "Shop Location & Service Area"}
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsMapOpen(true)}
                        className={`w-full flex items-center justify-between p-4 rounded-lg border-2 border-dashed transition-all cursor-pointer ${formData.lat
                          ? "border-brand-200 bg-brand-50/50"
                          : "border-slate-200 bg-slate-50 hover:border-slate-300"
                          }`}>
                        <div className="flex items-center gap-3">
                          <div
                            className={`p-2 rounded-md ${formData.lat ? "bg-brand-100 text-brand-600" : "bg-white text-slate-600 shadow-sm"}`}>
                            {formData.lat ? (
                              <CheckCircle className="w-4 h-4" />
                            ) : (
                              <MapPin className="w-4 h-4" />
                            )}
                          </div>
                          <div className="text-left">
                            <p
                              className={`text-xs font-bold ${formData.lat ? "text-brand-700" : "text-slate-600"}`}>
                              {formData.lat
                                ? "Location Selected"
                                : "Pin Shop on Map"}
                            </p>
                            <p className="text-xs text-slate-600 font-medium truncate max-w-[250px]">
                              {formData.lat
                                ? formData.businessType === "ecommerce"
                                  ? formData.address
                                  : `${formData.address} (${formData.radius}km)`
                                : "Precisely mark your shop location"}
                            </p>
                          </div>
                        </div>
                        {formData.lat && (
                          <span className="text-[10px] font-black text-brand-600 bg-brand-100 px-2 py-0.5 rounded-full uppercase tracking-tighter">
                            Verified
                          </span>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="relative group">
                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                          <MapPin size={18} />
                        </div>
                        <input
                          type="text"
                          name="locality"
                          required
                          placeholder="Locality / Area"
                          className="w-full pl-12 pr-6 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all placeholder:text-slate-300"
                          value={formData.locality}
                          onChange={handleChange}
                        />
                      </div>
                      <div>
                        <div className="relative group">
                          <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                            <MapPin size={18} />
                          </div>
                          <input
                            type="text"
                            name="pincode"
                            required
                            placeholder="Pincode"
                            className={`w-full pl-12 pr-6 py-4 bg-slate-50 border-2 rounded-lg text-sm font-bold text-slate-700 outline-none transition-all placeholder:text-slate-300 ${getFieldBorderClass("pincode", isValidPincode(formData.pincode))}`}
                            value={formData.pincode}
                            onChange={handleChange}
                            onBlur={handleBlur}
                          />
                        </div>
                        {touched.pincode && formData.pincode && (
                          <div className="mt-1 px-1 text-xs font-semibold">
                            {isValidPincode(formData.pincode) ? (
                              <span className="text-emerald-600 flex items-center gap-1">
                                <CheckCircle size={13} className="shrink-0" /> Valid 6-digit Pincode
                              </span>
                            ) : (
                              <span className="text-rose-500 flex items-center gap-1">
                                <AlertCircle size={13} className="shrink-0" /> Pincode must be 6 digits ({formData.pincode.length}/6)
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="relative group">
                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                          <MapPin size={18} />
                        </div>
                        <input
                          type="text"
                          name="city"
                          required
                          placeholder="City"
                          className="w-full pl-12 pr-6 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all placeholder:text-slate-300"
                          value={formData.city}
                          onChange={handleChange}
                        />
                      </div>
                      <div className="relative group">
                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                          <MapPin size={18} />
                        </div>
                        <input
                          type="text"
                          name="state"
                          required
                          placeholder="State"
                          className="w-full pl-12 pr-6 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all placeholder:text-slate-300"
                          value={formData.state}
                          onChange={handleChange}
                        />
                      </div>
                    </div>

                    <div className="relative group">
                      <div className="absolute left-5 top-5 text-slate-300 group-focus-within:text-violet-600 transition-colors">
                        <MapPin size={18} />
                      </div>
                      <textarea
                        name="address"
                        rows={3}
                        required
                        placeholder="Full address"
                        className="w-full pl-12 pr-6 py-4 bg-slate-50 border-2 border-transparent rounded-lg text-sm font-bold text-slate-700 outline-none focus:bg-white focus:border-slate-200 transition-all placeholder:text-slate-300 resize-none"
                        value={formData.address}
                        onChange={handleChange}
                      />
                    </div>
                  </div>
                )}

                {/* SIGNUP STEP 4 (Verification documents) */}
                {!isLogin && signupStep === 4 && (
                  <div className="space-y-4">
                    <div className="pt-2">
                      <p className="text-sm font-black text-slate-600 uppercase tracking-widest mb-3">
                        Verification Documents
                      </p>
                      <div className="space-y-3">
                        {REQUIRED_DOCUMENT_CONFIG.map((doc) => (
                          <div key={doc.id} className="relative">
                            <input
                              type="file"
                              id={doc.id}
                              className="hidden"
                              accept="image/*,.pdf"
                              onChange={(e) => handleDocumentChange(e, doc.id)}
                            />
                            <label
                              htmlFor={doc.id}
                              className={`flex items-center justify-between p-3.5 rounded-lg border-2 border-dashed transition-all cursor-pointer ${documents[doc.id]
                                ? "border-brand-200 bg-brand-50/50"
                                : "border-slate-200 bg-slate-50 hover:border-slate-300"
                                }`}>
                              <div className="flex items-center gap-3">
                                <div
                                  className={`p-2 rounded-md ${documents[doc.id] ? "bg-brand-100 text-brand-600" : "bg-white text-slate-600 shadow-sm"}`}>
                                  {documents[doc.id] ? (
                                    <CheckCircle className="w-4 h-4" />
                                  ) : (
                                    <Upload className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="text-left">
                                  <p
                                    className={`text-xs font-bold ${documents[doc.id] ? "text-brand-700" : "text-slate-600"}`}>
                                    {doc.label}
                                  </p>
                                  <p className="text-xs text-slate-600 font-medium truncate max-w-[150px]">
                                    {documents[doc.id]
                                      ? documents[doc.id].name
                                      : "Upload secure PDF or image"}
                                  </p>
                                </div>
                              </div>
                            </label>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex gap-3 pt-2">
                  {!isLogin && signupStep > 1 && (
                    <button
                      type="button"
                      onClick={() => setSignupStep((prev) => Math.max(1, prev - 1))}
                      className="w-1/3 bg-slate-100 text-slate-600 rounded-lg py-4 text-sm font-black tracking-[2px] transition-all hover:bg-slate-200">
                      BACK
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={
                      isLoading ||
                      (!isLogin &&
                        signupStep === 2 &&
                        Number(settings?.vendorRegistrationFee ?? 1000) > 0 &&
                        !paymentToken)
                    }
                    className={`${!isLogin && signupStep > 1 ? "w-2/3" : "w-full"} bg-slate-900 text-white rounded-lg py-4 text-sm font-black tracking-[2px] shadow-[0_25px_50px_-12px_rgba(0,0,0,0.3)] hover:bg-black transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3 group`}>
                    {isLoading
                      ? "WORKING..."
                      : isLogin
                        ? "ENTER DASHBOARD"
                        : signupStep < TOTAL_SIGNUP_STEPS
                          ? "NEXT STEP"
                          : "SUBMIT APPLICATION"}
                    <ArrowRight
                      className="group-hover:translate-x-2 transition-transform"
                      size={20}
                    />
                  </button>
                </div>
              </form>
              )}

              <div className="pt-1 border-t border-slate-50 flex flex-col items-center gap-1">
                <p className="text-slate-600 font-bold text-sm">
                  {isLogin ? "New to the platform?" : "Already part of us?"}{" "}
                  <button
                    onClick={() => {
                      setIsLogin(!isLogin);
                      setSignupStep(1);
                      setVerifications({
                        email: createInitialVerificationState(),
                        phone: createInitialVerificationState(),
                      });
                    }}
                    className="text-slate-900 hover:text-black transition-colors px-2">
                    {isLogin ? "Register Store" : "Sign In"}
                  </button>
                </p>
              </div>
        </div>



      {isMapOpen && (
        <MapPicker
          isOpen={isMapOpen}
          onClose={() => setIsMapOpen(false)}
          onConfirm={handleLocationSelect}
          preferCurrentLocationOnOpen={true}
          initialLocation={
            formData.lat ? { lat: formData.lat, lng: formData.lng } : null
          }
          initialRadius={formData.radius}
          hideRadius={formData.businessType === "ecommerce"}
          title={
            formData.businessType === "ecommerce"
              ? "Select Business Address"
              : "Select Shop Location"
          }
        />
      )}

      {shopChoices.length > 0 && (
        <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[85dvh] flex flex-col pb-[env(safe-area-inset-bottom)]">
            <div className="px-5 pt-5 pb-3 border-b border-slate-100">
              <h3 className="text-lg font-black text-slate-900">Choose your shop</h3>
              <p className="text-xs text-slate-500 mt-1">You have more than one shop with these details. Select the shop you want to open.</p>
            </div>
            <div className="overflow-y-auto p-3 space-y-2">
              {shopChoices.map((shop) => (
                <button
                  key={shop._id}
                  type="button"
                  disabled={isLoading}
                  onClick={() => handlePickShop(shop._id)}
                  className="w-full text-left rounded-2xl border border-slate-200 px-4 py-3 hover:border-slate-900 hover:bg-slate-50 active:scale-[0.99] transition-all disabled:opacity-60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 truncate">{shop.shopName}</span>
                    {shop.businessType && (
                      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide rounded-full bg-slate-100 text-slate-700 px-2 py-0.5">
                        {shop.businessType === "ecommerce" ? "E-Commerce" : "Quick Commerce"}
                      </span>
                    )}
                  </div>
                  {shop.address && <p className="text-xs text-slate-500 mt-1 line-clamp-2">{shop.address}</p>}
                </button>
              ))}
            </div>
            <div className="p-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShopChoices([])}
                className="w-full rounded-2xl py-3 font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-all"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Auth;
