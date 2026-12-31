import PageSkeleton from "@/components/layout/page-skeleton";
import { routes } from "@/utils/routes";

export default function Loading() {
  return <PageSkeleton title="Product" backHref={routes.ui.platformDemand} variant="detail" hero />;
}
