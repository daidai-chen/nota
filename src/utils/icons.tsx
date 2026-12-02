import type { LucideIcon } from 'lucide-react';
import {
  BookOpen,
  Briefcase,
  Bus,
  Car,
  CircleEllipsis,
  Coffee,
  CreditCard,
  Film,
  Gamepad2,
  Gift,
  Heart,
  Home,
  Laptop,
  Music,
  Pill,
  Plane,
  PlusCircle,
  RotateCcw,
  Shirt,
  ShoppingBag,
  Sparkles,
  Tag,
  Utensils,
  Wallet,
} from 'lucide-react';

export const CATEGORY_ICON_MAP: Record<string, LucideIcon> = {
  Utensils,
  Coffee,
  Bus,
  Car,
  ShoppingBag,
  Home,
  Gamepad2,
  BookOpen,
  CircleEllipsis,
  Wallet,
  Briefcase,
  Gift,
  RotateCcw,
  PlusCircle,
  Shirt,
  Film,
  Heart,
  Pill,
  Plane,
  Music,
  Laptop,
  Sparkles,
  CreditCard,
  Tag,
};

export const SELECTABLE_ICON_NAMES = Object.keys(CATEGORY_ICON_MAP);

export function CategoryIcon({
  name,
  className = 'w-5 h-5',
  strokeWidth = 1.9,
  size,
}: {
  name: string;
  className?: string;
  strokeWidth?: number;
  size?: number;
}) {
  const Icon = CATEGORY_ICON_MAP[name] ?? Tag;
  return <Icon className={className} strokeWidth={strokeWidth} size={size} />;
}
