#!/usr/bin/env bash
set -euo pipefail
BASE=${1:-http://127.0.0.1:3000}
BASE=${BASE%/}
printf 'Health: '; curl -fsS "$BASE/api/health"; printf '\nVersão: '; VERSAO=$(curl -fsS "$BASE/api/versao"); printf '%s\n' "$VERSAO"; node -e 'const v=JSON.parse(process.argv[1]); if (!v.precificacao?.vigente || !(v.precificacao.vigente.valor>0)) process.exit(1)' "$VERSAO"
code=$(curl -sS -o /dev/null -w '%{http_code}' "$BASE/tecnica"); printf '/tecnica: %s\n' "$code"; [[ "$code" == 200 ]]
code=$(curl -sS -o /dev/null -w '%{http_code}' "$BASE/api/tecnica/precos"); printf '/api/tecnica/precos sem sessão: %s\n' "$code"; [[ "$code" == 401 ]]
if [[ "${2:-}" == '--suite' ]]; then node --experimental-strip-types scripts/testar-e7-e8.mjs "$BASE"; fi
