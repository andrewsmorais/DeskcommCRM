#!/usr/bin/env bash
# Uma atualização por vez — inclusive a de quem digita no terminal.
#
#   bash tests/shell/uma-atualizacao-por-vez.test.sh
#
# ## O defeito, medido numa VPS real (09/12/2026)
#
# O dono rodou `update.sh` à mão. Enquanto o banco era aplicado, o app ficou
# parado de propósito; o `agent.sh` do cron achou a trava `.update.lock` LIVRE
# (o update manual não a pegava), viu a vigília armada e o app sem responder
# em dois ciclos e disparou `update.sh --to <anterior> --force`. As duas
# aplicaram o baseline juntas e a conferência das regras de isolamento acusou
# uma regra "ausente" que a outra corrida tinha acabado de apagar e recriar.
#
# ## O que este arquivo guarda
#
#   1. com a trava presa por OUTRO processo, `segurar_trava_da_atualizacao`
#      desiste no prazo (não espera para sempre);
#   2. com a trava livre, ela pega;
#   3. chamada pelo agente — que já segura o descritor 9 e exporta
#      DESKCOMM_TRAVA_HERDADA=1 —, ela passa NA HORA, sem esperar pelo pai;
#   4. o `update.sh` com a trava presa por outro sai com a mensagem em
#      português ANTES de qualquer efeito: sem backup, sem vigília, sem docker
#      compose, sem trocar de versão no git;
#   5. o `agent.sh` exporta a marca logo depois de pegar a trava.
#
# ## Sabotagem
#
#   * tirar a chamada `segurar_trava_da_atualizacao` do update.sh → o caso 4
#     acusa a atualização seguindo com a trava presa;
#   * tirar o ramo DESKCOMM_TRAVA_HERDADA da função → o caso 3 acusa a espera
#     (o filho esperando pelo próprio pai até o prazo).
#
# Usa o `flock` DE VERDADE (util-linux). Nada toca a máquina: docker e crontab
# são dublês, e o projeto é descartável.
set -uo pipefail
unset $(git rev-parse --local-env-vars)
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t.t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t.t
unset DESKCOMM_TRAVA_HERDADA

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
command -v flock >/dev/null 2>&1 || { echo "flock ausente nesta máquina — este teste precisa do util-linux"; exit 1; }

falhas=0
ok()  { printf '  ✓ %s\n' "$1"; }
nao() { printf '  ✗ %s\n     esperava: %s\n     veio:     %s\n' "$1" "$2" "$3"; falhas=$((falhas + 1)); }

WORK="$(mktemp -d)"
if [ -z "$WORK" ] || [ ! -d "$WORK" ] || [ "$WORK" = / ]; then
  echo "abortado: mktemp -d não devolveu um sandbox (WORK='$WORK')" >&2
  exit 1
fi
SEGURADOR=""
trap '[ -n "$SEGURADOR" ] && kill "$SEGURADOR" 2>/dev/null; rm -rf "$WORK"' EXIT

mkdir -p "$WORK/bin" "$WORK/proj"
export DOCKER_LOG="$WORK/docker.log"
: > "$DOCKER_LOG"
cat > "$WORK/bin/docker" <<'DUBLE'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$DOCKER_LOG"
exit 0
DUBLE
cat > "$WORK/bin/crontab" <<'DUBLE'
#!/usr/bin/env bash
exit 0
DUBLE
chmod +x "$WORK/bin/docker" "$WORK/bin/crontab"
export PATH="$WORK/bin:$PATH"

PROJ="$WORK/proj"
TRAVA="$PROJ/.update.lock"

# Segura a trava num processo à parte, como um agente no meio de uma volta.
prender_trava() {
  # `exec sleep` faz o PID guardado ser o próprio dono da trava: matar um
  # `flock arquivo sleep` deixaria o sleep vivo, segurando a trava.
  ( exec 9>"$TRAVA"; flock 9; exec sleep 60 ) &
  SEGURADOR=$!
  # espera o segurador de fato pegar a trava
  for _ in $(seq 1 50); do
    flock -n "$TRAVA" true 2>/dev/null || return 0
    sleep 0.1
  done
  echo "não consegui prender a trava para o teste"; exit 1
}
soltar_trava() { [ -n "$SEGURADOR" ] && kill "$SEGURADOR" 2>/dev/null; wait "$SEGURADOR" 2>/dev/null; SEGURADOR=""; }

# Roda a função isolada, num bash novo, e devolve o código de saída.
pegar() {  # pegar <segundos de espera>
  PROJECT_DIR="$PROJ" bash -c '
    source "$1/hostgator-setup-kit/_common.sh" >/dev/null 2>&1
    set +e
    segurar_trava_da_atualizacao "$2" >/dev/null 2>&1
    echo $?
  ' _ "$RAIZ" "$1"
}

# ════════════════════════════════════════════════════════════════════════════
echo "── 1. trava presa por OUTRO processo: desiste no prazo"
prender_trava
T0=$(date +%s)
RC="$(pegar 1)"
T1=$(date +%s)
if [ "$RC" != "0" ]; then ok "não pegou a trava presa (código $RC)"
else nao "recusa com a trava presa" "código ≠ 0" "código 0 — pegou uma trava que outro segura"; fi
if [ $((T1 - T0)) -le 5 ]; then ok "desistiu dentro do prazo ($((T1 - T0))s)"
else nao "prazo respeitado" "≤ 5s" "$((T1 - T0))s"; fi
soltar_trava

# ════════════════════════════════════════════════════════════════════════════
echo "── 2. trava livre: pega"
RC="$(pegar 1)"
if [ "$RC" = "0" ]; then ok "pegou a trava livre"
else nao "pega a trava livre" "código 0" "código $RC"; fi

