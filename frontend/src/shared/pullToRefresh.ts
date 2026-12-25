/**
 * Puxar a tela para baixo recarrega o site.
 * As áreas com foto de fundo travam a página (overscroll-behavior: none) para a foto não se mexer,
 * e isso desliga o gesto do navegador. Onde a página não está travada, vale o gesto do próprio navegador.
 */
const TRIGGER = 80;
const LIMIT = 120;
const IGNORE = "input, textarea, select, [role='dialog'], .profile-photo__cropper, .mirian-ai-root, .mirian-ai-panel";

export function canStartPull(target: Element | null) {
    if (!target || target.closest(IGNORE)) return false;
    let isLocked = false;
    for (let element: Element | null = target; element; element = element.parentElement) {
        // Só do topo: qualquer lista rolada no caminho continua rolando normalmente.
        if (element.scrollTop > 0) return false;
        if (getComputedStyle(element).overscrollBehaviorY === "none") isLocked = true;
    }
    return isLocked;
}

export function installPullToRefresh(reload: () => void = () => window.location.reload()) {
    let startX = 0;
    let startY = 0;
    let distance = 0;
    let isPulling = false;
    let isReloading = false;
    let indicator: HTMLDivElement | null = null;

    function show(pull: number) {
        if (!indicator) {
            indicator = document.createElement("div");
            indicator.className = "pull-to-refresh";
            indicator.setAttribute("aria-hidden", "true");
            document.body.append(indicator);
        }
        indicator.style.transform = `translate(-50%, ${pull}px) rotate(${pull * 3}deg)`;
        indicator.classList.toggle("is-ready", pull >= TRIGGER);
    }

    function stop() {
        isPulling = false;
        distance = 0;
        indicator?.remove();
        indicator = null;
    }

    document.addEventListener("touchstart", (event) => {
        if (isReloading) return;
        stop();
        if (event.touches.length !== 1 || !canStartPull(event.target instanceof Element ? event.target : null)) return;
        startX = event.touches[0].clientX;
        startY = event.touches[0].clientY;
        isPulling = true;
    }, {passive: true});

    document.addEventListener("touchmove", (event) => {
        if (!isPulling || isReloading) return;
        const moveY = event.touches[0].clientY - startY;
        const moveX = Math.abs(event.touches[0].clientX - startX);
        // Dois dedos, gesto para cima ou para o lado: não é este gesto.
        if (event.touches.length !== 1 || moveY < -8 || (!distance && moveX > 12 && moveX > moveY)) { stop(); return; }
        if (moveY < 12) return;
        distance = Math.min(LIMIT, moveY * .6);
        show(distance);
    }, {passive: true});

    document.addEventListener("touchend", () => {
        if (!isPulling || isReloading) return;
        if (distance < TRIGGER) { stop(); return; }
        isReloading = true;
        isPulling = false;
        indicator?.classList.add("is-loading");
        reload();
    }, {passive: true});
    document.addEventListener("touchcancel", () => { if (!isReloading) stop(); }, {passive: true});
}
