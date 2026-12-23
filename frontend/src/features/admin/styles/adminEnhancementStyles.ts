import { adminEnhancementDashboardStyles } from "./enhancements/dashboard";
import { adminEnhancementSectionsAndDatesStyles } from "./enhancements/sectionsAndDates";
import { adminEnhancementBookingCardsStyles } from "./enhancements/bookingCards";
import { adminEnhancementMessagesAndEditingStyles } from "./enhancements/messagesAndEditing";
import { adminEnhancementClientsAndBlocksStyles } from "./enhancements/clientsAndBlocks";
import { adminEnhancementFinanceStyles } from "./enhancements/finance";
import { adminEnhancementActionButtonsStyles } from "./enhancements/actionButtons";
import { adminEnhancementFinanceDetailsStyles } from "./enhancements/financeDetails";
import { adminEnhancementNailRecordsStyles } from "./enhancements/nailRecords";
import { adminEnhancementManualBookingStyles } from "./enhancements/manualBooking";

// A ordem importa: os blocos de baixo complementam os de cima.
export const adminEnhancementStyles = [
    adminEnhancementDashboardStyles,
    adminEnhancementSectionsAndDatesStyles,
    adminEnhancementBookingCardsStyles,
    adminEnhancementMessagesAndEditingStyles,
    adminEnhancementClientsAndBlocksStyles,
    adminEnhancementFinanceStyles,
    adminEnhancementActionButtonsStyles,
    adminEnhancementFinanceDetailsStyles,
    adminEnhancementNailRecordsStyles,
    adminEnhancementManualBookingStyles,
].join("");
