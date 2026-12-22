#!/usr/bin/env bash
# Sprawdza, czy wszystko działa. Niczego nie zmienia. Hasła, tokeny, klucze,
# linki i adresy IP są w raporcie ukryte, ale i tak przejrzyj go przed wklejeniem.
cd "$(dirname "$0")" || exit 1
ukryj() {
  local s=() k v
  if [ -r .env ]; then while IFS='=' read -r k v; do case "$k" in HASLO_*|TOKEN_*|LOGIN_*) [ -n "$v" ] && s+=(-e "s/$v/<$k>/g");; esac; done < .env; fi
  sed -E "${s[@]}" -e 's#https?://[^ "]+#<link>#g' -e 's/(sk-|AIza|ghp_|gho_|eyJ)[A-Za-z0-9._-]+/<klucz>/g' -e 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/<ip>/g'
}
{
  echo "== Wersja"; git rev-parse --short HEAD 2>/dev/null || echo "pobrane bez git"
  [ -r /etc/version ] && echo "TrueNAS $(cat /etc/version)"
  docker version --format 'Docker {{.Server.Version}}' 2>&1 | head -2; docker compose version --short 2>&1 | head -2
  echo "== Zasoby"; free -h | sed -n 2p; df -h . | tail -1; uname -m
  echo "== Ustawienia"
  if [ -f .env ]; then grep -E '^(GEMINI|CHATGPT|COMPOSE_PROFILES|PORT_STRONY|LIMIT_)' .env; else echo "Brak .env. Uruchom: sudo bash start.sh"; fi
  echo "== Kontenery"; docker compose ps -a --format '{{.Service}}: {{.Status}}' 2>&1
  P=$(sed -n 's/^PORT_STRONY=//p' .env 2>/dev/null)
  echo "== Strona"; curl -fsS -m 5 "http://127.0.0.1:${P:-8440}/zdrowie" 2>&1; echo
  echo "== Sprawdzanie kodu gry"; docker compose exec -T strona sh -c 'selene --version || echo "brak Selene"; rojo --version || echo "brak Rojo"' 2>/dev/null </dev/null
  echo "== Kopie"; ls -1t kopie 2>/dev/null | head -3
  echo "== Logowanie AI"
  for a in $(docker compose ps --services --status running 2>/dev/null | grep -v strona); do
    case "$a" in claude*) c='claude --version; claude auth status >/dev/null 2>&1';; gemini*) c='agy --version; [ -s ~/.klucz-gemini ] || agy login --status >/dev/null 2>&1';; *) c='codex --version; codex login status >/dev/null 2>&1';; esac
    echo "$a: $(docker compose exec -T "$a" sh -c "$c && echo zalogowany || echo NIEZALOGOWANY" 2>&1 </dev/null | tr '\n' ' ')"
  done
  echo "== Ostatnie logi"; docker compose logs --tail 25 --no-color 2>&1
} | ukryj
