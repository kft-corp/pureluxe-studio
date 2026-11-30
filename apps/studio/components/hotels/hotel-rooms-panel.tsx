"use client";

import { useMemo } from "react";
import { LuBedDouble } from "react-icons/lu";

import type { KbHotelRoomCategory } from "@pureluxe/db";
import { hotelMessages } from "@pureluxe/shared";

import { ContentSection, EmptyState } from "@/components/ui";
import {
  MobileCard,
  ResponsiveTable,
  TableCell,
  TableRow,
} from "@/components/ui/responsive-table";

type HotelRoomsPanelProps = {
  rooms: KbHotelRoomCategory[];
};

const COLUMNS = [
  hotelMessages.ui.colRoomName,
  hotelMessages.ui.colBed,
  hotelMessages.ui.colView,
  hotelMessages.ui.colSize,
];
const MIN_WIDTH = "min-w-[32rem]";

export function HotelRoomsPanel({ rooms }: HotelRoomsPanelProps) {
  // Active only — same pattern as Contacts / Media tabs.
  const activeRooms = useMemo(
    () => rooms.filter((room) => room.active),
    [rooms],
  );

  const emptyMessage =
    rooms.length === 0
      ? hotelMessages.ui.roomsEmpty
      : hotelMessages.ui.roomsEmptyFiltered;

  const mobileCards = activeRooms.map((room) => (
    <MobileCard key={room.id}>
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold text-ink">
          {room.name}
        </p>
        {room.external_key ? (
          <p className="mt-0.5 font-mono text-[13px] text-ink-subtle">
            {room.external_key}
          </p>
        ) : null}
        <p className="mt-1.5 text-[13px] text-ink-muted">
          {[room.bed_type, room.room_view, room.room_size]
            .filter(Boolean)
            .join(" · ") || hotelMessages.ui.noValue}
        </p>
      </div>
    </MobileCard>
  ));

  return (
    <ContentSection
      title={hotelMessages.ui.tabRooms}
      count={activeRooms.length || undefined}
    >
      {activeRooms.length === 0 ? (
        <EmptyState icon={LuBedDouble} message={emptyMessage} />
      ) : (
        <ResponsiveTable
          minWidthClassName={MIN_WIDTH}
          columns={COLUMNS}
          mobile={mobileCards}
        >
          {activeRooms.map((room) => (
            <TableRow key={room.id}>
              <TableCell>
                <p className="font-semibold text-ink">{room.name}</p>
                {room.external_key ? (
                  <p className="mt-0.5 font-mono text-[13px] text-ink-subtle">
                    {room.external_key}
                  </p>
                ) : null}
              </TableCell>
              <TableCell className="text-ink-muted">
                {room.bed_type ?? hotelMessages.ui.noValue}
              </TableCell>
              <TableCell className="text-ink-muted">
                {room.room_view ?? hotelMessages.ui.noValue}
              </TableCell>
              <TableCell className="text-ink-muted">
                {room.room_size ?? hotelMessages.ui.noValue}
              </TableCell>
            </TableRow>
          ))}
        </ResponsiveTable>
      )}
    </ContentSection>
  );
}
