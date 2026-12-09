import { LADO_MAX_FOTO, MAX_BASE64_FOTO } from "@/lib/fotoProduto";

const SOF = new Set([0xc0, 0xc1, 0xc2]);

export function lerFotoProduto(v: unknown): Buffer | null {
  if (typeof v !== "string" || !v || v.length > MAX_BASE64_FOTO || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return null;
  const dados = Buffer.from(v, "base64");
  if (dados.toString("base64") !== v || dados.length < 12 || dados[0] !== 0xff || dados[1] !== 0xd8 || dados.readUInt16BE(dados.length - 2) !== 0xffd9) return null;
  for (let i = 2; i + 4 < dados.length;) {
    if (dados[i++] !== 0xff) return null;
    while (dados[i] === 0xff) i++;
    const marcador = dados[i++];
    if (i + 2 > dados.length || marcador === 0xda || marcador === 0xd9) return null;
    const tamanho = dados.readUInt16BE(i);
    if (tamanho < 2 || i + tamanho > dados.length) return null;
    if (SOF.has(marcador)) {
      if (tamanho < 8) return null;
      const h = dados.readUInt16BE(i + 3), w = dados.readUInt16BE(i + 5);
      return h > 0 && w > 0 && h <= LADO_MAX_FOTO && w <= LADO_MAX_FOTO ? dados : null;
    }
    i += tamanho;
  }
  return null;
}