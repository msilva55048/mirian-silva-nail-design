/** Mesmo nome com grafia diferente: Miriam/Mirian, Luiz/Luis, Thais/Tais, Kelly/Kely. */
export const soundKey = (word: string) =>
  word.replace(/ph/g, "f").replace(/(?<![cln])h/g, "").replace(/y/g, "i").replace(/w/g, "v").replace(/z/g, "s")
    .replace(/(.)\1+/g, "$1").replace(/n$/, "m");
