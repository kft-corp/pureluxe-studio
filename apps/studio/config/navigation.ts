import type { IconType } from "react-icons";
import {
  LuBadgePercent,
  LuBuilding2,
  LuCalendarCheck,
  LuCompass,
  LuContactRound,
  LuCreditCard,
  LuFileSpreadsheet,
  LuFileUp,
  LuLayoutDashboard,
  LuLifeBuoy,
  LuListTodo,
  LuLuggage,
  LuPackage,
  LuSettings,
  LuUserCog,
} from "react-icons/lu";

import { TRIP_BUILDER_ENABLED } from "@/config/features";
import { pageRoutes } from "@/lib/routes";
import {
  hasPermission,
  moduleReadPermission,
  type PermissionSlug,
} from "@pureluxe/shared";

export type NavGroupId = "core" | "travel" | "partners" | "business" | "bottom";

export type ShellNavGroup = {
  id: NavGroupId;
  /** Category label. Omit for the untitled top group. */
  title?: string;
  /** `footer` groups are pinned above the user row; `main` groups scroll. */
  placement: "main" | "footer";
};

/**
 * Fixed order of sidebar groups. New modules join one of these — never a new ad-hoc list.
 * A group only appears once it has an item; keep at least two items per titled group.
 */
export const navGroups: readonly ShellNavGroup[] = [
  { id: "core", placement: "main" },
  { id: "travel", title: "Book travel", placement: "main" },
  { id: "partners", title: "Partners", placement: "main" },
  { id: "business", title: "Business", placement: "main" },
  { id: "bottom", placement: "footer" },
];

/** `live` opens a built page; `soon` shows muted with a quiet "soon" label in its group. */
export type NavStatus = "live" | "soon";

export type ShellNavItem = {
  id: string;
  label: string;
  href: string;
  icon: IconType;
  /** Module read permission required to show this item. */
  permission: PermissionSlug;
  group: NavGroupId;
  status: NavStatus;
  /** Position inside its group (or among siblings under the same parent). */
  order: number;
  /**
   * Nest under this parent id (e.g. Inventory children).
   * Parents are top-level items without `parentId`.
   */
  parentId?: string;
};

export const shellNavItems: readonly ShellNavItem[] = [
  {
    id: "home",
    label: "Home",
    href: pageRoutes.home,
    icon: LuLayoutDashboard,
    permission: moduleReadPermission("home"),
    group: "core",
    status: "live",
    order: 1,
  },
  {
    id: "tasks",
    label: "Tasks",
    href: pageRoutes.tasks,
    icon: LuListTodo,
    permission: moduleReadPermission("tasks"),
    group: "core",
    status: "soon",
    order: 2,
  },
  {
    id: "trip-builder",
    label: "Trip Builder",
    href: pageRoutes.tripBuilder,
    icon: LuCompass,
    permission: moduleReadPermission("trip_builder"),
    group: "travel",
    status: "live",
    order: 1,
  },
  {
    id: "trips",
    label: "Trips",
    href: pageRoutes.trips,
    icon: LuLuggage,
    permission: moduleReadPermission("trips"),
    group: "travel",
    status: "live",
    order: 2,
  },
  {
    id: "clients",
    label: "Clients",
    href: pageRoutes.clients,
    icon: LuContactRound,
    permission: moduleReadPermission("clients"),
    group: "travel",
    status: "live",
    order: 3,
  },
  {
    id: "bookings",
    label: "Bookings",
    href: pageRoutes.bookings,
    icon: LuCalendarCheck,
    permission: moduleReadPermission("bookings"),
    group: "travel",
    status: "live",
    order: 4,
  },
  {
    id: "inventory",
    label: "Inventory",
    /** Default landing when opening the parent from compact rail. */
    href: pageRoutes.hotels,
    icon: LuPackage,
    permission: moduleReadPermission("knowledge"),
    group: "partners",
    /** Hidden on sidebar until Inventory is ready for advisors on dev. */
    status: "soon",
    order: 1,
  },
  {
    id: "imports",
    label: "Data sync",
    href: pageRoutes.imports,
    icon: LuFileUp,
    permission: moduleReadPermission("knowledge"),
    group: "partners",
    status: "soon",
    order: 1,
    parentId: "inventory",
  },
  {
    id: "suppliers",
    label: "Hotels & suppliers",
    href: pageRoutes.hotels,
    icon: LuBuilding2,
    permission: moduleReadPermission("knowledge"),
    group: "partners",
    status: "soon",
    order: 2,
    parentId: "inventory",
  },
  {
    id: "rates",
    label: "Rates & contracts",
    href: pageRoutes.rates,
    icon: LuFileSpreadsheet,
    permission: moduleReadPermission("knowledge"),
    group: "partners",
    status: "soon",
    order: 3,
    parentId: "inventory",
  },
  {
    id: "payments",
    label: "Payments",
    href: pageRoutes.payments,
    icon: LuCreditCard,
    permission: moduleReadPermission("payments"),
    group: "business",
    status: "soon",
    order: 2,
  },
  {
    id: "commissions",
    label: "Commissions",
    href: pageRoutes.commissions,
    icon: LuBadgePercent,
    permission: moduleReadPermission("commissions"),
    group: "business",
    status: "soon",
    order: 1,
  },
  {
    id: "trainer",
    label: "Help & training",
    href: pageRoutes.trainer,
    icon: LuLifeBuoy,
    permission: moduleReadPermission("trainer"),
    group: "bottom",
    status: "soon",
    order: 3,
  },
  {
    // Moves inside Settings as a sub-page once Settings is live.
    id: "team",
    label: "Team & Roles",
    href: pageRoutes.team,
    icon: LuUserCog,
    permission: moduleReadPermission("team"),
    group: "bottom",
    status: "live",
    order: 2,
  },
  {
    id: "settings",
    label: "Settings",
    href: pageRoutes.settings,
    icon: LuSettings,
    permission: moduleReadPermission("settings"),
    group: "bottom",
    status: "soon",
    order: 1,
  },
];

