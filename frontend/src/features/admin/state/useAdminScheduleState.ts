import {useState} from "react";
import {formatEstablishmentDate, parseLocalDate} from "../../../shared/calendar";
import {formatDateForInput} from "../../../shared/domain";
import {type AdminBookingClient, type AdminScheduleBlock} from "../types";

/** Configuração de horários e bloqueios. */
export function useAdminScheduleState() {
    const [scheduleConfigDate, setScheduleConfigDate] = useState(formatDateForInput(new Date()));

    const [scheduleConfigCalendarMonth, setScheduleConfigCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });

    const [scheduleConfigError, setScheduleConfigError] = useState("");
    const [scheduleConfigSuccess, setScheduleConfigSuccess] = useState("");
    const [isSavingScheduleConfig, setIsSavingScheduleConfig] = useState(false);
    const [isCreatingScheduleEntry, setIsCreatingScheduleEntry] = useState(false);
    const [scheduleEntryTime, setScheduleEntryTime] = useState("");
    const [scheduleEntryClientSearch, setScheduleEntryClientSearch] = useState("");
    const [scheduleEntryClient, setScheduleEntryClient] = useState<AdminBookingClient | null>(null);
    const [scheduleEntryServiceId, setScheduleEntryServiceId] = useState("");
    const [blockDate, setBlockDate] = useState(() => formatEstablishmentDate(new Date()));

    const [blockCalendarMonth, setBlockCalendarMonth] = useState(() => {
        const selected = parseLocalDate(formatEstablishmentDate(new Date()));
        return new Date(selected.getFullYear(), selected.getMonth(), 1);
    });

    const [personalBlockStart, setPersonalBlockStart] = useState("");
    const [personalBlockEnd, setPersonalBlockEnd] = useState("");
    const [personalBlockReason, setPersonalBlockReason] = useState("");
    const [editingPersonalBlockId, setEditingPersonalBlockId] = useState<string | null>(null);
    const [isCreatingPersonalBlock, setIsCreatingPersonalBlock] = useState(false);
    const [personalBlockEditorReturnView, setPersonalBlockEditorReturnView] = useState<"agenda" | "blocks">("agenda");
    const [scheduleBlockPendingDelete, setScheduleBlockPendingDelete] = useState<AdminScheduleBlock | null>(null);
    const [isDeletingScheduleBlock, setIsDeletingScheduleBlock] = useState(false);
    const [isSavingPersonalBlock, setIsSavingPersonalBlock] = useState(false);
    const [blockError, setBlockError] = useState("");

    return {
        blockCalendarMonth, blockDate, blockError, editingPersonalBlockId, isCreatingPersonalBlock,
        isCreatingScheduleEntry, isDeletingScheduleBlock, isSavingPersonalBlock, isSavingScheduleConfig,
        personalBlockEditorReturnView, personalBlockEnd, personalBlockReason, personalBlockStart,
        scheduleBlockPendingDelete, scheduleConfigCalendarMonth, scheduleConfigDate, scheduleConfigError,
        scheduleConfigSuccess, scheduleEntryClient, scheduleEntryClientSearch, scheduleEntryServiceId,
        scheduleEntryTime, setBlockCalendarMonth, setBlockDate, setBlockError, setEditingPersonalBlockId,
        setIsCreatingPersonalBlock, setIsCreatingScheduleEntry, setIsDeletingScheduleBlock,
        setIsSavingPersonalBlock, setIsSavingScheduleConfig, setPersonalBlockEditorReturnView,
        setPersonalBlockEnd, setPersonalBlockReason, setPersonalBlockStart, setScheduleBlockPendingDelete,
        setScheduleConfigCalendarMonth, setScheduleConfigDate, setScheduleConfigError, setScheduleConfigSuccess,
        setScheduleEntryClient, setScheduleEntryClientSearch, setScheduleEntryServiceId, setScheduleEntryTime,
    };
}

export type AdminScheduleState = ReturnType<typeof useAdminScheduleState>;
