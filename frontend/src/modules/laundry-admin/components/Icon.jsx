import { LayoutDashboard, ClipboardList, Users, Truck, MapPinned, Map, WashingMachine, Image, Network, Wallet, Receipt, BadgePercent, BarChart3, LifeBuoy, IndianRupee, Undo2, LogOut } from 'lucide-react'

const ICONS = {
  dashboard: LayoutDashboard,
  orders: ClipboardList,
  customers: Users,
  drivers: Truck,
  zones: MapPinned,
  live: Map,
  services: WashingMachine,
  banners: Image,
  referrals: Network,
  finance: Wallet,
  billing: Receipt,
  offers: BadgePercent,
  reports: BarChart3,
  support: LifeBuoy,
  rupee: IndianRupee,
  refund: Undo2,
  logout: LogOut,
}

export default function Icon({ name, size = 20, strokeWidth = 1.9 }) {
  const Component = ICONS[name]
  if (!Component) return null
  return <Component size={size} strokeWidth={strokeWidth} aria-hidden="true" />
}
