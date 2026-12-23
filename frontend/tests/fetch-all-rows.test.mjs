import test from "node:test";
import assert from "node:assert/strict";
import {fetchAllRows, ROWS_PER_REQUEST} from "../src/shared/fetchAllRows.ts";

const rows = (total) => Array.from({length: total}, (_, id) => ({id}));
const serve = (table) => async (from, to) => ({data: table.slice(from, to + 1), error: null});

test("lê além do limite de 1000 linhas da API", async () => {
    for (const total of [0, 1, ROWS_PER_REQUEST, 1000, 1001, 2345]) {
        const {data, error} = await fetchAllRows(serve(rows(total)));
        assert.equal(error, null);
        assert.deepEqual(data, rows(total));
    }
});

test("linha deslocada entre páginas não aparece duplicada", async () => {
    const table = rows(ROWS_PER_REQUEST + 10);
    const {data} = await fetchAllRows(async (from, to) => {
        const page = {data: table.slice(from, to + 1), error: null};
        if (from === 0) table.unshift({id: -1});
        return page;
    });
    assert.equal(new Set(data.map((row) => row.id)).size, data.length);
});

test("erro em qualquer página descarta o resultado parcial", async () => {
    const failure = {code: "57014"};
    const result = await fetchAllRows(async (from) => from === 0
        ? {data: rows(ROWS_PER_REQUEST), error: null}
        : {data: null, error: failure});
    assert.deepEqual(result, {data: null, error: failure});
});
