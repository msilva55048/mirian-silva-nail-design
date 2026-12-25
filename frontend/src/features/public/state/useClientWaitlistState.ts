import {useState} from "react";
import {type SharedWaitlistRequest} from "../types";

/** Lista de espera da cliente. */
export function useClientWaitlistState() {
    const [clientWaitlistRequests, setClientWaitlistRequests] = useState<SharedWaitlistRequest[]>([]);
    const [clientWaitlistServiceId, setClientWaitlistServiceId] = useState("");
    const [clientWaitlistDate, setClientWaitlistDate] = useState("");
    const [clientWaitlistTimes, setClientWaitlistTimes] = useState<string[]>([]);
    const [clientWaitlistMonth, setClientWaitlistMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    const [clientWaitlistLoading, setClientWaitlistLoading] = useState(false);
    const [clientWaitlistSaving, setClientWaitlistSaving] = useState(false);
    const [clientWaitlistMessage, setClientWaitlistMessage] = useState("");
    const [clientWaitlistError, setClientWaitlistError] = useState("");
    const [clientWaitlistServices, setClientWaitlistServices] = useState<{id: number; name: string}[]>([]);

    return {
        clientWaitlistDate, clientWaitlistError, clientWaitlistLoading, clientWaitlistMessage,
        clientWaitlistMonth, clientWaitlistRequests, clientWaitlistSaving, clientWaitlistServiceId,
        clientWaitlistServices, clientWaitlistTimes, setClientWaitlistDate, setClientWaitlistTimes, setClientWaitlistError, setClientWaitlistLoading,
        setClientWaitlistMessage, setClientWaitlistMonth, setClientWaitlistRequests, setClientWaitlistSaving,
        setClientWaitlistServiceId, setClientWaitlistServices,
    };
}

export type ClientWaitlistState = ReturnType<typeof useClientWaitlistState>;
