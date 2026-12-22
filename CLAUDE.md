# Zadanie: strona, na której nasze AI razem robią grę na Roblox

Zbuduj i uruchom na serwerze TrueNAS (Docker) stronę, na której dwie osoby
wspólnie robią grę na Roblox, a ich AI pracują jako jeden zespół.
Rozmawiaj z nami po polsku, prostym językiem.

## Strona (po polsku, ma działać też na telefonie)
- Logowanie: 2 konta, bez publicznej rejestracji.
- Wspólny czat: piszą ludzie, a agenci odpowiadają na żywo.
- Tablica zadań: do zrobienia / w trakcie / sprawdzanie / gotowe.
- Panel agentów: kto pracuje, nad czym, czy skończył mu się limit.
- Podgląd zmian w kodzie, przyciski Zatwierdź, Odrzuć i STOP.

## Agenci
- Cztery: Claude i Gemini gracza 1, Claude i Gemini gracza 2.
- Każdy właściciel ma osobny kontener i sam loguje się w nim na swoje
  konta. Strona nigdy nie widzi haseł ani tokenów.
- Uruchamiaj oficjalne, niezmienione programy: Claude Code (`claude -p`)
  i Antigravity CLI (`agy`). Tryb bez okna i warunki użycia sprawdź
  w aktualnej dokumentacji. Jeśli konto się do tego nie nadaje, użyj
  klucza API właściciela.

## Współpraca
1. Szef (wybierany na stronie) robi plan i dzieli go na zadania.
2. Po akceptacji planu agenci pracują równolegle, każdy na swojej gałęzi
   git i w osobnym folderze (git worktree).
3. Kod sprawdza agent innej firmy: Claude sprawdza Gemini i odwrotnie.
4. Maks. 3 rundy poprawek, potem pytanie do ludzi.
5. Do main trafia tylko to, co zatwierdzi człowiek.
6. Gdy komuś skończy się limit, zadanie przejmuje inny agent.

## Gra
- Projekt Rojo w osobnym, prywatnym repo (np. na Forgejo).
- Roblox Studio działa na komputerach graczy, nie na serwerze. Rojo
  przenosi do niego kod. Napisz do tego prostą instrukcję dla Windowsa.

## Bezpieczeństwo
- Dostęp tylko przez Tailscale, bez portów otwartych na routerze.
- Agenci widzą tylko folder gry. Bez dostępu do socketu Dockera, danych
  na NAS i kontenera drugiej osoby.
- Limit czasu i liczby uruchomień na zadanie, żeby agenci nie kręcili się
  w kółko i nie spalili limitów.
- To repo jest publiczne: nie commituj haseł, kluczy, tokenów, pliku
  `.env` ani adresów serwera.
- Nie ruszaj istniejących aplikacji ani danych na serwerze. Przed zmianą
  na serwerze pokaż komendę i czekaj na zgodę właściciela.

## Kolejność
- Etap 1: strona, czat i jeden Claude, który robi proste zadanie.
- Etap 2: Gemini i wzajemne sprawdzanie kodu.
- Etap 3: konta drugiego gracza, szef i praca równoległa.

Po każdym etapie uruchom, przetestuj i pokaż wynik, zanim pójdziesz dalej.

## Stan
Zrobione: etap 1 oraz z etapu 3 konto drugiego gracza i praca równoległa.
- `strona/server.js`: strona, stan w `/data/stan.json`, repo gry `/data/gra.git`
  przez HTTP, kolejka zleceń (`/agent/next`, `/agent/live`, `/agent/done`).
- `agent/agent.js`: uruchamia `claude -p` tylko z narzędziami do plików.
- `testy/test.js`: test całości na udawanym Claude. Uruchom po każdej zmianie.

Zasada: agenta uruchamia tylko właściciel konta. Nie zmieniaj tego.

Następne: Gemini przez `agy -p` (sprawdź `antigravity.google/docs/cli/headless`,
starsze wersje gubiły wynik bez terminala), potem wybór szefa i automatyczne
przejmowanie zadań po limicie.

Uruchamianie krok po kroku opisuje `INSTRUKCJA.md`.
