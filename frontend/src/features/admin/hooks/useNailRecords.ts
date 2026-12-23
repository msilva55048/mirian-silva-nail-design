import {useEffect, useMemo, useRef} from "react";
import {prepareNailPhoto} from "../nailPhotoFile";
import {supabase} from "../../../lib/supabase";
import {type AdminClientsState} from "../state/useAdminClientsState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AdminClient, type NailRecord, type NailRecordPhoto} from "../types";
import {type ClientLookup} from "./useClientLookup";

/** Registros do estado da unha. */
export function useNailRecords(admin: AdminSessionState & AdminClientsState & ClientLookup) {
    const {
        deletingNailRecordId, ensureClientProfile, findClientProfile, isAuthenticated, nailRecordFiles,
        nailRecordLoadVersionRef, nailRecordNotes, selectedClient, setDeletingNailRecordId,
        setIsLoadingNailRecords, setIsSavingNailRecord, setNailRecordError, setNailRecordFiles,
        setNailRecordNotes, setNailRecords, setNailRecordSuccess, setShowNailRecordForm,
    } = admin;

    const nailRecordFilePreviews = useMemo(
        () => nailRecordFiles.map((file) => ({
            file,
            url: URL.createObjectURL(file),
        })),
        [nailRecordFiles],
    );

    useEffect(() => {
        return () => {
            nailRecordFilePreviews.forEach((preview) => URL.revokeObjectURL(preview.url));
        };
    }, [nailRecordFilePreviews]);

    async function loadNailRecordsForClient(
        client: AdminClient,
        requestVersion = ++nailRecordLoadVersionRef.current,
    ) {
        const isCurrent = () => requestVersion === nailRecordLoadVersionRef.current;
        setIsLoadingNailRecords(true);
        setNailRecordError("");

        try {
            const profile = await findClientProfile(client);
            if (!isCurrent()) return;

            if (!profile) {
                setNailRecords([]);
                return;
            }

            const {data: recordData, error: recordError} = await supabase
                .from("nail_records")
                .select("id, client_id, notes, created_at")
                .eq("client_id", profile.id)
                .order("created_at", {ascending: false});
            if (!isCurrent()) return;

            if (recordError) {
                throw recordError;
            }

            const records = (recordData ?? []) as Omit<NailRecord, "photos">[];

            if (!records.length) {
                setNailRecords([]);
                return;
            }

            const recordIds = records.map((record) => record.id);

            const {data: photoData, error: photoError} = await supabase
                .from("nail_record_photos")
                .select("id, nail_record_id, photo_path, created_at")
                .in("nail_record_id", recordIds)
                .order("created_at", {ascending: true});
            if (!isCurrent()) return;

            if (photoError) {
                throw photoError;
            }

            const photosWithSignedUrls = await Promise.all(
                ((photoData ?? []) as NailRecordPhoto[]).map(async (photo) => {
                    const {data: signedData, error: signedError} = await supabase
                        .storage
                        .from("nail-records")
                        .createSignedUrl(photo.photo_path, 60 * 60);

                    if (signedError) {
                        console.error("Erro ao gerar URL temporária da foto:", signedError);
                        return photo;
                    }

                    return {
                        ...photo,
                        signedUrl: signedData.signedUrl,
                    };
                }),
            );
            if (!isCurrent()) return;

            setNailRecords(
                records.map((record) => ({
                    ...record,
                    photos: photosWithSignedUrls.filter(
                        (photo) => photo.nail_record_id === record.id,
                    ),
                })),
            );
        } catch (error) {
            if (!isCurrent()) return;
            console.error("Erro ao carregar registros das unhas:", error);
            setNailRecordError("Não foi possível carregar os registros das unhas.");
            setNailRecords([]);
        } finally {
            if (isCurrent()) setIsLoadingNailRecords(false);
        }
    }

    function handleNailCameraSelection(event: React.ChangeEvent<HTMLInputElement>) {
        const selectedFiles = Array.from(event.target.files ?? [])
            .filter((file) => file.type.startsWith("image/"));

        if (!selectedFiles.length) {
            event.currentTarget.value = "";
            return;
        }

        const oversizedFile = selectedFiles.find(
            (file) => file.size > 12 * 1024 * 1024,
        );

        if (oversizedFile) {
            setNailRecordError("Cada foto pode ter no máximo 12 MB.");
            event.currentTarget.value = "";
            return;
        }

        setNailRecordError("");
        setNailRecordSuccess("");
        setNailRecordFiles((current) => [...current, ...selectedFiles].slice(0, 6));
        event.currentTarget.value = "";
    }

    function removeNailRecordFile(index: number) {
        setNailRecordFiles((current) =>
            current.filter((_, currentIndex) => currentIndex !== index),
        );
    }

    async function saveNailRecord() {
        if (!selectedClient) {
            return;
        }

        setNailRecordError("");
        setNailRecordSuccess("");

        if (!nailRecordFiles.length) {
            setNailRecordError("Tire pelo menos uma foto da unha antes de salvar.");
            return;
        }

        setIsSavingNailRecord(true);

        let createdRecordId: string | null = null;
        const uploadedPaths: string[] = [];

        try {
            const profile = await ensureClientProfile(selectedClient);

            const {data: recordData, error: recordError} = await supabase
                .from("nail_records")
                .insert({
                    client_id: profile.id,
                    notes: nailRecordNotes.trim() || null,
                })
                .select("id, client_id, notes, created_at")
                .single();

            if (recordError || !recordData) {
                throw recordError ?? new Error("Não foi possível criar o registro.");
            }

            createdRecordId = recordData.id;

            const photoRows: Array<{
                nail_record_id: string;
                photo_path: string;
            }> = [];

            for (let index = 0; index < nailRecordFiles.length; index += 1) {
                const file = await prepareNailPhoto(nailRecordFiles[index]);
                const originalExtension = file.name.includes(".")
                    ? file.name.split(".").pop()?.toLowerCase()
                    : "";
                const safeExtension = originalExtension?.replace(/[^a-z0-9]/g, "") || "jpg";
                const uniqueId =
                    typeof crypto !== "undefined" && "randomUUID" in crypto
                        ? crypto.randomUUID()
                        : `${Date.now()}-${index}-${Math.random().toString(16).slice(2)}`;

                const photoPath =
                    `${profile.id}/${recordData.id}/${uniqueId}.${safeExtension}`;

                const {error: uploadError} = await supabase
                    .storage
                    .from("nail-records")
                    .upload(photoPath, file, {
                        cacheControl: "3600",
                        upsert: false,
                        contentType: file.type || "image/jpeg",
                    });

                if (uploadError) {
                    throw uploadError;
                }

                uploadedPaths.push(photoPath);
                photoRows.push({
                    nail_record_id: recordData.id,
                    photo_path: photoPath,
                });
            }

            const {error: photoInsertError} = await supabase
                .from("nail_record_photos")
                .insert(photoRows);

            if (photoInsertError) {
                throw photoInsertError;
            }

            setNailRecordNotes("");
            setNailRecordFiles([]);
            setShowNailRecordForm(false);
            setNailRecordSuccess("Registro da unha salvo com sucesso.");

            await loadNailRecordsForClient(selectedClient);
        } catch (error) {
            console.error("Erro ao salvar registro da unha:", error);

            if (uploadedPaths.length) {
                await supabase.storage.from("nail-records").remove(uploadedPaths);
            }

            if (createdRecordId) {
                await supabase
                    .from("nail_records")
                    .delete()
                    .eq("id", createdRecordId);
            }

            setNailRecordError(
                "Não foi possível salvar o registro. Confira a conexão e tente novamente.",
            );
        } finally {
            setIsSavingNailRecord(false);
        }
    }

    async function deleteNailRecord(record: NailRecord) {
        if (!selectedClient || deletingNailRecordId) {
            return;
        }

        const confirmed = window.confirm(
            "Deseja realmente excluir este registro da unha? As fotos e observações deste registro serão apagadas permanentemente.",
        );

        if (!confirmed) {
            return;
        }

        setDeletingNailRecordId(record.id);
        setNailRecordError("");
        setNailRecordSuccess("");

        try {
            const photoPaths = record.photos
                .map((photo) => photo.photo_path)
                .filter(Boolean);

            if (photoPaths.length) {
                const {error: storageError} = await supabase
                    .storage
                    .from("nail-records")
                    .remove(photoPaths);

                if (storageError) {
                    throw storageError;
                }
            }

            const {error: photoDeleteError} = await supabase
                .from("nail_record_photos")
                .delete()
                .eq("nail_record_id", record.id);

            if (photoDeleteError) {
                throw photoDeleteError;
            }

            const {error: recordDeleteError} = await supabase
                .from("nail_records")
                .delete()
                .eq("id", record.id);

            if (recordDeleteError) {
                throw recordDeleteError;
            }

            setNailRecords((current) =>
                current.filter((item) => item.id !== record.id),
            );
            setNailRecordSuccess("Registro da unha excluído com sucesso.");
        } catch (error) {
            console.error("Erro ao excluir registro da unha:", error);
            setNailRecordError(
                "Não foi possível excluir o registro da unha. Tente novamente.",
            );
        } finally {
            setDeletingNailRecordId(null);
        }
    }

    const loadNailRecordsForClientRef = useRef(loadNailRecordsForClient);

    useEffect(() => {
        loadNailRecordsForClientRef.current = loadNailRecordsForClient;
    });

    useEffect(() => {
        if (!isAuthenticated || !selectedClient) return;

        const requestVersion = ++nailRecordLoadVersionRef.current;
        void loadNailRecordsForClientRef.current(selectedClient, requestVersion);

        return () => {
            if (nailRecordLoadVersionRef.current === requestVersion) {
                nailRecordLoadVersionRef.current += 1;
            }
        };
    }, [isAuthenticated, selectedClient, nailRecordLoadVersionRef]);

    return {
        deleteNailRecord, handleNailCameraSelection, nailRecordFilePreviews, removeNailRecordFile,
        saveNailRecord,
    };
}

export type NailRecords = ReturnType<typeof useNailRecords>;
