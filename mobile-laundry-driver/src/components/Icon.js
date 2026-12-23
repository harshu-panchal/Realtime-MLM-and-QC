import {
  ArrowLeft,
  Bell,
  Camera,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  MapPin,
  Navigation,
  Package,
  Phone,
  Receipt,
  ShieldCheck,
  Truck,
  User,
  Wallet,
} from 'lucide-react-native';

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
};

/** The web's components/Icon.jsx: the same lucide icons, by name. */
export default function Icon({ name, size = 22, strokeWidth = 2, color, fill = 'none' }) {
  const Component = ICONS[name];
  if (!Component) return null;
  return <Component size={size} strokeWidth={strokeWidth} color={color} fill={fill} />;
}
