import PageSkeleton from "@/components/layout/page-skeleton";
import { routes } from "@/utils/routes";

export default function Loading() {
  return <PageSkeleton title="Add items" backHref={routes.ui.inventory} variant="list" filters />;
}
