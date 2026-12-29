import {usePublicSite} from "./hooks/usePublicSite";
import {clientAccountStyles} from "./styles/clientAccountStyles";
import {clientCalendarStyles} from "./styles/clientCalendarStyles";
import {clientPanelStyles} from "./styles/clientPanelStyles";
import {clientReminderStyles} from "./styles/clientReminderStyles";
import {publicMobileStyles} from "./styles/publicMobileStyles";
import {AdminLoginModal} from "./views/AdminLoginModal";
import {BookingModal} from "./views/BookingModal";
import {ClientAccountPage} from "./views/ClientAccountPage";
import {ClientAuthModal} from "./views/ClientAuthModal";
import {ClientHeader} from "./views/ClientHeader";
import {ClientHome} from "./views/ClientHome";
import {ClientNotificationsPage} from "./views/ClientNotificationsPage";
import {ClientProfileEditorModal} from "./views/ClientProfileEditorModal";
import {LandingHero} from "./views/LandingHero";
import {OpportunityModal} from "./views/OpportunityModal";
import {PasswordRecoveryRequestModal} from "./views/PasswordRecoveryRequestModal";
import {PasswordRecoveryResetModal} from "./views/PasswordRecoveryResetModal";
import {ReminderModal} from "./views/ReminderModal";
import {ClientPushGate} from "./views/ClientPushGate";
import {WhatsAppConsentModal} from "./views/WhatsAppConsentModal";

export function PublicSite() {
    const site = usePublicSite();
    const {
        clientAccountSection, clientOpportunityError, clientOpportunityLoading, clientProfile, clientUserId,
        isClientHomeVisible, opportunityDeepLinkId,
    } = site;

    return (
        <main className={`home${clientUserId && clientProfile ? " home--client-panel" : ""}`}>
            <OpportunityModal site={site}/>
            <ReminderModal site={site}/>
            <style>{clientReminderStyles}</style>
            <style>{clientAccountStyles}</style>
            <style>{clientCalendarStyles}</style>
            <style>{publicMobileStyles}</style>

            {clientUserId && clientProfile ? (
                <div className={`client-logged-page${!isClientHomeVisible && clientAccountSection !== "profile" ? " client-logged-page--account-section" : ""}`}>

                    <style>{clientPanelStyles}</style>

                    <ClientHeader site={site}/>

                    {clientOpportunityError && !clientOpportunityLoading && opportunityDeepLinkId && (
                        <p className="client-auth-message is-error">{clientOpportunityError}</p>
                    )}

                    <ClientHome site={site}/>

                    <BookingModal site={site}/>

                    {/* Obrigatório: cobre qualquer tela da cliente até ela preencher a data e aceitar. */}
                    <WhatsAppConsentModal userId={clientUserId}/>

                    {/* Obrigatório: sem o sino ativo neste aparelho, a cliente não passa. */}
                    <ClientPushGate userId={clientUserId} onActivated={() => site.setClientPushState("active")}/>

                </div>

            ) : (
                <>
                    <LandingHero site={site}/>
                </>
            )}

            <ClientAuthModal site={site}/>

            <AdminLoginModal site={site}/>

            <PasswordRecoveryRequestModal site={site}/>

            <PasswordRecoveryResetModal site={site}/>

            <ClientAccountPage site={site}/>

            <ClientNotificationsPage site={site}/>

            <ClientProfileEditorModal site={site}/>
        </main>
    );
}
