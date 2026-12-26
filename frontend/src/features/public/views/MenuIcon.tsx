const PATHS = {
    home: "M3 11l9-7 9 7M5 10v10h14V10",
    appointments: "M6 5h12a2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2zM4 10h16M9 3v4M15 3v4",
    profile: "M16 8a4 4 0 11-8 0 4 4 0 018 0zM4 20c1-4 4-6 8-6s7 2 8 6",
    waitlist: "M20 12a8 8 0 11-16 0 8 8 0 0116 0zM12 8v4l3 2",
    referral: "M12 20s-8-5-8-11a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z",
    bell: "M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4",
};

/** Ícone do menu de baixo da área da cliente. */
export function MenuIcon({name}: {name: keyof typeof PATHS}) {
    return (
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={PATHS[name]}/>
        </svg>
    );
}
