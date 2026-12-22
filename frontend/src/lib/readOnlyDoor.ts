// Porta de teste local (5173): mostra o site com os dados reais e recusa toda gravação.
// Só existe no servidor de desenvolvimento; o build de produção nunca a ativa.
const AUTH_POSTS = new Set(["/auth/v1/token"]);
const READ_RPCS = new Set([
    "is_admin",
    "admin_list_schedule_blocks",
    "admin_list_waitlist_requests",
    "get_admin_referrals",
    "list_admin_available_starts",
    "list_client_available_starts",
]);

export const READ_ONLY_DOOR_MESSAGE = "Porta de teste: somente consulta. Nada foi gravado.";

export function isReadOnlyDoorRequestAllowed(method: string, target: string) {
    const verb = method.toUpperCase();
    const url = new URL(target);
    const path = url.pathname;
    if (verb === "GET" || verb === "HEAD") return true;
    if (verb !== "POST") return false;
    if (AUTH_POSTS.has(path)) return true;
    // Sair só deste aparelho; nunca derrubar as sessões da Mirian em outros.
    if (path === "/auth/v1/logout") return url.searchParams.get("scope") === "local";
    if (path.startsWith("/rest/v1/rpc/")) return READ_RPCS.has(path.slice("/rest/v1/rpc/".length));
    // Gera link temporário para exibir foto; não altera arquivo.
    return path.startsWith("/storage/v1/object/sign/");
}

export const readOnlyDoorFetch: typeof fetch = (input, init) => {
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    const target = input instanceof Request ? input.url : String(input);
    if (isReadOnlyDoorRequestAllowed(method, target)) return fetch(input, init);
    console.warn("Porta de teste bloqueou uma gravação:", method, new URL(target).pathname);
    return Promise.resolve(new Response(JSON.stringify({message: READ_ONLY_DOOR_MESSAGE, code: "PORTA_LEITURA"}), {
        status: 403, headers: {"Content-Type": "application/json"},
    }));
};
