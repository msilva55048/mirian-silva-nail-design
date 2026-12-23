import {useState} from "react";
import {formatDateForInput} from "../../../shared/domain";
import {type AdminAppointment, type AdminAppointmentConfirmation, type AdminClient, type AdminSwapStep} from "../types";

/** Edição, cancelamento e troca de agendamentos. */
export function useAppointmentEditorState() {
    const [selectedAdminAppointment, setSelectedAdminAppointment] = useState<AdminAppointment | null>(null);
    const [appointmentConfirmation, setAppointmentConfirmation] = useState<AdminAppointmentConfirmation | null>(null);
    const [isCancellingAdminAppointment, setIsCancellingAdminAppointment] = useState(false);
    const [expandedAppointmentCardId, setExpandedAppointmentCardId] = useState<string | null>(null);
    const [, setAppointmentSearch] = useState("");
    const [pendingAppointmentNavigationId, setPendingAppointmentNavigationId] = useState<string | null>(null);

    const [updatingPaymentAppointmentIds, setUpdatingPaymentAppointmentIds] = useState<string[]>([]);
    const [editAppointmentName, setEditAppointmentName] = useState("");
    const [editAppointmentPhone, setEditAppointmentPhone] = useState("");
    const [editAppointmentEmail, setEditAppointmentEmail] = useState("");
    const [editAppointmentMusicTaste, setEditAppointmentMusicTaste] = useState("");
    const [editAppointmentService, setEditAppointmentService] = useState("");
    const [editAppointmentDate, setEditAppointmentDate] = useState("");
    const [editAppointmentTime, setEditAppointmentTime] = useState("");
    const [showEditDateTimePicker, setShowEditDateTimePicker] = useState(false);
    const [editWeekReferenceDate, setEditWeekReferenceDate] = useState(formatDateForInput(new Date()));
    const [showEditMonthCalendar, setShowEditMonthCalendar] = useState(true);

    const [editCalendarMonth, setEditCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });

    const [appointmentEditError, setAppointmentEditError] = useState("");
    const [isSavingAppointment, setIsSavingAppointment] = useState(false);

    const [swapStep, setSwapStep] = useState<AdminSwapStep | null>(null);
    const [swapFirstClient, setSwapFirstClient] = useState<AdminClient | null>(null);
    const [swapSecondClient, setSwapSecondClient] = useState<AdminClient | null>(null);
    const [swapFirstAppointment, setSwapFirstAppointment] = useState<AdminAppointment | null>(null);
    const [swapSecondAppointment, setSwapSecondAppointment] = useState<AdminAppointment | null>(null);
    const [swapClientSearch, setSwapClientSearch] = useState("");
    const [swapError, setSwapError] = useState("");
    const [isSwapping, setIsSwapping] = useState(false);

    const [clearingCancelledAppointmentId, setClearingCancelledAppointmentId] =
        useState<string | null>(null);

    const [deletingConfirmedAppointmentId, setDeletingConfirmedAppointmentId] =
        useState<string | null>(null);

    const [appointmentToRestore, setAppointmentToRestore] =
        useState<AdminAppointment | null>(null);

    const [isRestoringAppointment, setIsRestoringAppointment] = useState(false);

    return {
        appointmentConfirmation, appointmentEditError, appointmentToRestore, clearingCancelledAppointmentId,
        deletingConfirmedAppointmentId, editAppointmentDate, editAppointmentEmail, editAppointmentMusicTaste,
        editAppointmentName, editAppointmentPhone, editAppointmentService, editAppointmentTime,
        editCalendarMonth, editWeekReferenceDate, expandedAppointmentCardId, isCancellingAdminAppointment,
        isRestoringAppointment, isSavingAppointment, isSwapping, pendingAppointmentNavigationId,
        selectedAdminAppointment, setAppointmentConfirmation, setAppointmentEditError, setAppointmentSearch,
        setAppointmentToRestore, setClearingCancelledAppointmentId, setDeletingConfirmedAppointmentId,
        setEditAppointmentDate, setEditAppointmentEmail, setEditAppointmentMusicTaste, setEditAppointmentName,
        setEditAppointmentPhone, setEditAppointmentService, setEditAppointmentTime, setEditCalendarMonth,
        setEditWeekReferenceDate, setExpandedAppointmentCardId, setIsCancellingAdminAppointment,
        setIsRestoringAppointment, setIsSavingAppointment, setIsSwapping, setPendingAppointmentNavigationId,
        setSelectedAdminAppointment, setShowEditDateTimePicker, setShowEditMonthCalendar, setSwapClientSearch,
        setSwapError, setSwapFirstAppointment, setSwapFirstClient, setSwapSecondAppointment,
        setSwapSecondClient, setSwapStep, setUpdatingPaymentAppointmentIds, showEditDateTimePicker,
        showEditMonthCalendar, swapClientSearch, swapError, swapFirstAppointment, swapFirstClient,
        swapSecondAppointment, swapSecondClient, swapStep, updatingPaymentAppointmentIds,
    };
}

export type AppointmentEditorState = ReturnType<typeof useAppointmentEditorState>;
