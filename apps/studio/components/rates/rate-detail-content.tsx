"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  LuArrowLeft,
  LuBuilding2,
  LuCoins,
  LuKeyRound,
  LuMapPin,
  LuStickyNote,
} from "react-icons/lu";

import type { PropertyCommercialBundle } from "@pureluxe/db";
import {
  ratesAdminMessages,
  type UpdatePropertyBody,
  type UpsertSupplierCodeBody,
} from "@pureluxe/shared";

import {
  ContentSection,
  DETAIL_EMPTY_VALUE,
  DetailField,
  DirectoryBackLink,
  PageStack,
  PageToolbar,
  PillTabs,
  SettingsRow,
  SnapshotCard,
  studioButtonClass,
  studioControl,
  Switch,
  type PillTabItem,
} from "@/components/ui";
import {
  patchRatesContract,
  patchRatesContractedRate,
  patchRatesProperty,
  putRatesSupplierCode,
} from "@/lib/api";
import { showApiError, showOptionalSuccessToast } from "@/lib/feedback/toast";
import { pageRoutes } from "@/lib/routes";
import { cn } from "@/lib/utils/cn";

import { RateCodesPanel } from "./rate-codes-panel";
import { RateContractedRatesPanel } from "./rate-contracted-rates-panel";
import { RateContractsPanel } from "./rate-contracts-panel";
import { ratesFullAddress, ratesMetaLine } from "./rates-format";
import {
  RatesActivePill,
  RatesCodesPill,
  RatesPreferredPill,
} from "./rates-status-pill";

type RateDetailTab = "overview" | "contracts" | "rates" | "codes";

const RATE_TABS = [
  "overview",
  "contracts",
  "rates",
  "codes",
] as const satisfies readonly RateDetailTab[];

function parseTab(raw: string | null): RateDetailTab {
  if (raw && (RATE_TABS as readonly string[]).includes(raw)) {
    return raw as RateDetailTab;
  }
  return "overview";
}

function tabLabel(label: string, count: number): string {
  return count > 0 ? `${label} (${count})` : label;
}

type RateDetailContentProps = {
  initialBundle: PropertyCommercialBundle;
  canWrite: boolean;
};

