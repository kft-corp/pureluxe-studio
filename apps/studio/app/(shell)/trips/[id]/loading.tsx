import {
  CardSkeleton,
  DetailHeroSkeleton,
  Skeleton,
  SkeletonRegion,
  TabsSkeleton,
} from "@/components/feedback";
import { ShellPage } from "@/components/shell";
import { PageStack } from "@/components/ui";
import { pageCopy } from "@/config/page-copy";

export default function TripLoading() {
  return (
    <ShellPage {...pageCopy.trip}>
      <SkeletonRegion label="Loading trip">
        <PageStack className="min-w-0">
          <Skeleton className="h-4 w-20" />
          <DetailHeroSkeleton media="tile" actions={2} />
          <TabsSkeleton count={6} />
          <CardSkeleton rows={5} />
        </PageStack>
      </SkeletonRegion>
    </ShellPage>
  );
}
