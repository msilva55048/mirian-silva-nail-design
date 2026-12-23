import { adminLoginAndPanelStyles } from "./base/loginAndPanel";
import { adminAppointmentsStyles } from "./base/appointments";
import { adminNavigationAndFormsStyles } from "./base/navigationAndForms";
import { adminClientsStyles } from "./base/clients";
import { adminAgendaStyles } from "./base/agenda";
import { adminModalsStyles } from "./base/modals";
import { adminBlocksStyles } from "./base/blocks";
import { adminNewAppointmentStyles } from "./base/newAppointment";
import { adminWeekStyles } from "./base/week";

// A ordem importa: os blocos de baixo complementam os de cima.
export const adminStyles = [
    adminLoginAndPanelStyles,
    adminAppointmentsStyles,
    adminNavigationAndFormsStyles,
    adminClientsStyles,
    adminAgendaStyles,
    adminModalsStyles,
    adminBlocksStyles,
    adminNewAppointmentStyles,
    adminWeekStyles,
].join("");
