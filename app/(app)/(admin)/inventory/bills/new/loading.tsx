import PageSkeleton from "@/components/layout/page-skeleton";
import { routes } from "@/utils/routes";

export default function Loading() {
  return <PageSkeleton title="New stock bill" backHref={routes.ui.bills} variant="form" />;
}
