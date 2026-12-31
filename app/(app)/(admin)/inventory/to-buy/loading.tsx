import PageSkeleton from "@/components/layout/page-skeleton";
import { routes } from "@/utils/routes";

export default function Loading() {
  return <PageSkeleton title="What to buy" backHref={routes.ui.inventory} variant="list" filters />;
}
