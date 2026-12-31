import PageSkeleton from "@/components/layout/page-skeleton";
import { routes } from "@/utils/routes";

export default function Loading() {
  return <PageSkeleton title="Stock bill" backHref={routes.ui.bills} variant="detail" />;
}
