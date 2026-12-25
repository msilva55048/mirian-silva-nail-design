import {useEffect, useRef} from "react";

type HistoryWindow = Pick<Window, "addEventListener" | "removeEventListener" | "setTimeout" | "clearTimeout"> & {
    history: Pick<History, "state" | "pushState" | "go">;
};

const KEY = "mirianBackDepth";

/**
 * Um só controle para o gesto de voltar. A profundidade diz quantas telas existem acima do início:
 * 0 no início (voltar sai do site), 1 em outra tela, 2 com algo aberto por cima dela.
 */
export function createBackController(win: HistoryWindow) {
    let current = Number(win.history.state?.[KEY] ?? 0);
    let wanted = 0;
    let isMoving = false;
    let movingTimer = 0;
    let onBack: () => void = () => {};

    function move(steps: number) {
        isMoving = true;
        // Se o navegador não avisar que voltou, não deixa o controle travado.
        movingTimer = win.setTimeout(() => { isMoving = false; sync(); }, 600);
        win.history.go(steps);
    }

    function sync() {
        if (isMoving) return;
        while (current < wanted) {
            current += 1;
            win.history.pushState({...(win.history.state ?? {}), [KEY]: current}, "");
        }
        if (current > wanted) {
            const steps = wanted - current;
            current = wanted;
            move(steps);
        }
    }

    function handlePopState(event: PopStateEvent) {
        if (isMoving) {
            win.clearTimeout(movingTimer);
            isMoving = false;
            sync();
            return;
        }
        const arrived = Number(event.state?.[KEY] ?? 0);
        if (arrived > current) {
            // "Avançar" não reabre a tela que foi fechada.
            move(current - arrived);
        } else if (arrived < current) {
            current = arrived;
            onBack();
            // Quem não pôde fechar (está salvando) continua aberto e volta a ter a sua entrada.
            win.setTimeout(sync, 200);
        }
    }

    win.addEventListener("popstate", handlePopState as EventListener);
    return {
        setDepth(depth: number) { wanted = depth; sync(); },
        setOnBack(callback: () => void) { onBack = callback; },
        dispose() { win.removeEventListener("popstate", handlePopState as EventListener); win.clearTimeout(movingTimer); },
    };
}

export function useBackNavigation(depth: number, goBack: () => void) {
    const controllerRef = useRef<ReturnType<typeof createBackController> | null>(null);

    useEffect(() => {
        const controller = createBackController(window);
        controllerRef.current = controller;
        return () => { controller.dispose(); controllerRef.current = null; };
    }, []);

    useEffect(() => { controllerRef.current?.setOnBack(goBack); });
    useEffect(() => { controllerRef.current?.setDepth(depth); }, [depth]);
}
