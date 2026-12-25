export type PublicClientProfile = {
    id: string;
    full_name: string;
    phone: string;
    email: string | null;
    phone_digits: string;
    user_id: string;
    profile_photo_path?: string | null;
};

export type PublicClientAppointment = {
    id: string;
    client_id: string | null;
    service_name: string;
    appointment_date: string;
    start_time: string;
    duration_minutes: number;
    price_cents: number | null;
    status: "pending" | "confirmed" | "completed" | "cancelled" | "no-show";
    created_at: string;
    confirmation_sent_at?: string | null;
    completion_recorded_without_time?: boolean;
};

export type ReferralSummary = {
    referral_code: string;
    pending_referrals: number;
    successful_referrals: number;
    reward_status: "none" | "available" | "reserved";
    discount_percent: number;
    discounted_appointment_id: string | null;
    original_price_cents: number | null;
    discounted_price_cents: number | null;
};

export type ActiveReferral = {
    referral_id: string;
    referred_name: string;
    referral_status: "CADASTRADA" | "AGENDADA" | "REALIZADA";
    reward_id: string | null;
    reward_status: "available" | "reserved" | null;
    discount_percent: number | null;
};

export type ClientNotification = {
    id: string;
    type: string;
    title: string;
    message: string;
    data: Record<string, unknown>;
    entity_type: string | null;
    entity_id: string | null;
    created_at: string;
    read_at: string | null;
};

export type SharedWaitlistRequest = {
    id: string;
    client_id: string;
    service_id: number;
    service_name_snapshot: string;
    selected_date: string;
    week_start: string;
    week_end: string;
    preferred_times?: string[] | null;
    source: "client" | "admin";
    status: "active" | "fulfilled" | "cancelled" | "expired";
    created_at: string;
};

export type ClientWaitlistOpportunity = {
    id: string;
    service_id?: number;
    service_name: string;
    appointment_date: string;
    start_time: string;
    duration_minutes: number;
    status?: string;
    expires_at?: string;
    available: boolean;
};
