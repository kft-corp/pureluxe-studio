"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  LuArrowLeft,
  LuBuilding2,
  LuGlobe,
  LuKeyRound,
  LuMapPin,
} from "react-icons/lu";

import type {
  HotelDirectoryRow,
  KbEntityContact,
  KbEntityMedia,
  KbHotelRoomCategory,
  KbHotelStayInfo,
} from "@pureluxe/db";
import {
  hotelMessages,
  HOTEL_CONTRACT_STATUSES,
  type HotelContractStatus,
  type UpdateHotelBody,
} from "@pureluxe/shared";

import {
  ContentSection,
  DETAIL_EMPTY_VALUE,
  DetailField,
  DirectoryBackLink,
  PageStack,
  PageToolbar,
  SettingsRow,
  SnapshotCard,
  studioButtonClass,
  studioControl,
  Switch,
} from "@/components/ui";
import { linkHotelProperty, patchHotel } from "@/lib/api";
import { showOptionalSuccessToast } from "@/lib/feedback/toast";
import { pageRoutes } from "@/lib/routes";
import { cn } from "@/lib/utils/cn";

import { HotelContactsPanel } from "./hotel-contacts-panel";
import {
  HotelDetailTabs,
  type HotelDetailTab,
} from "./hotel-detail-tabs";
import {
  hotelContractLabel,
  hotelFullAddress,
  hotelMetaLine,
  hotelPricingLabel,
} from "./hotel-format";
import { HotelMediaPanel } from "./hotel-media-panel";
import { HotelRoomsPanel } from "./hotel-rooms-panel";
import { HotelStayInfoPanel } from "./hotel-stay-info-panel";
import {
  HotelActivePill,
  HotelContractPill,
  HotelPricingPill,
  HotelReadyPill,
} from "./hotel-status-pill";

const HOTEL_TABS = [
  "overview",
  "rooms",
  "contacts",
  "media",
  "stay",
] as const satisfies readonly HotelDetailTab[];

function parseTab(raw: string | null): HotelDetailTab {
  if (raw && (HOTEL_TABS as readonly string[]).includes(raw)) {
    return raw as HotelDetailTab;
  }
  return "overview";
}

type HotelDetailContentProps = {
  initialHotel: HotelDirectoryRow;
  initialRooms: KbHotelRoomCategory[];
  initialContacts: KbEntityContact[];
  initialMedia: KbEntityMedia[];
  initialStayInfo: KbHotelStayInfo | null;
  canWrite: boolean;
};

