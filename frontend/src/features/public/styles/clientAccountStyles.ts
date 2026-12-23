import { clientAccountHeaderAndLoginStyles } from "./account/headerAndLogin";
import { clientAccountWeekAndMonthPickerStyles } from "./account/weekAndMonthPicker";
import { clientAccountAuthMessagesStyles } from "./account/authMessages";
import { clientAccountAccountPagesStyles } from "./account/accountPages";
import { clientAccountProfileAndEditingStyles } from "./account/profileAndEditing";
import { clientAccountBookingGateStyles } from "./account/bookingGate";
import { clientAccountLoadingAndMobileStyles } from "./account/loadingAndMobile";

// A ordem importa: os blocos de baixo complementam os de cima.
export const clientAccountStyles = [
    clientAccountHeaderAndLoginStyles,
    clientAccountWeekAndMonthPickerStyles,
    clientAccountAuthMessagesStyles,
    clientAccountAccountPagesStyles,
    clientAccountProfileAndEditingStyles,
    clientAccountBookingGateStyles,
    clientAccountLoadingAndMobileStyles,
].join("");
