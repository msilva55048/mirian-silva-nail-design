import {clientProfileSearchFilter} from "../_shared/clientSearch.ts";

function assertEquals(actual: string, expected: string) {
  if (actual !== expected) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}.`);
}

Deno.test("name-only client search does not add an empty phone-digits wildcard", () => {
  assertEquals(clientProfileSearchFilter("Aurora"), "full_name.ilike.%Aurora%,phone.ilike.%Aurora%");
});

Deno.test("numeric client search adds a normalized phone-digits filter", () => {
  assertEquals(clientProfileSearchFilter("(11) 99876-5432"),
    "full_name.ilike.% 11  99876-5432%,phone.ilike.% 11  99876-5432%,phone_digits.ilike.%11998765432%");
});

Deno.test("one digit is not treated as a useful phone lookup", () => {
  assertEquals(clientProfileSearchFilter("7"), "full_name.ilike.%7%,phone.ilike.%7%");
});
