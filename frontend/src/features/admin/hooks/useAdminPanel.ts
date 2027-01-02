import {useAdminAgendaState} from "../state/useAdminAgendaState";
import {useAdminAgenda} from "./useAdminAgenda";
import {useAdminBack} from "./useAdminBack";
import {useAdminClientsState} from "../state/useAdminClientsState";
import {useAdminFinance} from "./useAdminFinance";
import {useAdminNavigation} from "./useAdminNavigation";
import {useAdminNotifications} from "./useAdminNotifications";
import {useAdminScheduleState} from "../state/useAdminScheduleState";
import {useAdminServicesState} from "../state/useAdminServicesState";
import {useAdminSessionState} from "../state/useAdminSessionState";
import {useAdminSession} from "./useAdminSession";
import {useAgendaCards} from "../views/useAgendaCards";
import {useAppointmentEditorState} from "../state/useAppointmentEditorState";
import {useAppointmentEditorView} from "../views/useAppointmentEditorView";
import {useAppointmentEditor} from "./useAppointmentEditor";
import {useAppointmentSwap} from "./useAppointmentSwap";
import {useClientEditor} from "./useClientEditor";
import {useClientHistory} from "./useClientHistory";
import {useClientList} from "./useClientList";
import {useClientLookup} from "./useClientLookup";
import {useManualBookingState} from "../state/useManualBookingState";
import {useManualBooking} from "./useManualBooking";
import {useNailRecords} from "./useNailRecords";
import {useScheduleBlocks} from "./useScheduleBlocks";
import {useScheduleConfig} from "./useScheduleConfig";
import {useServiceSettings} from "./useServiceSettings";
import {useAppointmentStatus} from "./useAppointmentStatus";

/**
 * Junta os estados e as regras do painel. As partes de baixo usam as de cima.
 */
export function useAdminPanel() {
    const sessionState = useAdminSessionState();
    const agendaState = useAdminAgendaState();
    const manualState = useManualBookingState();
    const editorState = useAppointmentEditorState();
    const clientsState = useAdminClientsState();
    const scheduleState = useAdminScheduleState();
    const servicesState = useAdminServicesState();
    const session = useAdminSession({...sessionState, ...manualState, ...clientsState});
    const notifications = useAdminNotifications(sessionState);
    const lookup = useClientLookup();
    const editor = useAppointmentEditor({...sessionState, ...agendaState, ...editorState, ...clientsState});
    const history = useClientHistory({...sessionState, ...agendaState, ...editorState, ...clientsState, ...session, ...editor});
    const nailRecords = useNailRecords({...sessionState, ...clientsState, ...lookup});
    const clientList = useClientList({...sessionState, ...editorState, ...clientsState, ...session, ...lookup});
    const swap = useAppointmentSwap({...sessionState, ...editorState, ...lookup, ...clientList});
    const clientEditor = useClientEditor({...sessionState, ...clientsState, ...session, ...lookup});
    const manual = useManualBooking({...sessionState, ...agendaState, ...manualState, ...lookup, ...editor, ...clientList});
    const agenda = useAdminAgenda({...sessionState, ...agendaState, ...editorState, ...editor});
    const finance = useAdminFinance({...sessionState, ...agendaState, ...editorState, ...clientsState});
    const messages = useAppointmentStatus();
    const scheduleConfig = useScheduleConfig({...sessionState, ...scheduleState, ...manual});
    const blocks = useScheduleBlocks({...sessionState, ...scheduleState});
    const services = useServiceSettings({...sessionState, ...servicesState});
    const navigation = useAdminNavigation({...sessionState, ...agendaState, ...manualState});
    useAdminBack({...sessionState, ...editorState, ...clientsState, ...history, ...navigation});
    const editorView = useAppointmentEditorView({...sessionState, ...editorState, ...editor});
    const cards = useAgendaCards({...sessionState, ...editorState, ...scheduleState, ...editor, ...clientList, ...finance, ...messages, ...blocks, ...editorView});

    return {
        ...sessionState,
        ...agendaState,
        ...manualState,
        ...editorState,
        ...clientsState,
        ...scheduleState,
        ...servicesState,
        ...session,
        ...notifications,
        ...lookup,
        ...editor,
        ...history,
        ...nailRecords,
        ...clientList,
        ...swap,
        ...clientEditor,
        ...manual,
        ...agenda,
        ...finance,
        ...messages,
        ...scheduleConfig,
        ...blocks,
        ...services,
        ...navigation,
        ...editorView,
        ...cards,
    };
}

export type AdminPanelModel = ReturnType<typeof useAdminPanel>;
