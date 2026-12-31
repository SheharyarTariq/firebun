import PageSkeleton from "@/components/layout/page-skeleton";
import { routes } from "@/utils/routes";

export default function Loading() {
  return <PageSkeleton title="Suppliers" backHref={routes.ui.inventory} variant="list" />;
}
