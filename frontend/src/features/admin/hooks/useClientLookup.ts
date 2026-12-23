import {supabase} from "../../../lib/supabase";
import {normalizeBrazilianPhoneDigits} from "../../../shared/domain";
import {fetchAllRows} from "../../../shared/fetchAllRows";
import {type AdminClient, type ClientProfile} from "../types";

/** Localiza ou cria o cadastro de uma cliente. */
export function useClientLookup() {
    function normalizeClientPhone(value: string) {
        return normalizeBrazilianPhoneDigits(value);
    }

    async function findClientProfile(client: AdminClient): Promise<ClientProfile | null> {
        const {data, error} = await fetchAllRows((from, to) => supabase
            .from("client_profiles")
            .select("id, full_name, phone, email, musical_taste, created_at, updated_at").order("id").range(from, to));

        if (error) {
            throw error;
        }

        const clientPhoneDigits = normalizeClientPhone(client.phone);

        if (clientPhoneDigits) {
            const matchedByPhone =
                (data ?? []).find(
                    (profile) =>
                        normalizeClientPhone(profile.phone ?? "") === clientPhoneDigits,
                ) ?? null;

            if (matchedByPhone) {
                return matchedByPhone;
            }
        }

        return null;
    }

    async function ensureClientProfile(client: AdminClient): Promise<ClientProfile> {
        const existingProfile = await findClientProfile(client);

        if (existingProfile) {
            const updates = {
                full_name: client.name.trim(),
                phone: client.phone.trim(),
                email: client.email.trim() || null,
                musical_taste: client.musicalTaste.trim() || null,
                updated_at: new Date().toISOString(),
            };

            const {data: updatedProfile, error: updateError} = await supabase
                .from("client_profiles")
                .update(updates)
                .eq("id", existingProfile.id)
                .select("id, full_name, phone, email, musical_taste, created_at, updated_at")
                .single();

            if (updateError) {
                throw updateError;
            }

            return updatedProfile as ClientProfile;
        }

        const {data, error} = await supabase
            .from("client_profiles")
            .insert({
                full_name: client.name.trim(),
                phone: client.phone.trim(),
                email: client.email.trim() || null,
                musical_taste: client.musicalTaste.trim() || null,
            })
            .select("id, full_name, phone, email, musical_taste, created_at, updated_at")
            .single();

        if (error) {
            throw error;
        }

        return data as ClientProfile;
    }

    return {
        ensureClientProfile, findClientProfile, normalizeClientPhone,
    };
}

export type ClientLookup = ReturnType<typeof useClientLookup>;
