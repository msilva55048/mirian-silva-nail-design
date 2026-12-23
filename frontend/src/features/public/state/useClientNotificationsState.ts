import {useState} from "react";
import {type ClientPushState} from "../../../lib/clientPush";
import {type ClientNotification, type ClientWaitlistOpportunity} from "../types";

/** Notificações, push e oportunidade da lista de espera. */
export function useClientNotificationsState() {
    const [clientPushState, setClientPushState] = useState<ClientPushState>("loading");
    const [clientPushError, setClientPushError] = useState("");
    const [showIosPushGuide, setShowIosPushGuide] = useState(false);
    const [showClientNotifications, setShowClientNotifications] = useState(false);
    const [clientNotifications, setClientNotifications] = useState<ClientNotification[]>([]);

    const [clientOpportunity, setClientOpportunity] = useState<ClientWaitlistOpportunity | null>(null);
    const [clientOpportunityLoading, setClientOpportunityLoading] = useState(false);
    const [clientOpportunityClaiming, setClientOpportunityClaiming] = useState(false);
    const [clientOpportunityError, setClientOpportunityError] = useState("");

    return {
        clientNotifications, clientOpportunity, clientOpportunityClaiming, clientOpportunityError,
        clientOpportunityLoading, clientPushError, clientPushState, setClientNotifications,
        setClientOpportunity, setClientOpportunityClaiming, setClientOpportunityError,
        setClientOpportunityLoading, setClientPushError, setClientPushState, setShowClientNotifications,
        setShowIosPushGuide, showClientNotifications, showIosPushGuide,
    };
}

export type ClientNotificationsState = ReturnType<typeof useClientNotificationsState>;
