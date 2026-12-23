// A API do Supabase devolve no máximo 1000 linhas por requisição, sem avisar que
// cortou. Listas que crescem sem parar precisam ser lidas em partes.
export const ROWS_PER_REQUEST = 500;

/**
 * Lê todas as linhas de uma consulta, página por página.
 * A consulta precisa ter uma ordenação que termine em coluna única (ex.: id),
 * senão linhas podem se repetir ou faltar entre uma página e outra.
 */
export async function fetchAllRows<Row extends {id: string | number}, Failure>(
    fetchPage: (from: number, to: number) => PromiseLike<{data: Row[] | null; error: Failure | null}>,
): Promise<{data: Row[] | null; error: Failure | null}> {
    // Por id: um registro criado durante a leitura pode empurrar outro para a página seguinte.
    const rows = new Map<string | number, Row>();

    for (let from = 0; ; from += ROWS_PER_REQUEST) {
        const {data, error} = await fetchPage(from, from + ROWS_PER_REQUEST - 1);
        if (error) return {data: null, error};
        for (const row of data ?? []) rows.set(row.id, row);
        if ((data?.length ?? 0) < ROWS_PER_REQUEST) return {data: [...rows.values()], error: null};
    }
}
