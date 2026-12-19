import { accountMessages } from "./account";
import { authMessages } from "./auth";
import { bookingMessages } from "./bookings";
import { clientMessages } from "./clients";
import { commonMessages } from "./common";
import { dbMessages } from "./db";
import { hotelMessages } from "./hotels";
import { importMessages } from "./imports";
import {
  mcpIsHardFailure,
  mcpMessages,
  mcpNegativeResult,
  type McpNegativeResult,
} from "./mcp";
import { placeMessages } from "./places";
import {
  RATE_SHOP_DRAFT_HOURS,
  RATE_SHOP_DRAFT_MS,
  RATE_SHOP_FRESH_HOURS,
  RATE_SHOP_FRESH_MS,
  RATE_SHOP_MATCH_WITHIN_HOURS,
  RATE_SHOP_SEND_FRESH_HOURS,
  RATE_SHOP_SEND_FRESH_MS,
  isRateShopFreshForSend,
  isRateShopOpenForDraft,
  rateMessages,
  rateShopAgeMs,
  rateSourceLabel,
  mcpRateKindLabel,
  mcpRateKindOrder,
  mcpRateMealOrder,
  mcpRateSourceLabel,
  mcpRateTableLabel,
  roomCountAskForParty,
} from "./rates";
import { ratesAdminMessages } from "./rates-admin";
import { teamMessages } from "./team";
import { tripMessages } from "./trips";

/** All user-facing messages — import from @pureluxe/shared in UI and API routes. */
export const messages = {
  success: {
    ...authMessages.success,
    ...accountMessages.success,
    ...bookingMessages.success,
    ...clientMessages.success,
    ...hotelMessages.success,
    ...importMessages.success,
    ...rateMessages.success,
    ...teamMessages.success,
    ...tripMessages.success,
  },
  warn: {
    ...authMessages.warn,
    ...importMessages.warn,
    ...rateMessages.warn,
  },
  error: {
    ...authMessages.error,
    ...bookingMessages.error,
    ...clientMessages.error,
    ...dbMessages.error,
    ...commonMessages.error,
    ...hotelMessages.error,
    ...importMessages.error,
    ...rateMessages.error,
    ...teamMessages.error,
    ...tripMessages.error,
  },
} as const;

export {
  accountMessages,
  authMessages,
  bookingMessages,
  clientMessages,
  commonMessages,
  dbMessages,
  hotelMessages,
  importMessages,
  mcpMessages,
  mcpIsHardFailure,
  mcpNegativeResult,
  type McpNegativeResult,
  placeMessages,
  RATE_SHOP_DRAFT_HOURS,
  RATE_SHOP_DRAFT_MS,
  RATE_SHOP_FRESH_HOURS,
  RATE_SHOP_FRESH_MS,
  RATE_SHOP_MATCH_WITHIN_HOURS,
  RATE_SHOP_SEND_FRESH_HOURS,
  RATE_SHOP_SEND_FRESH_MS,
  isRateShopFreshForSend,
  isRateShopOpenForDraft,
  rateMessages,
  rateShopAgeMs,
  ratesAdminMessages,
  rateSourceLabel,
  mcpRateKindLabel,
  mcpRateKindOrder,
  mcpRateMealOrder,
  mcpRateSourceLabel,
  mcpRateTableLabel,
  roomCountAskForParty,
  teamMessages,
  tripMessages,
};
