import {useEffect, useRef} from "react";

export function useCloseOverlayOnBrowserBack(overlayKey: string | null, closeOverlay: () => void) {
    const closeOverlayRef = useRef(closeOverlay);
    const historyEntryIsActiveRef = useRef(false);
    const closedByBrowserBackRef = useRef(false);

    useEffect(() => {
        closeOverlayRef.current = closeOverlay;
    });

    useEffect(() => {
        if (!overlayKey || typeof window === "undefined") return;

        const modalHistoryId = `mirian-modal-${Date.now()}-${Math.random()}`;

        window.history.pushState(
            {
                ...(window.history.state ?? {}),
                mirianModalHistoryId: modalHistoryId,
            },
            document.title,
            window.location.href,
        );

        historyEntryIsActiveRef.current = true;
        closedByBrowserBackRef.current = false;

        const handleBrowserBack = () => {
            if (!historyEntryIsActiveRef.current) return;

            historyEntryIsActiveRef.current = false;
            closedByBrowserBackRef.current = true;
            closeOverlayRef.current();
        };

        window.addEventListener("popstate", handleBrowserBack);

        return () => {
            window.removeEventListener("popstate", handleBrowserBack);

            if (
                historyEntryIsActiveRef.current &&
                !closedByBrowserBackRef.current
            ) {
                historyEntryIsActiveRef.current = false;
                window.history.back();
            }

            closedByBrowserBackRef.current = false;
        };
    }, [overlayKey]);
}
