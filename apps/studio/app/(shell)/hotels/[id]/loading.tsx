import { SkeletonRegion, ToolbarSkeleton } from "@/components/feedback";
import { ShellPage } from "@/components/shell";
import { ContentSection, PageStack } from "@/components/ui";
import { pageCopy } from "@/config/page-copy";

export default function HotelDetailLoading() {
  return (
    <ShellPage {...pageCopy.hotel}>
      <SkeletonRegion label="Loading hotel">
        <PageStack>
          <ToolbarSkeleton />
          <ContentSection title="…">
            <div className="h-48 animate-pulse rounded-md bg-surface-subtle" />
          </ContentSection>
        </PageStack>
      </SkeletonRegion>
    </ShellPage>
  );
}
