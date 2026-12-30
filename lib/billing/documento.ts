/**
 * CPF ou CNPJ com os dígitos verificadores certos (só dígitos). Conferido antes de
 * criar a conta do cliente: um dígito trocado só seria descoberto no Asaas, com a
 * empresa já criada pela metade. Mesma conta da página de vendas.
 */
export function documentoValido(digitos: string): boolean {
  if (/^(\d)\1+$/.test(digitos)) return false;
  const digito = (base: string, pesos: number[]) => {
    const resto = pesos.reduce((soma, p, i) => soma + p * Number(base[i]), 0) % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  if (/^\d{11}$/.test(digitos)) {
    const p = [10, 9, 8, 7, 6, 5, 4, 3, 2];
    return digitos.endsWith(`${digito(digitos, p)}${digito(digitos, [11, ...p])}`);
  }
  if (/^\d{14}$/.test(digitos)) {
    const p = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    return digitos.endsWith(`${digito(digitos, p)}${digito(digitos, [6, ...p])}`);
  }
  return false;
}
