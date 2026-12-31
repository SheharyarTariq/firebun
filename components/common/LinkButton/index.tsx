import Link from "next/link";
import { buttonStyles, type ButtonSize, type ButtonVariant } from "@/components/common/Button";

interface LinkButtonProps extends React.ComponentProps<typeof Link> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  startIcon?: React.ReactNode;
}

/** A link that looks like a `Button`: it goes to another screen instead of doing something here. */
export default function LinkButton({ variant = "primary", size = "md", startIcon, className, children, ...props }: LinkButtonProps) {
  return (
    <Link className={buttonStyles(variant, size, className)} {...props}>
      {startIcon}
      {children}
    </Link>
  );
}
