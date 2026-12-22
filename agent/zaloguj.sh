#!/bin/sh
# Logowanie właściciela wewnątrz jego kontenera. Uruchom: docker compose exec claude1 zaloguj
case "$RODZAJ" in
  gemini) ;;
  chatgpt)
    if [ "$1" = --klucz ]; then
      printf 'Wklej klucz API OpenAI (nie będzie go widać) i naciśnij Enter: '
      trap 'stty echo' EXIT INT TERM; stty -echo; read -r k; stty echo; echo
      printf %s "$k" | codex login --with-api-key; exit
    fi
    exec codex login --device-auth ;;
  *) exec claude auth login "$@" ;;
esac
if [ "$1" = --google ]; then
  rm -f "$HOME/.klucz-gemini"
  echo "Wybierz Google OAuth, otwórz link, wklej kod. Na końcu wpisz /exit."
  SSH_CONNECTION="${SSH_CONNECTION:-127.0.0.1 1 127.0.0.1 22}" exec agy
fi
echo "Klucz API Gemini utworzysz na https://aistudio.google.com/apikey"
printf 'Wklej klucz (nie będzie go widać) i naciśnij Enter: '
trap 'stty echo' EXIT INT TERM
stty -echo; read -r k; stty echo; echo
case "$k" in *[!A-Za-z0-9._-]*|'') echo "To nie wygląda na klucz."; exit 1;; esac
umask 077; printf %s "$k" > "$HOME/.klucz-gemini" || { echo "Nie udało się zapisać klucza."; exit 1; }
echo "Zapisane tylko w tym kontenerze. Za chwilę agent będzie gotowy."
