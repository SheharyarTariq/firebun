import PageSkeleton from "@/components/layout/page-skeleton";
import { routes } from "@/utils/routes";

export default function Loading() {
  return <PageSkeleton title="What shops buy" backHref={routes.ui.platform} variant="list" filters hero />;
}
