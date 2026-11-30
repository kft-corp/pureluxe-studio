import { SkeletonRegion, ToolbarSkeleton } from "@/components/feedback";
import { ShellPage } from "@/components/shell";
import { ContentSection, PageStack } from "@/components/ui";
import { pageCopy } from "@/config/page-copy";

export default function ImportsLoading() {
  return (
    <ShellPage {...pageCopy.imports}>
      <SkeletonRegion label="Loading import center">
        <PageStack>
          <ToolbarSkeleton />
          <ContentSection title="…" description="…">
            <div className="h-24 animate-pulse rounded-md bg-surface-subtle" />
          </ContentSection>
        </PageStack>
      </SkeletonRegion>
    </ShellPage>
  );
}
