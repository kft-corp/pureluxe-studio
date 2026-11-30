import { SkeletonRegion, ToolbarSkeleton } from "@/components/feedback";
import { ShellPage } from "@/components/shell";
import { ContentSection, PageStack } from "@/components/ui";
import { pageCopy } from "@/config/page-copy";

export default function RatesLoading() {
  return (
    <ShellPage {...pageCopy.rates}>
      <SkeletonRegion label="Loading properties">
        <PageStack>
          <ToolbarSkeleton />
          <ContentSection title="…" description="…">
            <div className="h-40 animate-pulse rounded-md bg-surface-subtle" />
          </ContentSection>
        </PageStack>
      </SkeletonRegion>
    </ShellPage>
  );
}
