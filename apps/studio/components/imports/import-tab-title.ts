import { importMessages } from "@pureluxe/shared";

/** Human label for an Atlas or Rates workbook tab name. */
export function importTabTitle(tabName: string): string {
  switch (tabName) {
    case "Hotels":
      return importMessages.ui.tabHotels;
    case "Cities":
      return importMessages.ui.tabCities;
    case "Airports":
      return importMessages.ui.tabAirports;
    case "Country_Facts":
      return importMessages.ui.tabCountryFacts;
    case "Season_Windows":
      return importMessages.ui.tabSeasonWindows;
    case "Visa_Rules":
      return importMessages.ui.tabVisaRules;
    case "Destination_Facts":
      return importMessages.ui.tabDestinationFacts;
    case "Audience_Notes":
      return importMessages.ui.tabAudienceNotes;
    case "Rooms":
      return importMessages.ui.tabRooms;
    case "Contacts":
      return importMessages.ui.tabContacts;
    case "Media":
      return importMessages.ui.tabMedia;
    case "Stay_Info":
      return importMessages.ui.tabStayInfo;
    case "Consortia":
      return importMessages.ui.tabConsortia;
    case "Partner_Perks":
      return importMessages.ui.tabPartnerPerks;
    case "Amenities":
      return importMessages.ui.tabAmenities;
    case "Nearby_POIs":
      return importMessages.ui.tabNearbyPois;
    case "Property_Reports":
      return importMessages.ui.tabPropertyReports;
    case "Feedback":
      return importMessages.ui.tabFeedback;
    case "Itineraries":
      return importMessages.ui.tabItineraries;
    case "Experiences":
      return importMessages.ui.tabExperiences;
    case "Contracts":
      return importMessages.ui.tabContracts;
    case "Rates":
      return importMessages.ui.tabRates;
    case "Extras_And_Terms":
      return importMessages.ui.tabExtras;
    case "Rate_Perks":
      return importMessages.ui.tabRatePerks;
    case "Supplier_Codes":
      return importMessages.ui.tabSupplierCodes;
    case "Families":
      return importMessages.ui.tabFamilies;
    case "Clients":
      return importMessages.ui.tabClients;
    default:
      return tabName;
  }
}