export function RateDetailContent({
  initialBundle,
  canWrite,
}: RateDetailContentProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [property, setProperty] = useState(initialBundle.property);
  const [contracts, setContracts] = useState(initialBundle.contracts);
  const [rates, setRates] = useState(initialBundle.rates);
  const [codes, setCodes] = useState(initialBundle.supplier_codes);
  const hotelAddress = initialBundle.hotel_address;
  const [notesDraft, setNotesDraft] = useState(
    initialBundle.property.booking_notes ?? "",
  );
  const [tab, setTabState] = useState<RateDetailTab>(() =>
    parseTab(searchParams.get("tab")),
  );
  const [transitionPending, startTransition] = useTransition();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = transitionPending || saving;
  const hotelEntityId = initialBundle.hotel_entity_id;

  useEffect(() => {
    setTabState(parseTab(searchParams.get("tab")));
  }, [searchParams]);

  const setTab = useCallback(
    (next: RateDetailTab) => {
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

  const tabItems: readonly PillTabItem<RateDetailTab>[] = [
    { id: "overview", label: ratesAdminMessages.ui.tabOverview },
    {
      id: "contracts",
      label: tabLabel(ratesAdminMessages.ui.tabContracts, contracts.length),
    },
    {
      id: "rates",
      label: tabLabel(ratesAdminMessages.ui.tabRates, rates.length),
    },
    {
      id: "codes",
      label: tabLabel(ratesAdminMessages.ui.tabCodes, codes.length),
    },
  ];

  function run(task: () => Promise<void>) {
    if (!canWrite || pending) return;
    setError(null);
    startTransition(async () => {
      try {
        await task();
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : ratesAdminMessages.ui.updateFailed,
        );
      }
    });
  }

  function patchProperty(patch: UpdatePropertyBody) {
    run(async () => {
      const data = await patchRatesProperty(property.id, patch);
      setProperty(data.property);
      setNotesDraft(data.property.booking_notes ?? "");
      showOptionalSuccessToast(ratesAdminMessages.success.propertyUpdated);
    });
  }

  function toggleContract(contractId: string, active: boolean) {
    run(async () => {
      const row = await patchRatesContract(contractId, { active });
      setContracts((current) =>
        current.map((item) => (item.id === row.id ? row : item)),
      );
      showOptionalSuccessToast(ratesAdminMessages.success.contractUpdated);
    });
  }

  function toggleRate(rateId: string, active: boolean) {
    run(async () => {
      const row = await patchRatesContractedRate(rateId, { active });
      setRates((current) =>
        current.map((item) => (item.id === row.id ? row : item)),
      );
      showOptionalSuccessToast(ratesAdminMessages.success.contractedRateUpdated);
    });
  }

  async function saveRateCost(rateId: string, costAmount: number) {
    if (!canWrite || pending) return false;
    setSaving(true);
    try {
      const row = await patchRatesContractedRate(rateId, {
        cost_amount: costAmount,
      });
      setRates((current) =>
        current.map((item) => (item.id === row.id ? row : item)),
      );
      showOptionalSuccessToast(ratesAdminMessages.success.contractedRateUpdated);
      return true;
    } catch (cause) {
      showApiError(cause);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveCode(body: UpsertSupplierCodeBody) {
    if (!canWrite || pending) return false;
    setSaving(true);
    try {
      const row = await putRatesSupplierCode(property.id, body);
      setCodes((current) => {
        const exists = current.some((item) => item.id === row.id);
        return exists
          ? current.map((item) => (item.id === row.id ? row : item))
          : [...current, row].sort((a, b) =>
              a.supplier_key.localeCompare(b.supplier_key),
            );
      });
      showOptionalSuccessToast(ratesAdminMessages.success.supplierCodeSaved);
      return true;
    } catch (cause) {
      showApiError(cause);
      return false;
    } finally {
      setSaving(false);
    }
  }

  const notesDirty = notesDraft.trim() !== (property.booking_notes ?? "").trim();

  return (
    <PageStack className="min-w-0">
      <div>
        <DirectoryBackLink
          href={pageRoutes.rates}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted transition hover:text-ink"
        >
          <LuArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
          {ratesAdminMessages.ui.backToRates}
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
                  {property.name}
                </h2>
                <RatesActivePill active={property.active} />
                <RatesPreferredPill preferred={property.preferred_partner} />
                {codes.length > 0 ? <RatesCodesPill hasCode /> : null}
              </div>
              <p className="studio-type-meta mt-1 wrap-break-word text-ink-muted">
                {ratesMetaLine(property)}
              </p>
            </div>
          </div>

          <div className="flex w-full flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end lg:w-auto lg:shrink-0">
            {hotelEntityId ? (
              <Link
                href={pageRoutes.hotel(hotelEntityId)}
                className={cn(
                  studioButtonClass("primary", "md"),
                  "w-full justify-center sm:w-auto",
                )}
              >
                {ratesAdminMessages.ui.openAtlasHotel}
              </Link>
            ) : (
              <span className="text-sm text-ink-subtle">
                {ratesAdminMessages.ui.noAtlasHotelShort}
              </span>
            )}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SnapshotCard
            label={ratesAdminMessages.ui.tabContracts}
            value={String(contracts.filter((row) => row.active).length)}
            hint={ratesAdminMessages.ui.totalHint.replace(
              "{n}",
              String(contracts.length),
            )}
          />
          <SnapshotCard
            label={ratesAdminMessages.ui.tabRates}
            value={String(rates.filter((row) => row.active).length)}
            hint={ratesAdminMessages.ui.totalHint.replace(
              "{n}",
              String(rates.length),
            )}
          />
          <SnapshotCard
            label={ratesAdminMessages.ui.tabCodes}
            value={String(codes.filter((row) => row.active).length)}
            hint={ratesAdminMessages.ui.totalHint.replace(
              "{n}",
              String(codes.length),
            )}
          />
        </div>
      </PageToolbar>

      <PillTabs
        items={tabItems}
        value={tab}
        onChange={setTab}
        ariaLabel={ratesAdminMessages.ui.tabsAria}
      />

      {tab === "overview" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <ContentSection title={ratesAdminMessages.ui.overviewTitle}>
            <div className="space-y-3 px-5 py-4 sm:px-6">
              <DetailField
                icon={LuBuilding2}
                label={ratesAdminMessages.ui.brandLabel}
                value={property.brand ?? DETAIL_EMPTY_VALUE}
              />
              <DetailField
                icon={LuMapPin}
                label={ratesAdminMessages.ui.addressLabel}
                value={ratesFullAddress(property, hotelAddress)}
                copyable
              />
              <DetailField
                icon={LuKeyRound}
                label={ratesAdminMessages.ui.externalKeyLabel}
                value={property.external_key ?? DETAIL_EMPTY_VALUE}
                mono
                copyable
              />
              <DetailField
                icon={LuCoins}
                label={ratesAdminMessages.ui.currencyLabel}
                value={property.default_currency}
              />
            </div>
          </ContentSection>

          <ContentSection
            title={ratesAdminMessages.ui.gatesTitle}
            description={ratesAdminMessages.ui.gatesDescription}
          >
            <div className="divide-y divide-divider px-5 sm:px-6">
              <SettingsRow
                label={ratesAdminMessages.ui.activeLabel}
                help={ratesAdminMessages.ui.activeHelp}
              >
                <Switch
                  checked={property.active}
                  disabled={!canWrite || pending}
                  label={ratesAdminMessages.ui.activeLabel}
                  onCheckedChange={(active) => patchProperty({ active })}
                />
              </SettingsRow>

              <SettingsRow
                label={ratesAdminMessages.ui.preferredLabel}
                help={ratesAdminMessages.ui.preferredHelp}
              >
                <Switch
                  checked={property.preferred_partner}
                  disabled={!canWrite || pending}
                  label={ratesAdminMessages.ui.preferredLabel}
                  onCheckedChange={(preferred_partner) =>
                    patchProperty({ preferred_partner })
                  }
                />
              </SettingsRow>

              <SettingsRow
                label={ratesAdminMessages.ui.liveRatesLabel}
                help={ratesAdminMessages.ui.liveRatesHelp}
              >
                <Switch
                  checked={property.live_rates_enabled}
                  disabled={!canWrite || pending}
                  label={ratesAdminMessages.ui.liveRatesLabel}
                  onCheckedChange={(live_rates_enabled) => patchProperty({ live_rates_enabled })}
                />
              </SettingsRow>

              <div className="space-y-1.5 py-3.5">
                <label
                  htmlFor="rates-booking-notes"
                  className="flex items-center gap-1.5 text-sm font-medium text-ink"
                >
                  <LuStickyNote
                    className="h-3.5 w-3.5 text-ink-muted"
                    aria-hidden
                  />
                  {ratesAdminMessages.ui.bookingNotesLabel}
                </label>
                <p className="text-xs text-ink-muted">
                  {ratesAdminMessages.ui.bookingNotesHelp}
                </p>
                <textarea
                  id="rates-booking-notes"
                  rows={4}
                  maxLength={4000}
                  value={notesDraft}
                  disabled={!canWrite || pending}
                  onChange={(event) => setNotesDraft(event.target.value)}
                  className={cn(studioControl.field, "h-auto px-3 py-2")}
                />
                {canWrite ? (
                  <button
                    type="button"
                    disabled={pending || !notesDirty}
                    onClick={() =>
                      patchProperty({
                        booking_notes: notesDraft.trim() || null,
                      })
                    }
                    className={studioButtonClass("secondary", "sm")}
                  >
                    {pending
                      ? ratesAdminMessages.ui.bookingNotesSaving
                      : ratesAdminMessages.ui.bookingNotesSave}
                  </button>
                ) : null}
              </div>
            </div>
          </ContentSection>
        </div>
      ) : null}

      {tab === "contracts" ? (
        <RateContractsPanel
          contracts={contracts}
          canWrite={canWrite}
          pending={pending}
          onToggleActive={toggleContract}
        />
      ) : null}
      {tab === "rates" ? (
        <RateContractedRatesPanel
          rates={rates}
          canWrite={canWrite}
          pending={pending}
          onToggleActive={toggleRate}
          onSaveCost={saveRateCost}
        />
      ) : null}
      {tab === "codes" ? (
        <RateCodesPanel
          codes={codes}
          canWrite={canWrite}
          pending={pending}
          onSave={saveCode}
        />
      ) : null}
    </PageStack>
  );
}
