import { Suspense } from "react";
import { notFound } from "next/navigation";
import { isQuoteAccepted, isTripClosed } from "@pureluxe/domain";
import { hasPermission } from "@pureluxe/shared";

import { JourneyPage } from "@/components/trips/journey-page";
import { ShellModulePage } from "@/components/shell";
import { pageCopy } from "@/config/page-copy";
import { requireActiveStudioSession } from "@/lib/auth/session-with-permissions";
import { getJourney } from "@/lib/trips";

type TripPageProps = {
  params: Promise<{ id: string }>;
};

export default async function TripPage({ params }: TripPageProps) {
  const session = await requireActiveStudioSession();
  const canWrite = hasPermission(session.permissions, "trips.write");
  const canBook = hasPermission(session.permissions, "bookings.write");
  const { id } = await params;

  let journey;
  try {
    journey = await getJourney(id);
  } catch {
    notFound();
  }

  const canRestoreQuote =
    hasPermission(session.permissions, "trip_builder.write") &&
    !isQuoteAccepted(journey.status) &&
    !isTripClosed(journey.status);

  return (
    <ShellModulePage module="trips" {...pageCopy.trip}>
      <Suspense fallback={null}>
        <JourneyPage
          journey={journey}
          canWrite={canWrite}
          canBook={canBook}
          canRestoreQuote={canRestoreQuote}
        />
      </Suspense>
    </ShellModulePage>
  );
}
