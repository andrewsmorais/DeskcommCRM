/**
 * O comando que liga o Hermes (assistente do dono) à porta só de leitura do
 * painel do dono, para colar na VPS. Mostrado em /admin/assistente.
 *
 * Por que um comando e não "abra o config.yaml e edite": no terminal do
 * navegador da hospedagem o Ctrl+W fecha a aba e colar traz lixo (`^[[200~`) —
 * medido com o dono em 15/12/2026. Aqui:
 *   · a chave é lida ESCONDIDA (`read -s`) e nunca aparece na tela nem no
 *     histórico do shell;
 *   · o lixo de colar é tirado antes, e a chave só é gravada se tiver o formato
 *     e o tamanho certos (`dskp_` + 43);
 *   · o bloco `chataionline` do `mcp_servers` é TROCADO, nunca duplicado —
 *     rodar duas vezes (ex.: chave nova) deixa um bloco só.
 */
export function comandoDoHermes(endereco: string): string {
  const url = endereco.replace(/["\\$`]/g, "");
  return [
    `read -rsp "Chave: " K; echo; K=$(printf %s "$K" | sed 's/\\x1b\\[20[01]~//g' | tr -cd 'A-Za-z0-9_-')`,
    `if [ "\${#K}" -eq 48 ] && [ "\${K#dskp_}" != "$K" ]; then python3 - "$K" <<'PY' && echo ligado; else echo "chave com formato errado (tamanho \${#K})"; fi; unset K`,
    `import sys, re, pathlib`,
    `p = pathlib.Path.home() / ".hermes" / "config.yaml"`,
    `s = p.read_text() if p.exists() else ""`,
    `bloco = ("  chataionline:\\n"`,
    `         "    url: \\"${url}\\"\\n"`,
    `         "    headers:\\n"`,
    `         "      Authorization: \\"Bearer " + sys.argv[1] + "\\"\\n")`,
    `s = re.sub(r"(?m)^  chataionline:\\n(?:    .*\\n?)*", "", s)`,
    `s = re.sub(r"(?m)^mcp_servers:[ \\t]*(\\{[ \\t]*\\})?[ \\t]*$", "mcp_servers:", s)`,
    `if re.search(r"(?m)^mcp_servers:$", s):`,
    `    s = re.sub(r"(?m)^mcp_servers:\\n?", "mcp_servers:\\n" + bloco, s, count=1)`,
    `else:`,
    `    s = s.rstrip("\\n") + ("\\n" if s.strip() else "") + "mcp_servers:\\n" + bloco`,
    `p.write_text(s)`,
    `PY`,
  ].join("\n");
}