export function HotelDetailContent({
  initialHotel,
  initialRooms,
  initialContacts,
  initialMedia,
  initialStayInfo,
  canWrite,
}: HotelDetailContentProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [hotel, setHotel] = useState(initialHotel);
  const [rooms] = useState(initialRooms);
  const [contacts] = useState(initialContacts);
  const [media] = useState(initialMedia);
  const [stayInfo] = useState(initialStayInfo);
  const [tab, setTabState] = useState<HotelDetailTab>(() =>
    parseTab(searchParams.get("tab")),
  );
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const linked = Boolean(hotel.property_id);
  const ratesHref = hotel.property_id
    ? pageRoutes.rate(hotel.property_id)
    : null;

  useEffect(() => {
    setTabState(parseTab(searchParams.get("tab")));
  }, [searchParams]);

  const setTab = useCallback(
    (next: HotelDetailTab) => {
      setTabState(next);
      const params = new URLSearchParams(searchParams.toString());
      if (next === "overview") {
        params.delete("tab");
      } else {
        params.set("tab", next);
      }
      const search = params.toString();
      router.replace(search ? `${pathname}?${search}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router, searchParams],
  );

  const applyPatch = (patch: UpdateHotelBody) => {
    if (!canWrite || pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const data = await patchHotel(hotel.id, patch);
        setHotel(data.hotel);
        showOptionalSuccessToast(hotelMessages.success.updated);
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : hotelMessages.error.updateEmpty,
        );
      }
    });
  };

  const createRatesProperty = () => {
    if (!canWrite || pending || linked) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await linkHotelProperty(hotel.id, { action: "create" });
        setHotel(result.data.hotel);
        showOptionalSuccessToast(result.message);
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : hotelMessages.error.linkFailed,
        );
      }
    });
  };

  return (
    <PageStack className="min-w-0">
      <div>
        <DirectoryBackLink
          href={pageRoutes.hotels}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted transition hover:text-ink"
        >
          <LuArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
          {hotelMessages.ui.backToHotels}
        </DirectoryBackLink>
      </div>

      {error ? (
        <p className="text-sm text-danger-ink" role="alert">
          {error}
        </p>
      ) : null}

      <PageToolbar className="min-w-0 overflow-hidden">
        <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-avatar-hero text-avatar-hero-ink shadow-sm sm:h-16 sm:w-16">
              <LuBuilding2
                className="h-5 w-5 sm:h-7 sm:w-7"
                strokeWidth={1.5}
                aria-hidden
              />
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="studio-type-entity max-w-full wrap-break-word text-ink">
                  {hotel.name}
                </h2>
                <HotelContractPill status={hotel.contract_status} />
                <HotelReadyPill ready={hotel.client_ready} />
                <HotelActivePill active={hotel.active} />
                <HotelPricingPill linked={linked} href={ratesHref} />
              </div>

              <p className="studio-type-meta mt-1 wrap-break-word text-ink-muted">
                {hotelMetaLine(hotel)}
              </p>
            </div>
          </div>

          <div className="flex w-full flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end lg:w-auto lg:shrink-0">
            {ratesHref ? (
              <Link
                href={ratesHref}
                className={cn(
                  studioButtonClass("primary", "md"),
                  "w-full justify-center sm:w-auto",
                )}
              >
                {hotelMessages.ui.openRates}
              </Link>
            ) : canWrite ? (
              <button
                type="button"
                onClick={createRatesProperty}
                disabled={pending}
                className={cn(
                  studioButtonClass("primary", "md"),
                  "w-full justify-center sm:w-auto",
                )}
              >
                {pending
                  ? hotelMessages.ui.creatingRatesProperty
                  : hotelMessages.ui.createRatesProperty}
              </button>
            ) : (
              <span className="text-sm text-ink-subtle">
                {hotelMessages.ui.noRatesProperty}
              </span>
            )}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SnapshotCard
            label={hotelMessages.ui.websiteLabel}
            value={hotel.website_url?.trim() || DETAIL_EMPTY_VALUE}
          />
          <SnapshotCard
            label={hotelMessages.ui.atlasKeyLabel}
            value={hotel.external_key?.trim() || DETAIL_EMPTY_VALUE}
            hint={hotelMessages.ui.atlasKeyHint}
          />
          <SnapshotCard
            label={hotelMessages.ui.ratesSnapshotLabel}
            value={hotelPricingLabel(hotel)}
            hint={
              linked
                ? hotelMessages.ui.ratesSnapshotHintLinked
                : canWrite
                  ? hotelMessages.ui.ratesSnapshotCtaUnlinked
                  : hotelMessages.ui.ratesSnapshotHintUnlinked
            }
          />
        </div>
      </PageToolbar>

      <HotelDetailTabs
        activeTab={tab}
        onTabChange={setTab}
        roomCount={rooms.length}
        contactCount={contacts.length}
        mediaCount={media.length}
      />

      {tab === "overview" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <ContentSection title={hotelMessages.ui.overviewTitle}>
            <div className="space-y-3 px-5 py-4 sm:px-6">
              <DetailField
                icon={LuBuilding2}
                label={hotelMessages.ui.brandLabel}
                value={hotel.brand ?? DETAIL_EMPTY_VALUE}
              />
              <DetailField
                icon={LuMapPin}
                label={hotelMessages.ui.addressLabel}
                value={hotelFullAddress(hotel)}
                copyable
              />
              <DetailField
                icon={LuKeyRound}
                label={hotelMessages.ui.atlasKeyLabel}
                value={hotel.external_key ?? DETAIL_EMPTY_VALUE}
                mono
                copyable
              />
              <DetailField
                icon={LuGlobe}
                label={hotelMessages.ui.websiteLabel}
                value={hotel.website_url ?? DETAIL_EMPTY_VALUE}
                href={hotel.website_url}
              />
            </div>
          </ContentSection>

          <ContentSection
            title={hotelMessages.ui.gatesTitle}
            description={hotelMessages.ui.gatesDescription}
          >
            <div className="divide-y divide-divider px-5 sm:px-6">
              <SettingsRow
                label={hotelMessages.ui.activeLabel}
                help={hotelMessages.ui.activeHelp}
              >
                <Switch
                  checked={hotel.active}
                  disabled={!canWrite || pending}
                  label={hotelMessages.ui.activeLabel}
                  onCheckedChange={(active) => applyPatch({ active })}
                />
              </SettingsRow>

              <SettingsRow
                label={hotelMessages.ui.clientReadyLabel}
                help={hotelMessages.ui.clientReadyHelp}
              >
                <Switch
                  checked={hotel.client_ready}
                  disabled={!canWrite || pending}
                  label={hotelMessages.ui.clientReadyLabel}
                  onCheckedChange={(client_ready) =>
                    applyPatch({ client_ready })
                  }
                />
              </SettingsRow>

              <SettingsRow
                label={hotelMessages.ui.contractStatusLabel}
                help={hotelMessages.ui.contractStatusHelp}
                htmlFor="hotel-contract-status"
              >
                <select
                  id="hotel-contract-status"
                  className={cn(studioControl.field, "min-w-44 px-3")}
                  disabled={!canWrite || pending}
                  value={hotel.contract_status}
                  onChange={(event) =>
                    applyPatch({
                      contract_status: event.target
                        .value as HotelContractStatus,
                    })
                  }
                >
                  {HOTEL_CONTRACT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {hotelContractLabel(status)}
                    </option>
                  ))}
                </select>
              </SettingsRow>
            </div>
          </ContentSection>
        </div>
      ) : null}

      {tab === "rooms" ? <HotelRoomsPanel rooms={rooms} /> : null}
      {tab === "contacts" ? (
        <HotelContactsPanel contacts={contacts} />
      ) : null}
      {tab === "media" ? <HotelMediaPanel media={media} /> : null}
      {tab === "stay" ? <HotelStayInfoPanel stayInfo={stayInfo} /> : null}
    </PageStack>
  );
}
