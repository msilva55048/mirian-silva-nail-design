export const publicMobileStyles = `
                @media (max-width: 700px) {
                    .home {
                        min-height: 100%;
                        width: 100%;
                        max-width: 100%;
                        overflow-x: hidden;
                    }

                    @supports (height: 100svh) {
                        .home {
                            min-height: 100svh;
                        }
                    }

                    @media (display-mode: standalone), (display-mode: fullscreen) {
                        .home {
                            min-height: 100%;
                        }
                    }

                    html,
                    body,
                    #root {
                        width: 100%;
                        max-width: 100%;
                        overflow-x: hidden;
                    }

                    .home,
                    .home > * {
                        max-width: 100%;
                        box-sizing: border-box;
                    }

                    .home > .hero,
                    .home > .hero *,
                    .home > .hero *::before,
                    .home > .hero *::after {
                        animation: none !important;
                        animation-delay: 0s !important;
                    }

                    .home > .hero {
                        min-height: 100vh !important;
                        min-height: 100svh !important;
                        height: 100vh !important;
                        height: 100svh !important;
                        padding-bottom: 0 !important;
                        margin-bottom: 0 !important;
                        box-sizing: border-box;
                    }

                    .home > .hero .hero__content {
                        padding-bottom: 0 !important;
                        margin-bottom: 0 !important;
                    }

                    .home > .hero .hero__content > div:last-of-type {
                        margin-bottom: 0 !important;
                    }
                }
            `;
