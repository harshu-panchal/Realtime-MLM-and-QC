import React, { useEffect, useState } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import DeliveryLayout from "../layout/DeliveryLayout";
import { setActiveRole, ROLES } from "@core/auth/activeRoleStore";
import { useAuth } from "@core/context/AuthContext";
import { hasRiderDepositRequest, RIDER_ADD_MONEY_STEP_KEY } from "../services/deliveryApi";
import Splash from "../pages/Splash";
import DeliveryAuth from "../pages/DeliveryAuth";
import Dashboard from "../pages/Dashboard";
import OrderDetails from "../pages/OrderDetails";
import Navigation from "../pages/Navigation";
import DeliveryConfirmation from "../pages/DeliveryConfirmation";
import EarningsPage from "../pages/EarningsPage";
import CodCash from "../pages/CodCash";
import OrderHistory from "../pages/OrderHistory";
import Profile from "../pages/Profile";
import PersonalDetails from "../pages/profile/PersonalDetails";
import VehicleInfo from "../pages/profile/VehicleInfo";
import BankAccount from "../pages/profile/BankAccount";
import Documents from "../pages/profile/Documents";
import SafetyPrivacy from "../pages/profile/SafetyPrivacy";
import Settings from "../pages/profile/Settings";
import HelpSupport from "../pages/profile/HelpSupport";
import Withdrawals from "../pages/profile/Withdrawals";
import Notifications from "../pages/Notifications";

const DeliveryRoutes = () => {
  useEffect(() => {
    setActiveRole(ROLES.DELIVERY);
  }, []);

  // New rider (onboarding fee due): the app opens only after an Add Money request is sent.
  const { user, role } = useAuth();
  const feeDue = role === ROLES.DELIVERY && user?.onboardingPayment?.status === "due";
  const feeAmount = Number(user?.onboardingPayment?.amount) || 1;
  const [depositCheck, setDepositCheck] = useState("checking"); // "checking" | "ok" | "missing"
  useEffect(() => {
    if (!feeDue) return undefined;
    let cancelled = false;
    hasRiderDepositRequest()
      .then((found) => {
        if (cancelled) return;
        if (!found) sessionStorage.setItem(RIDER_ADD_MONEY_STEP_KEY, String(feeAmount));
        setDepositCheck(found ? "ok" : "missing");
      })
      // Network problem: do not lock the rider out; the server still blocks going online while the fee is due.
      .catch(() => !cancelled && setDepositCheck("ok"));
    return () => {
      cancelled = true;
    };
  }, [feeDue, feeAmount]);

  if (feeDue && depositCheck === "missing") return <Navigate to="/delivery/auth" replace />;
  if (feeDue && depositCheck === "checking") {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary-500 border-t-transparent"></div>
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<DeliveryLayout />}>
        <Route path="splash" element={<Splash />} />

        <Route path="auth" element={<DeliveryAuth />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="order-details/:orderId" element={<OrderDetails />} />
        <Route path="navigation" element={<Navigation />} />
        <Route path="confirm-delivery/:orderId" element={<DeliveryConfirmation />} />
        <Route path="earnings" element={<EarningsPage />} />
        <Route path="cod-cash" element={<CodCash />} />
        <Route path="history" element={<OrderHistory />} />
        <Route path="profile" element={<Profile />} />
        <Route path="profile/personal-details" element={<PersonalDetails />} />
        <Route path="profile/vehicle-info" element={<VehicleInfo />} />
        <Route path="profile/bank-account" element={<BankAccount />} />
        <Route path="profile/documents" element={<Documents />} />
        <Route path="profile/safety-privacy" element={<SafetyPrivacy />} />
        <Route path="profile/settings" element={<Settings />} />
        <Route path="profile/help-support" element={<HelpSupport />} />
        <Route path="profile/withdrawals" element={<Withdrawals />} />
        <Route path="profile/cod-cash" element={<CodCash />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="/" element={<Navigate to="dashboard" replace />} />
      </Route>
    </Routes>
  );
};

export default DeliveryRoutes;
