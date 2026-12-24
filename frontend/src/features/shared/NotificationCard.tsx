import {useState, type ReactNode} from "react";
import "./notificationsPage.css";

/** Card que começa fechado e abre ou fecha ao toque. */
export function NotificationCard({title, hasUnread = false, onOpen, children}: {title: string; hasUnread?: boolean; onOpen?: () => void; children: ReactNode}) {
    const [isOpen, setIsOpen] = useState(false);

    return (
        <section className="notification-card">
            <button type="button" className="notification-card__toggle" aria-expanded={isOpen} onClick={() => { if (!isOpen) onOpen?.(); setIsOpen(!isOpen); }}>
                <span>{title}{hasUnread && <i className="notification-card__dot" role="img" aria-label="Há aviso novo" />}</span>
                <span aria-hidden="true">{isOpen ? "▴" : "▾"}</span>
            </button>
            {isOpen && <div className="notification-card__body">{children}</div>}
        </section>
    );
}
