import { Bell, WashingMachine, Star, Home, Receipt, Users, Wallet, User, Camera, ArrowLeft, Check, MapPin, Tag, Phone } from 'lucide-react'
import { GiHanger } from 'react-icons/gi'
import { MdIron } from 'react-icons/md'

const ICONS = {
  bell: Bell,
  washer: WashingMachine,
  hanger: GiHanger,
  iron: MdIron,
  star: Star,
  home: Home,
  receipt: Receipt,
  users: Users,
  wallet: Wallet,
  user: User,
  camera: Camera,
  back: ArrowLeft,
  check: Check,
  pin: MapPin,
  tag: Tag,
  phone: Phone,
}

// GiHanger and MdIron are filled glyphs from react-icons and don't take a stroke width.
const FILLED = new Set(['hanger', 'iron'])

export default function Icon({ name, size = 22, strokeWidth = 2 }) {
  const Component = ICONS[name]
  if (!Component) return null
  return FILLED.has(name) ? (
    <Component size={size} aria-hidden="true" />
  ) : (
    <Component size={size} strokeWidth={strokeWidth} aria-hidden="true" />
  )
}
