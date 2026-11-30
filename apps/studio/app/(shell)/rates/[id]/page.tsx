import { Suspense } from "react";
import { notFound } from "next/navigation";
import { hasPermission } from "@pureluxe/shared";

import { RateDetailContent } from "@/components/rates";
import { ShellModulePage } from "@/components/shell";
import { pageCopy } from "@/config/page-copy";
import { requireActiveStudioSession } from "@/lib/auth/session-with-permissions";
import { getPropertyCommercial } from "@/lib/rates-admin";

type RateDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function RateDetailPage({ params }: RateDetailPageProps) {
  const session = await requireActiveStudioSession();
  const canWrite = hasPermission(session.permissions, "knowledge.write");
  const { id } = await params;

  let bundle;
  try {
    bundle = await getPropertyCommercial(id);
  } catch {
    notFound();
  }

  return (
    <ShellModulePage module="knowledge" {...pageCopy.rate}>
      <Suspense fallback={null}>
        <RateDetailContent initialBundle={bundle} canWrite={canWrite} />
      </Suspense>
    </ShellModulePage>
  );
}
