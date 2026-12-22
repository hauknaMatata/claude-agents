#!/bin/sh
# Pobiera oficjalne wydania Selene i Rojo z GitHuba.
S=0.33.0; R=7.8.1; cd /tmp || exit 0
pobierz() { # nazwa, adresy...
  n=$1; shift
  for u in "$@"; do
    if curl -fsSL --retry 3 "$u" -o "$n.zip" && unzip -qo "$n.zip" "$n" -d /usr/local/bin && chmod 755 "/usr/local/bin/$n" && "$n" --version; then return; fi
  done
  rm -f "/usr/local/bin/$n"; echo "UWAGA: nie pobrano $n, kod nie będzie nim sprawdzany"
}
a=$(uname -m)
[ "$a" = x86_64 ] && pobierz selene "https://github.com/Kampfkarren/selene/releases/download/$S/selene-$S-linux.zip"
[ "$a" = aarch64 ] && pobierz selene "https://github.com/Kampfkarren/selene/releases/download/$S/selene-$S-linux-aarch64.zip"
pobierz rojo "https://github.com/rojo-rbx/rojo/releases/download/v$R/rojo-$R-linux-$a.zip"
rm -f /tmp/*.zip; exit 0
