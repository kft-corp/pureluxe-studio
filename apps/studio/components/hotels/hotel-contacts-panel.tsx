"use client";

import { useMemo } from "react";
import { LuContactRound } from "react-icons/lu";

import type { KbEntityContact } from "@pureluxe/db";
import { hotelMessages } from "@pureluxe/shared";

import { ContentSection, CopyValueButton, EmptyState } from "@/components/ui";
import {
  MobileCard,
  ResponsiveTable,
  TableCell,
  TableRow,
} from "@/components/ui/responsive-table";

type HotelContactsPanelProps = {
  contacts: KbEntityContact[];
};

const COLUMNS = [
  hotelMessages.ui.colContactName,
  hotelMessages.ui.colContactTitle,
  hotelMessages.ui.colEmail,
  hotelMessages.ui.colPhone,
  hotelMessages.ui.colRoles,
];
const MIN_WIDTH = "min-w-[40rem]";

function contactPhone(contact: KbEntityContact): string | null {
  return contact.phone?.trim() || contact.mobile?.trim() || null;
}

export function HotelContactsPanel({ contacts }: HotelContactsPanelProps) {
  // Active only — hotel contact lists are small; roles show in the table.
  const activeContacts = useMemo(
    () => contacts.filter((contact) => contact.active),
    [contacts],
  );

  const emptyMessage =
    contacts.length === 0
      ? hotelMessages.ui.contactsEmpty
      : hotelMessages.ui.contactsEmptyFiltered;

  const mobileCards = activeContacts.map((contact) => {
    const phone = contactPhone(contact);
    return (
      <MobileCard key={contact.id}>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-ink">
            {contact.name ?? hotelMessages.ui.noValue}
          </p>
          {contact.title ? (
            <p className="mt-0.5 text-[14px] text-ink-muted">{contact.title}</p>
          ) : null}
          <div className="mt-1.5 space-y-1 text-[14px] text-ink-muted">
            {contact.email ? (
              <div className="flex min-w-0 items-center gap-1">
                <a
                  href={`mailto:${contact.email}`}
                  className="min-w-0 truncate text-ink underline-offset-2 hover:underline"
                >
                  {contact.email}
                </a>
                <CopyValueButton
                  value={contact.email}
                  label={hotelMessages.ui.colEmail}
                />
              </div>
            ) : null}
            {phone ? (
              <div className="flex min-w-0 items-center gap-1">
                <p className="min-w-0 truncate">{phone}</p>
                <CopyValueButton
                  value={phone}
                  label={hotelMessages.ui.colPhone}
                />
              </div>
            ) : (
              <p>{hotelMessages.ui.noValue}</p>
            )}
          </div>
          {contact.role_tags.length > 0 ? (
            <p className="mt-1.5 text-[13px] text-ink-subtle">
              {contact.role_tags.join(", ")}
            </p>
          ) : null}
        </div>
      </MobileCard>
    );
  });

  return (
    <ContentSection
      title={hotelMessages.ui.tabContacts}
      count={activeContacts.length || undefined}
    >
      {activeContacts.length === 0 ? (
        <EmptyState icon={LuContactRound} message={emptyMessage} />
      ) : (
        <ResponsiveTable
          minWidthClassName={MIN_WIDTH}
          columns={COLUMNS}
          mobile={mobileCards}
        >
          {activeContacts.map((contact) => {
            const phone = contactPhone(contact);
            return (
              <TableRow key={contact.id}>
                <TableCell>
                  <p className="font-semibold text-ink">
                    {contact.name ?? hotelMessages.ui.noValue}
                  </p>
                </TableCell>
                <TableCell className="text-ink-muted">
                  {contact.title ?? hotelMessages.ui.noValue}
                </TableCell>
                <TableCell className="text-ink-muted">
                  {contact.email ? (
                    <div className="flex min-w-0 items-center gap-1">
                      <a
                        href={`mailto:${contact.email}`}
                        className="min-w-0 truncate underline-offset-2 hover:underline"
                      >
                        {contact.email}
                      </a>
                      <CopyValueButton
                        value={contact.email}
                        label={hotelMessages.ui.colEmail}
                      />
                    </div>
                  ) : (
                    hotelMessages.ui.noValue
                  )}
                </TableCell>
                <TableCell className="text-ink-muted">
                  {phone ? (
                    <div className="flex min-w-0 items-center gap-1">
                      <span className="min-w-0 truncate">{phone}</span>
                      <CopyValueButton
                        value={phone}
                        label={hotelMessages.ui.colPhone}
                      />
                    </div>
                  ) : (
                    hotelMessages.ui.noValue
                  )}
                </TableCell>
                <TableCell className="text-ink-muted">
                  {contact.role_tags.length > 0
                    ? contact.role_tags.join(", ")
                    : hotelMessages.ui.noValue}
                </TableCell>
              </TableRow>
            );
          })}
        </ResponsiveTable>
      )}
    </ContentSection>
  );
}