# ════════════════════════════════════════════════════════════════════════════
echo "── 3. chamada pelo agente (descritor 9 herdado): passa na hora"
T0=$(date +%s)
RC="$(
  exec 9>"$TRAVA"
  flock -n 9 || { echo "pai-sem-trava"; exit 0; }
  export DESKCOMM_TRAVA_HERDADA=1
  # O agente segue vivo depois de chamar o update.sh, segurando o descritor.
  # Sem um comando depois, o bash troca a si mesmo pelo filho (exec) e a trava
  # do "pai" some junto — o caso passaria sem medir nada.
  filho="$(pegar 5)"
  printf '%s\n' "$filho"
)"
T1=$(date +%s)
if [ "$RC" = "0" ]; then ok "o filho do agente segue com a trava herdada"
else nao "trava herdada" "código 0" "'$RC'"; fi
if [ $((T1 - T0)) -le 2 ]; then ok "sem esperar pelo próprio pai ($((T1 - T0))s)"
else nao "sem espera" "≤ 2s" "$((T1 - T0))s — o filho esperou o pai até o prazo"; fi

# ════════════════════════════════════════════════════════════════════════════
echo "── 4. update.sh com a trava presa: para ANTES de qualquer efeito"
mkdir -p "$PROJ/supabase"
cp -RL "$RAIZ/hostgator-setup-kit" "$PROJ/"
printf 'select 1;\n' > "$PROJ/supabase/baseline.sql"
printf 'services:\n  app:\n    image: x\n' > "$PROJ/docker-compose.prod.yml"
cat > "$PROJ/.env" <<'ENV'
SUPABASE_DB_URL=postgresql://x/y
NEXT_PUBLIC_APP_URL=https://crm.exemplo.com.br
INTERNAL_SECRET=segredo
ENV
chmod 600 "$PROJ/.env"
(
  cd "$PROJ" || exit 1
  git init --quiet
  printf '.update.lock\n' > .gitignore
  printf 'a\n' > versao.txt; git add -A; git commit --quiet -m v0.8.0; git tag v0.8.0
  printf 'b\n' > versao.txt; git add -A; git commit --quiet -m v0.9.0; git tag v0.9.0
  git checkout --quiet v0.8.0
) >/dev/null 2>&1

prender_trava
: > "$DOCKER_LOG"
OUT="$WORK/saida-update.txt"
RC=0
# O prazo de 60s do update.sh é longo para um teste: o dublê de `flock` abaixo
# troca só o `-w 60` por `-w 1`, e o resto segue para o flock de verdade.
REAL_FLOCK="$(command -v flock)"
cat > "$WORK/bin/flock" <<DUBLE
#!/usr/bin/env bash
args=()
while [ \$# -gt 0 ]; do
  if [ "\$1" = "-w" ]; then args+=("-w" "1"); shift 2; continue; fi
  args+=("\$1"); shift
done
exec "$REAL_FLOCK" "\${args[@]}"
DUBLE
chmod +x "$WORK/bin/flock"
( cd "$PROJ" && bash hostgator-setup-kit/update.sh --to v0.9.0 --force ) > "$OUT" 2>&1 < /dev/null || RC=$?
rm -f "$WORK/bin/flock"
soltar_trava

if [ "$RC" -ne 0 ]; then ok "o update.sh saiu com erro (código $RC)"
else nao "update.sh recusa" "código ≠ 0" "código 0 — seguiu com a trava presa"; fi
if grep -q "Já tem outra atualização rodando" "$OUT"; then ok "e disse o porquê, em português"
else nao "mensagem da recusa" "'Já tem outra atualização rodando'" "$(tail -3 "$OUT" | tr '\n' ' ')"; fi
if [ ! -e "$PROJ/.update-vigia" ]; then ok "não armou a vigília"
else nao "vigília intacta" "sem .update-vigia" ".update-vigia criado"; fi
# `docker ps` (só leitura) vem de `recusar_projeto_de_outra_arvore`, que roda
# antes da trava; efeito é `docker compose ...` (subir, parar, puxar).
if ! grep -q "^compose " "$DOCKER_LOG"; then ok "não chamou docker compose"
else nao "sem docker compose" "nenhuma chamada" "$(grep '^compose ' "$DOCKER_LOG" | head -2 | tr '\n' ' ')"; fi
VERSAO="$(cd "$PROJ" && git describe --tags --exact-match HEAD 2>/dev/null)"
if [ "$VERSAO" = "v0.8.0" ]; then ok "o código continua na versão de antes ($VERSAO)"
else nao "git intacto" "v0.8.0" "'$VERSAO'"; fi

# ════════════════════════════════════════════════════════════════════════════
echo "── 5. o agent.sh exporta a marca logo depois de pegar a trava"
if awk '/^flock -n 9 \|\| exit 0$/ { achou = NR } achou && NR > achou && NR <= achou + 5 && /^export DESKCOMM_TRAVA_HERDADA=1$/ { ok = 1 } END { exit !ok }' "$RAIZ/hostgator-setup-kit/agent.sh"; then
  ok "agent.sh: flock -n 9 seguido de export DESKCOMM_TRAVA_HERDADA=1"
else
  nao "marca no agente" "export DESKCOMM_TRAVA_HERDADA=1 logo após flock -n 9" "ausente"
fi

echo
if [ "$falhas" -eq 0 ]; then echo "OK — uma atualização por vez"; exit 0; fi
echo "FALHOU — $falhas verificação(ões)"; exit 1
