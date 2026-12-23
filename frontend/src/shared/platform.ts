declare global {
    interface Navigator {
        standalone?: boolean;
    }
}

export const IS_PUBLIC_ROUTE =
    typeof window !== "undefined" &&
    !window.location.pathname.toLowerCase().startsWith("/admin");

export const IS_BROWSER_SHORTCUT_MODE =
    typeof window !== "undefined" &&
    (
        window.matchMedia?.("(display-mode: standalone)").matches === true ||
        window.matchMedia?.("(display-mode: fullscreen)").matches === true ||
        window.navigator.standalone === true
    );
