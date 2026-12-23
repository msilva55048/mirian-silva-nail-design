import {useAppointmentReminder} from "./useAppointmentReminder";
import {useBookingCalendar} from "./useBookingCalendar";
import {useBookingState} from "../state/useBookingState";
import {useBooking} from "./useBooking";
import {useClientAppointments} from "./useClientAppointments";
import {useClientAuth} from "./useClientAuth";
import {useClientData} from "./useClientData";
import {useClientFormsState} from "../state/useClientFormsState";
import {useClientNotificationsState} from "../state/useClientNotificationsState";
import {useClientNotifications} from "./useClientNotifications";
import {useClientOpportunity} from "./useClientOpportunity";
import {useClientProfileEditor} from "./useClientProfileEditor";
import {useClientSessionState} from "../state/useClientSessionState";
import {useClientSession} from "./useClientSession";
import {useClientWaitlistState} from "../state/useClientWaitlistState";
import {useClientWaitlist} from "./useClientWaitlist";
import {usePasswordRecovery} from "./usePasswordRecovery";
import {usePublicSchedule} from "./usePublicSchedule";

/**
 * Junta os estados e as regras da área da cliente. As partes de baixo usam as de cima.
 */
export function usePublicSite() {
    const sessionState = useClientSessionState();
    const formsState = useClientFormsState();
    const notificationsState = useClientNotificationsState();
    const waitlistState = useClientWaitlistState();
    const bookingState = useBookingState();
    const data = useClientData({...sessionState, ...formsState, ...waitlistState, ...bookingState});
    const notifications = useClientNotifications({...sessionState, ...notificationsState});
    const opportunity = useClientOpportunity({...sessionState, ...notificationsState, ...bookingState, ...data});
    const session = useClientSession({...sessionState, ...formsState, ...bookingState, ...data, ...opportunity});
    const reminder = useAppointmentReminder(sessionState);
    const auth = useClientAuth({...sessionState, ...formsState, ...data});
    const recovery = usePasswordRecovery(formsState);
    const profileEditor = useClientProfileEditor({...sessionState, ...formsState, ...bookingState, ...data});
    const appointments = useClientAppointments({...sessionState, ...bookingState, ...data});
    const waitlist = useClientWaitlist({...sessionState, ...waitlistState, ...data});
    const schedule = usePublicSchedule({...waitlistState, ...bookingState});
    const calendar = useBookingCalendar({...sessionState, ...bookingState, ...schedule});
    const booking = useBooking({...sessionState, ...formsState, ...notificationsState, ...bookingState, ...data, ...opportunity, ...profileEditor, ...appointments, ...calendar});

    return {
        ...sessionState,
        ...formsState,
        ...notificationsState,
        ...waitlistState,
        ...bookingState,
        ...data,
        ...notifications,
        ...opportunity,
        ...session,
        ...reminder,
        ...auth,
        ...recovery,
        ...profileEditor,
        ...appointments,
        ...waitlist,
        ...schedule,
        ...calendar,
        ...booking,
    };
}

export type PublicSiteModel = ReturnType<typeof usePublicSite>;
