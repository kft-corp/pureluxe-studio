import { Suspense } from "react";
import { notFound } from "next/navigation";
import { hasPermission } from "@pureluxe/shared";

import { HotelDetailContent } from "@/components/hotels";
import { ShellModulePage } from "@/components/shell";
import { pageCopy } from "@/config/page-copy";
import { requireActiveStudioSession } from "@/lib/auth/session-with-permissions";
import { getHotelProfile } from "@/lib/hotels";

type HotelDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function HotelDetailPage({
  params,
}: HotelDetailPageProps) {
  const session = await requireActiveStudioSession();
  const canWrite = hasPermission(session.permissions, "knowledge.write");
  const { id } = await params;

  let profile;
  try {
    profile = await getHotelProfile(id);
  } catch {
    notFound();
  }

  return (
    <ShellModulePage module="knowledge" {...pageCopy.hotel}>
      <Suspense fallback={null}>
        <HotelDetailContent
          initialHotel={profile.hotel}
          initialRooms={profile.rooms}
          initialContacts={profile.contacts}
          initialMedia={profile.media}
          initialStayInfo={profile.stay_info}
          canWrite={canWrite}
        />
      </Suspense>
    </ShellModulePage>
  );
}
