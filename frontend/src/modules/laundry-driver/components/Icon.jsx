import { Truck, Package, Receipt, User, Bell, Wallet, MapPin, Navigation, Phone, Camera, FileText, ShieldCheck, Check, ArrowLeft, ChevronRight, Eye, EyeOff } from 'lucide-react'

const ICONS = {
  truck: Truck,
  box: Package,
  receipt: Receipt,
  user: User,
  bell: Bell,
  wallet: Wallet,
  pin: MapPin,
  navigate: Navigation,
  phone: Phone,
  camera: Camera,
  file: FileText,
  shield: ShieldCheck,
  check: Check,
  back: ArrowLeft,
  chevron: ChevronRight,
  eye: Eye,
  eyeOff: EyeOff,
}

export default function Icon({ name, size = 22, strokeWidth = 2 }) {
  const Component = ICONS[name]
  if (!Component) return null
  return <Component size={size} strokeWidth={strokeWidth} aria-hidden="true" />
}
