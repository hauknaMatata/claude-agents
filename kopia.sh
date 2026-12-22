#!/usr/bin/env bash
# Kopia gry, czatu i zadań:   sudo bash kopia.sh
# Przywrócenie:               sudo bash kopia.sh przywroc kopie/PLIK.tar.gz
# Logowań do AI nie ma w kopii.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p kopie; umask 077
zrob() {
  local f="kopie/$1-$(date +%F-%H%M%S).tar.gz"
  # chwilowy stop, żeby kopia była spójna
  docker compose stop strona >/dev/null 2>&1
  if docker compose run --rm -T --no-deps --entrypoint tar strona -C /data -cz . > "$f" 2>/dev/null && tar -tzf "$f" | grep -q 'gra.git/HEAD'; then echo "Zapisano $f"; else rm -f "$f"; docker compose start strona >/dev/null 2>&1; echo "Kopia się nie udała."; exit 1; fi
}
if [ "${1:-}" = przywroc ]; then
  f="${2:?Podaj plik, np. kopie/kopia-2026-12-22-200000.tar.gz}"
  tar -tzf "$f" | grep -q 'gra.git/HEAD' || { echo "To nie jest poprawna kopia."; exit 1; }
  read -rp "Obecna gra, czat i zadania zostaną zastąpione kopią. Wpisz TAK: " x; [ "$x" = TAK ] || { echo "Przerwane."; exit 1; }
  zrob przed-przywroceniem
  docker compose run --rm -T --no-deps --entrypoint sh strona -c 'find /data -mindepth 1 -delete && tar -C /data -xz' < "$f"
  docker compose start strona >/dev/null 2>&1; echo "Przywrócono."
else
  zrob kopia
  docker compose start strona >/dev/null 2>&1
  ls -1t kopie/kopia-*.tar.gz | tail -n +15 | xargs -r rm -f # zostaje 14 ostatnich
fi
