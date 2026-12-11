import {
  LayoutDashboard,
  ClipboardList,
  Users,
  Truck,
  Route,
  Settings2,
  MapPinned,
  Map,
  Store,
  WashingMachine,
  BadgePercent,
  Image,
  Receipt,
  Network,
  Wallet,
  BarChart3,
  LifeBuoy,
  PackageCheck,
} from "lucide-react";

// Sidebar of the laundry panel. Kept apart from the screens so the main admin
// can show it without loading them.
const BASE = "/admin/laundry";

export const laundryNavItems = [
  { label: "Dashboard", path: `${BASE}/dashboard`, icon: LayoutDashboard },
  { label: "Orders", path: `${BASE}/orders`, icon: ClipboardList },
  { label: "Customers", path: `${BASE}/customers`, icon: Users },
  { label: "Drivers", path: `${BASE}/drivers`, icon: Truck },
  { label: "Driver Management", path: `${BASE}/driver-management`, icon: Route },
  { label: "Assignment Settings", path: `${BASE}/assignment-settings`, icon: Settings2 },
  { label: "Logistics Settings", path: `${BASE}/logistics-settings`, icon: PackageCheck },
  { label: "Live Map & Dispatch", path: `${BASE}/live`, icon: Map },
  { label: "Service Zones", path: `${BASE}/zones`, icon: MapPinned },
  {
    label: "Laundry Sellers",
    icon: Store,
    children: [
      { label: "Applications", path: `${BASE}/sellers/applications` },
      { label: "All Sellers", path: `${BASE}/sellers/all` },
      { label: "Commission & Payouts", path: `${BASE}/sellers/payouts` },
    ],
  },
  {
    label: "Service Management",
    icon: WashingMachine,
    children: [
      { label: "Category Management", path: `${BASE}/categories` },
      { label: "Subcategory Management", path: `${BASE}/subcategories` },
      { label: "Services & Pricing", path: `${BASE}/services` },
    ],
  },
  { label: "Offers & Discounts", path: `${BASE}/offers`, icon: BadgePercent },
  { label: "Banners", path: `${BASE}/banners`, icon: Image },
  { label: "Fees, GST & Commission", path: `${BASE}/billing`, icon: Receipt },
  { label: "Referral Network", path: `${BASE}/referrals`, icon: Network },
  { label: "Finance & Payouts", path: `${BASE}/finance`, icon: Wallet },
  { label: "Reports & Notifications", path: `${BASE}/reports`, icon: BarChart3 },
  { label: "Terms & Support", path: `${BASE}/content`, icon: LifeBuoy },
];

/** The four shortcuts in the bar at the bottom of the screen on phones. */
export const laundryBottomItems = [
  { label: "Dashboard", path: `${BASE}/dashboard`, icon: LayoutDashboard },
  { label: "Orders", path: `${BASE}/orders`, icon: ClipboardList },
  { label: "Drivers", path: `${BASE}/drivers`, icon: Truck },
  { label: "Finance", path: `${BASE}/finance`, icon: Wallet },
];
