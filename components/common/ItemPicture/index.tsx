import Image from "next/image";
import { cn } from "@/utils/cn";

interface ItemPictureProps {
  /** A path from `utils/food-images`; nothing is drawn without one. */
  src: string | null;
  /** Tailwind size (default 40px). The files are 168px, sharp up to 56px on a 3x phone. */
  className?: string;
}

/**
 * The picture of a menu item. Decorative: it always sits beside the item's name, so it has no
 * alt text. Served as is (`unoptimized`) — the files are already small, and a plain path is
 * what the service worker can keep on the phone.
 */
export default function ItemPicture({ src, className }: ItemPictureProps) {
  if (!src) return null;
  return <Image src={src} alt="" width={56} height={56} unoptimized draggable={false} className={cn("h-10 w-10 shrink-0 object-contain", className)} />;
}
