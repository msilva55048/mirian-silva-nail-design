import { createPrivacyContext } from "../_shared/privacy.ts";

Deno.test("privacy masking preserves structured synthetic identifiers but still masks phone numbers", () => {
  const privacy = createPrivacyContext();
  const marker = "CLIENT-CORPUS-MARKER-20261211";
  const phone = "+55 (11) 95555-0198";
  const masked = privacy.maskText(`marcador ${marker}; telefone ${phone}`);
  if (!masked.includes(marker)) {
    throw new Error("A structured synthetic marker must remain searchable verbatim.");
  }
  if (masked.includes(phone) || !/\[DADO_PRIVADO_\d{4}\]/.test(masked)) {
    throw new Error("A real phone number must still be masked.");
  }
});
