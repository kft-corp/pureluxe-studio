"use client";

import { useMemo } from "react";
import { LuImage } from "react-icons/lu";

import type { KbEntityMedia } from "@pureluxe/db";
import { hotelMessages } from "@pureluxe/shared";

import { ContentSection, EmptyState } from "@/components/ui";
import {
  MobileCard,
  ResponsiveTable,
  TableCell,
  TableRow,
} from "@/components/ui/responsive-table";

type HotelMediaPanelProps = {
  media: KbEntityMedia[];
};

const COLUMNS = [
  hotelMessages.ui.colKind,
  hotelMessages.ui.colUrl,
  hotelMessages.ui.colCaption,
];
const MIN_WIDTH = "min-w-[36rem]";

export function HotelMediaPanel({ media }: HotelMediaPanelProps) {
  // Active only — kind is visible in the table; chips aren't needed for typical lists.
  const activeMedia = useMemo(
    () => media.filter((item) => item.active),
    [media],
  );

  const emptyMessage =
    media.length === 0
      ? hotelMessages.ui.mediaEmpty
      : hotelMessages.ui.mediaEmptyFiltered;

  const mobileCards = activeMedia.map((item) => (
    <MobileCard key={item.id}>
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-ink">{item.kind}</p>
        {item.url ? (
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="mt-1 block truncate text-[14px] text-ink underline-offset-2 hover:underline"
          >
            {item.url}
          </a>
        ) : (
          <p className="mt-1 text-[14px] text-ink-muted">
            {hotelMessages.ui.noValue}
          </p>
        )}
        {item.caption ? (
          <p className="mt-1 text-[13px] text-ink-muted">{item.caption}</p>
        ) : null}
      </div>
    </MobileCard>
  ));

  return (
    <ContentSection
      title={hotelMessages.ui.tabMedia}
      count={activeMedia.length || undefined}
    >
      {activeMedia.length === 0 ? (
        <EmptyState icon={LuImage} message={emptyMessage} />
      ) : (
        <ResponsiveTable
          minWidthClassName={MIN_WIDTH}
          columns={COLUMNS}
          mobile={mobileCards}
        >
          {activeMedia.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <p className="font-semibold text-ink">{item.kind}</p>
              </TableCell>
              <TableCell className="max-w-xs truncate text-ink-muted">
                {item.url ? (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-accent/60 underline-offset-2 hover:text-ink"
                  >
                    {item.url}
                  </a>
                ) : (
                  hotelMessages.ui.noValue
                )}
              </TableCell>
              <TableCell className="text-ink-muted">
                {item.caption ?? hotelMessages.ui.noValue}
              </TableCell>
            </TableRow>
          ))}
        </ResponsiveTable>
      )}
    </ContentSection>
  );
}