export type PlannedNavItem = {
  id: string;
  label: string;
  group: NavGroupId;
  note: string;
};

/**
 * Reserved homes for modules that have no route yet. When one is built, add it to
 * `shellNavItems` with the same id and group so the sidebar layout never changes.
 * Admin pages (Branding, Integrations, Billing) live inside Settings, not the sidebar.
 */
export const plannedNavItems: readonly PlannedNavItem[] = [
  { id: "proposals", label: "Proposals", group: "travel", note: "Quotes and itineraries sent to guests" },
  { id: "documents", label: "Documents", group: "travel", note: "Vouchers, passports, tickets" },
  { id: "travel-calendar", label: "Travel calendar", group: "travel", note: "Arrivals, departures, check-ins" },
  { id: "invoices", label: "Invoices", group: "business", note: "Client invoices and receipts" },
  { id: "reports", label: "Reports", group: "business", note: "Sales and margin reporting" },
];

/** Top-level nav row; may nest Inventory-style children. */
export type ShellNavNode = {
  item: ShellNavItem;
  children: ShellNavItem[];
};

export type ShellNavSection = {
  group: ShellNavGroup;
  items: ShellNavNode[];
};

export type ShellNavigation = {
  main: ShellNavSection[];
  footer: ShellNavSection[];
};

function toNavNodes(flat: ShellNavItem[]): ShellNavNode[] {
  const topLevel = flat
    .filter((item) => !item.parentId)
    .sort((left, right) => left.order - right.order);

  return topLevel.map((item) => ({
    item,
    children: flat
      .filter((child) => child.parentId === item.id)
      .sort((left, right) => left.order - right.order),
  }));
}

/** Sidebar model for one person: their permitted items (live and soon), grouped and ordered. */
export function buildShellNavigation(permissions: readonly string[]): ShellNavigation {
  const visible = shellNavItems.filter(
    (item) =>
      hasPermission(permissions, item.permission) &&
      (TRIP_BUILDER_ENABLED || item.id !== "trip-builder"),
  );

  function sections(placement: ShellNavGroup["placement"]): ShellNavSection[] {
    return navGroups
      .filter((group) => group.placement === placement)
      .map((group) => ({
        group,
        items: toNavNodes(visible.filter((item) => item.group === group.id)),
      }))
      .filter((section) => section.items.length > 0);
  }

  return {
    main: sections("main"),
    footer: sections("footer"),
  };
}

/**
 * Every live page a person can open — used by quick find.
 * Nested children are listed; expandable parents are omitted when they have children.
 */
export function liveNavItems(navigation: ShellNavigation): ShellNavItem[] {
  return [...navigation.main, ...navigation.footer].flatMap((section) =>
    section.items.flatMap((node) => {
      const liveChildren = node.children.filter(
        (child) => child.status === "live",
      );
      if (liveChildren.length > 0) {
        return liveChildren;
      }
      return node.item.status === "live" ? [node.item] : [];
    }),
  );
}
