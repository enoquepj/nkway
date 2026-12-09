export const LADO_MAX_FOTO = 512;
export const MAX_BASE64_FOTO = 176_000;

export function caminhoFotoProduto(id: string, versao: string) {
  return `/api/mobile/produtos/${encodeURIComponent(id)}/foto?v=${encodeURIComponent(versao)}`;
}