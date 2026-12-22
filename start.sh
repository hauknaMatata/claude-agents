#!/usr/bin/env bash
# Pyta o loginy i hasła, tworzy .env i uruchamia stronę.
set -euo pipefail
cd "$(dirname "$0")"
docker compose version >/dev/null 2>&1 || { echo "Nie widzę Dockera. Uruchom przez sudo i sprawdź, czy Apps w TrueNAS są włączone."; exit 1; }
R=$(awk '/MemAvailable/{print int($2/1048576)}' /proc/meminfo); [ "${R:-99}" -lt 5 ] && echo "Uwaga: wolne jest tylko ok. ${R} GB RAM. Agenci mogą działać wolno."
if [ ! -f .env ]; then
  ask() { # nazwa, pytanie, wzór, podpowiedź, ukryte
    local v
    while :; do
      if [ "$5" = 1 ]; then read -rsp "$2: " v; echo; else read -rp "$2: " v; fi
      [[ "$v" =~ $3 ]] && break; echo "  $4"
    done
    printf -v "$1" %s "$v"
  }
  L='^[A-Za-z0-9_-]{2,20}$'; H='^[A-Za-z0-9_-]{10,64}$'
  ask l1 "Login gracza 1" "$L" "2-20 znaków: litery bez polskich znaków, cyfry, _ i -" 0
  ask h1 "Hasło gracza 1 (nie widać, co piszesz)" "$H" "Min. 10 znaków: litery bez polskich znaków, cyfry, _ i -" 1
  while :; do ask l2 "Login gracza 2" "$L" "2-20 znaków: litery bez polskich znaków, cyfry, _ i -" 0; [ "$l1" != "$l2" ] && break; echo "  Loginy muszą być różne."; done
  ask h2 "Hasło gracza 2 (nie widać, co piszesz)" "$H" "Min. 10 znaków: litery bez polskich znaków, cyfry, _ i -" 1
  umask 077
  printf 'LOGIN_1=%s\nHASLO_1=%s\nLOGIN_2=%s\nHASLO_2=%s\nPORT_STRONY=8440\nLIMIT_DZIENNY=40\nLIMIT_MINUT=15\nMODEL_GEMINI=\n' "$l1" "$h1" "$l2" "$h2" > .env
  echo "Zapisano .env"
fi
# Uzupełnia to, czego brakuje, także po aktualizacji starszej wersji.
for n in 1 2 3 4 5 6; do
  grep -q "^TOKEN_AGENTA_$n=." .env || { sed -i "/^TOKEN_AGENTA_$n=/d" .env; echo "TOKEN_AGENTA_$n=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')" >> .env; }
done
val() { sed -n "s/^$1=//p" .env | tail -1; }
wybor() { # nazwa w .env, nazwa dla ludzi, argument
  local g
  if [ "$ARG" = "$3" ]; then g=t; elif [ -n "$(val "$1")" ]; then return; else read -rp "Włączyć też $2? (t/n): " g || g=n; fi
  sed -i "/^$1=/d" .env
  case "$g" in [tT]*) echo "$1=1" >> .env;; *) echo "$1=0" >> .env;; esac
}
ARG="${1:-}"
wybor GEMINI Gemini gemini
wybor CHATGPT ChatGPT chatgpt
sed -i '/^COMPOSE_PROFILES=/d' .env
P=; [ "$(val GEMINI)" = 1 ] && P=gemini
[ "$(val CHATGPT)" = 1 ] && P="${P:+$P,}chatgpt"
echo "COMPOSE_PROFILES=$P" >> .env
# Najwyżej połowa procesora na jednego agenta
grep -q '^CPU_AGENTA=' .env || echo "CPU_AGENTA=$(( $(nproc) > 3 ? $(nproc) / 2 : 1 ))" >> .env
mkdir -p kopie; [ "$(id -u)" = 0 ] && chown 1000:1000 kopie
echo "Buduję i uruchamiam. Pierwszy raz trwa kilka minut."
if ! docker compose up -d --build --remove-orphans; then
  echo; echo "Coś poszło nie tak. Raport do wklejenia: sudo bash sprawdz.sh > raport.txt"
  echo "Jeśli błąd dotyczy gemini albo chatgpt, wyłącz je w .env (GEMINI=0, CHATGPT=0) i uruchom start.sh jeszcze raz."; exit 1
fi
echo
echo "Gotowe. Strona: http://ADRES-SERWERA:$(sed -n 's/^PORT_STRONY=//p' .env)"
echo "Teraz zalogujcie agentów (krok 3 w INSTRUKCJA.md)."
