import {type FormEvent} from "react";
import {supabase} from "../../../lib/supabase";
import {formatEstablishmentDate} from "../../../shared/calendar";
import {intervalsOverlap, minutesToTime} from "../../../shared/domain";
import {getAgendaDurationMinutes} from "../../../shared/dynamicSchedule";
import {type AdminScheduleState} from "../state/useAdminScheduleState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AdminScheduleBlock} from "../types";
import {getMinutesFromTime} from "../utils";

/** Bloqueios de horário. */
export function useScheduleBlocks(admin: AdminSessionState & AdminScheduleState) {
    const {
        adminBlocks, adminView, appointments, blockDate, editingPersonalBlockId, personalBlockEditorReturnView,
        personalBlockEnd, personalBlockReason, personalBlockStart, scheduleBlockPendingDelete, setAdminBlocks,
        setAdminView, setBlockCalendarMonth, setBlockDate, setBlockError, setEditingPersonalBlockId,
        setIsCreatingPersonalBlock, setIsDeletingScheduleBlock, setIsSavingPersonalBlock,
        setPersonalBlockEditorReturnView, setPersonalBlockEnd, setPersonalBlockReason, setPersonalBlockStart,
        setScheduleBlockPendingDelete,
    } = admin;

    function selectBlockDate(date: string) {
        const today = formatEstablishmentDate(new Date());
        if (date < today) return;
        const selected = new Date(date + "T12:00:00");
        setBlockDate(date);
        setBlockCalendarMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
        setBlockError("");
    }

    async function deleteScheduleBlock(blockId: string) {
        const block = adminBlocks.find((item) => item.id === blockId);
        const {error} = block?.is_personal_commitment
            ? await supabase.rpc("admin_delete_personal_schedule_block", {p_block_id: blockId})
            : await supabase.from("schedule_blocks").delete().eq("id", blockId);
        if (error) {
            setBlockError("Não foi possível remover o bloqueio.");
            return false;
        }
        setAdminBlocks((current) => current.filter((item) => item.id !== blockId));
        return true;
    }

    function openPersonalBlockEditor(block: AdminScheduleBlock) {
        setPersonalBlockEditorReturnView(adminView === "blocks" ? "blocks" : "agenda");
        setBlockDate(block.block_date);
        setBlockCalendarMonth(new Date(`${block.block_date}T12:00:00`));
        setEditingPersonalBlockId(block.id);
        setPersonalBlockStart(String(block.start_time).slice(0, 5));
        setPersonalBlockEnd(String(block.end_time).slice(0, 5));
        setPersonalBlockReason(block.reason ?? "");
        setIsCreatingPersonalBlock(true);
        setBlockError("");
        setAdminView("blocks");
        window.setTimeout(() => document.getElementById("admin-personal-block-form")?.scrollIntoView({behavior: "smooth", block: "center"}), 40);
    }

    function cancelPersonalBlockEdit() {
        setEditingPersonalBlockId(null);
        setPersonalBlockStart("");
        setPersonalBlockEnd("");
        setPersonalBlockReason("");
        setIsCreatingPersonalBlock(false);
        setBlockError("");
        setAdminView(personalBlockEditorReturnView);
    }

    async function savePersonalScheduleBlock(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const wasEditing = Boolean(editingPersonalBlockId);
        const reason = personalBlockReason.trim();
        if (!blockDate || !personalBlockStart || !personalBlockEnd || !reason) {
            setBlockError("Informe a data, os horários e a justificativa.");
            return;
        }
        const start = getMinutesFromTime(personalBlockStart);
        const end = getMinutesFromTime(personalBlockEnd);
        if (start >= end) {
            setBlockError("O horário final precisa ser posterior ao horário inicial no mesmo dia.");
            return;
        }

        const conflictingAppointment = appointments.find((appointment) => {
            if (appointment.appointment_date !== blockDate || ["cancelled", "no-show"].includes(appointment.status)) return false;
            const appointmentStart = getMinutesFromTime(appointment.start_time);
            const appointmentEnd = appointmentStart + getAgendaDurationMinutes(Math.max(1, Number(appointment.duration_minutes) || 1));
            return intervalsOverlap(start, end, appointmentStart, appointmentEnd);
        });
        if (conflictingAppointment) {
            const conflictStart = getMinutesFromTime(conflictingAppointment.start_time);
            const conflictEnd = conflictStart + getAgendaDurationMinutes(Math.max(1, Number(conflictingAppointment.duration_minutes) || 1));
            setBlockError(`O intervalo conflita com o atendimento de ${String(conflictingAppointment.client_name).trim()} (${minutesToTime(conflictStart)}–${minutesToTime(conflictEnd)}). Resolva o atendimento pelos controles administrativos; ele não foi alterado e o bloqueio não foi gravado.`);
            return;
        }

        setIsSavingPersonalBlock(true);
        setBlockError("");
        try {
            // Bloqueio comum é editado direto na tabela e continua comum; o pessoal passa pela função do banco.
            const isCommonBlock = adminBlocks.some((block) => block.id === editingPersonalBlockId && !block.is_personal_commitment);
            const {data, error} = isCommonBlock
                ? await supabase.from("schedule_blocks")
                    .update({block_date: blockDate, start_time: personalBlockStart, end_time: personalBlockEnd, reason})
                    .eq("id", editingPersonalBlockId!)
                    .select()
                : await supabase.rpc(
                    editingPersonalBlockId ? "admin_update_personal_schedule_block" : "admin_create_personal_schedule_block",
                    editingPersonalBlockId
                        ? {
                            p_block_id: editingPersonalBlockId,
                            p_block_date: blockDate,
                            p_start_time: personalBlockStart,
                            p_end_time: personalBlockEnd,
                            p_reason: reason,
                        }
                        : {
                            p_block_date: blockDate,
                            p_start_time: personalBlockStart,
                            p_end_time: personalBlockEnd,
                            p_reason: reason,
                        },
                );
            if (error) throw error;
            const savedRow = (Array.isArray(data) ? data[0] : data) as AdminScheduleBlock | null;
            if (!savedRow) throw new Error("O servidor não retornou o bloqueio salvo.");
            const savedBlock: AdminScheduleBlock = {
                ...savedRow,
                start_time: String(savedRow.start_time).slice(0, 5),
                end_time: String(savedRow.end_time).slice(0, 5),
                is_personal_commitment: !isCommonBlock,
            };
            setAdminBlocks((current) => editingPersonalBlockId
                ? current.map((block) => block.id === savedBlock.id ? savedBlock : block)
                : [...current, savedBlock],
            );
            if (wasEditing) {
                cancelPersonalBlockEdit();
            } else {
                setPersonalBlockStart("");
                setPersonalBlockEnd("");
                setPersonalBlockReason("");
                setIsCreatingPersonalBlock(false);
                setBlockError("");
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String((error as {message?: unknown})?.message ?? error);
            setBlockError(message.toLowerCase().includes("conflit") || message.toLowerCase().includes("agendamento")
                ? `${message} Nenhum atendimento foi alterado e o bloqueio não foi gravado.`
                : message);
        } finally {
            setIsSavingPersonalBlock(false);
        }
    }

    async function confirmAndDeleteScheduleBlock(block: AdminScheduleBlock) {
        setScheduleBlockPendingDelete(block);
    }

    async function removePendingScheduleBlock() {
        if (!scheduleBlockPendingDelete) return;
        setBlockError("");
        setIsDeletingScheduleBlock(true);
        try {
            if (await deleteScheduleBlock(scheduleBlockPendingDelete.id)) {
                setScheduleBlockPendingDelete(null);
            }
        } finally {
            setIsDeletingScheduleBlock(false);
        }
    }

    return {
        cancelPersonalBlockEdit, confirmAndDeleteScheduleBlock, openPersonalBlockEditor,
        removePendingScheduleBlock, savePersonalScheduleBlock, selectBlockDate,
    };
}

export type ScheduleBlocks = ReturnType<typeof useScheduleBlocks>;
