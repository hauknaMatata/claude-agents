# Instrukcja: od zera do działającej strony

Strona ma wspólny czat i tablicę zadań. Claude, Gemini i ChatGPT każdego z was
piszą kod gry i sprawdzają się nawzajem, a wy zatwierdzacie.

**Potrzebne:** serwer z Dockerem (TrueNAS 24.10 lub nowszy), ok. 8 GB wolnego
RAM-u na dwóch agentów Claude (z Gemini lepiej 12 GB), dla każdego płatny plan
Claude (np. Pro lub Max) albo konto API. Gemini
i ChatGPT to dodatki, można bez nich.

Kroki 1-4 robi raz właściciel serwera. Kroki 5 i 6 robi każdy u siebie.

---

## 1. Pobierz pliki na serwer

Wejdź na serwer przez SSH (albo TrueNAS: **System > Shell**). Zamień
`/mnt/PULA/apps` na swój folder:

```bash
cd /mnt/PULA/apps
git clone https://github.com/hauknaMatata/claude-agents
cd claude-agents
```

Nie ma polecenia `git`? Zamiast `git clone` wpisz:

```bash
curl -L https://github.com/hauknaMatata/claude-agents/archive/refs/heads/main.tar.gz | tar xz
mv claude-agents-main claude-agents
```

## 2. Uruchom

```bash
sudo bash start.sh
```

Skrypt zapyta o loginy i hasła do strony dla was obu oraz czy włączyć Gemini
i ChatGPT, a potem zbuduje i uruchomi kontenery. Pierwszy raz trwa to kilka minut. Hasła wymyślcie nowe,
nie te z Claude, Google ani Robloxa. Zapisują się w pliku `.env`, tylko na serwerze.

Później włączysz je tak: `sudo bash start.sh gemini`, `sudo bash start.sh chatgpt`.

Sprawdź, czy wszystko działa:

```bash
sudo docker compose ps
```

Strona jest pod adresem `http://IP-SERWERA:8440`.

## 3. Zalogujcie agentów

**Claude.** Gracz 1 loguje się w `claude1`, gracz 2 w `claude2`:

```bash
sudo docker compose exec claude1 zaloguj
sudo docker compose exec claude2 zaloguj
```

Polecenie pokaże link. Otwórz go w przeglądarce, zaloguj się i wklej kod
z powrotem do terminala. Po chwili na stronie przy agencie będzie „Wolny”.

**Gemini** (jeśli włączone). Każdy tworzy własny klucz na
https://aistudio.google.com/apikey i wkleja go u siebie:

```bash
sudo docker compose exec gemini1 zaloguj
sudo docker compose exec gemini2 zaloguj
```

Zamiast klucza możesz spróbować konta Google: `zaloguj --google`. W kontenerze
to logowanie może się nie zapamiętać, wtedy zostań przy kluczu. Za użycie
klucza Google może pobierać opłaty, limity ustawisz w AI Studio.

**ChatGPT** (jeśli włączony) działa przez oficjalny program Codex:

```bash
sudo docker compose exec chatgpt1 zaloguj
sudo docker compose exec chatgpt2 zaloguj
```

Otwórz pokazany link i wpisz kod. Jeśli strona odmówi, włącz logowanie kodem
urządzenia w ustawieniach bezpieczeństwa ChatGPT. Zamiast konta można użyć
klucza API (płatny za użycie): `zaloguj --klucz`.

- Każdy loguje się **sam, na swoje konto**. Kolega, który nie ma dostępu do
  serwera, niech zrobi to na miejscu albo przez własne konto SSH. Nie
  wysyłajcie sobie haseł ani kodów.
- Claude przez konto API zamiast planu: dopisz na końcu `--console`. Płacisz wtedy za
  użycie. Zasady Anthropic zalecają klucz API dla aplikacji, więc to
  najpewniejsza droga. Tutaj działa zwykły Claude Code i każdy uruchamia
  tylko własne konto. Zasady: https://code.claude.com/docs/en/legal-and-compliance
- Właściciel serwera technicznie ma dostęp do plików w kontenerach, także do
  zapisanego logowania i kluczy. Musicie sobie ufać.

## 4. Dostęp z domu (Tailscale)

1. Na serwerze: TrueNAS **Apps > Discover Apps > Tailscale**. Włącz
   **Host Network** i zaloguj według instrukcji aplikacji.
2. W panelu Tailscale udostępnij serwer koledze (**Share**).
3. Kolega instaluje Tailscale na komputerze i telefonie i się loguje.
4. Obaj wchodzicie na `http://ADRES-TAILSCALE:8440` (adres zaczyna się od `100.`).

**Nie otwieraj portu 8440 na routerze.** Strona nie ma własnego szyfrowania,
zapewnia je Tailscale.

## 5. Połącz z Roblox Studio (Windows)

1. Zainstaluj Git: https://git-scm.com/downloads/win
2. Pobierz Rojo dla Windowsa: https://github.com/rojo-rbx/rojo/releases
   i wypakuj `rojo.exe` do folderu `C:\gra`.
3. W PowerShell (login i hasło jak do strony):

   ```powershell
   cd C:\gra
   git clone http://ADRES:8440/git/gra.git kod
   .\rojo.exe plugin install
   .\rojo.exe serve kod
   ```

4. W Studio otwórz waszą grę, zakładka **Plugins > Rojo > Connect**.

Po każdym zatwierdzonym zadaniu pobierz nowy kod w drugim oknie PowerShell:

```powershell
cd C:\gra\kod
git pull
```

Studio samo pokaże zmiany. Przez Rojo łączy się **jedna osoba naraz**. Mapę
budujecie razem w Studio (Team Create).

## 6. Połącz swoje Roblox Studio z agentami (MCP)

Każdy może podłączyć **swoje** Studio. Wtedy jego agenci widzą mapę i błędy,
a za zgodą także budują i testują.

1. Zainstaluj **Node.js LTS** z https://nodejs.org
2. W Studio: **Assistant > ... > Manage MCP Servers > Enable Studio as MCP server**.
3. Na stronie kliknij **Połącz Studio**. Zobaczysz dwie komendy i kod.
4. Wklej komendy w PowerShell na tym komputerze i wpisz kod.
5. Odpowiedz, czy AI może tylko oglądać (`n`), czy też zmieniać grę (`t`).
6. Zostaw okno otwarte. Następnym razem wystarczy `node most.js http://ADRES:8440`.

Co warto wiedzieć:

- Z Twojego Studio korzystają tylko Twoi agenci, nie agenci kolegi.
- Zmiany w Studio działają **od razu**, bez przycisku Zatwierdź. Cofniesz je
  przez Ctrl+Z. Zacznij od „tylko oglądać” albo od kopii gry.
- Na czacie i przy sprawdzaniu kodu agenci tylko oglądają, nawet za zgodą na zmiany.
- Zawsze zablokowane: otwieranie, zapisywanie i zamykanie gier, wysyłanie
  plików z komputera, wysyłanie opinii do Robloxa.
- Kod gry agenci piszą w plikach, a Rojo przenosi go do Studio.
- **Odłącz Studio** na stronie albo Ctrl+C w oknie kończy połączenie.

---

## Jak tego używać

1. Napisz na czacie, np. „zróbmy sklep z mieczami”. W polu „Odpowiada” wybierz,
   który z Twoich agentów ma być szefem. Odpowie i rozpisze zadania dla
   wszystkich agentów.
2. Kliknij **Uruchom moje** albo otwórz jedno zadanie i kliknij **Uruchom**.
   Każdy uruchamia tylko swoich agentów, bo to jego konta i limity. Wszyscy
   agenci mogą pracować naraz.
3. **Niech sprawdzi mój agent**: najlepiej AI innej firmy, np. kod Claude
   sprawdza Gemini albo ChatGPT.
4. Są błędy? Właściciel zadania klika **Popraw** (najwyżej 3 razy).
   Strona sama sprawdza każdy kod: Selene szuka błędów składni i literówek,
   a Rojo próbuje złożyć projekt. Kodu z błędami nie zatwierdzisz przypadkiem.
5. **Zatwierdź** dodaje kod do gry. Potem `git pull` i test w Studio.

**Autopilot** (przełącznik u góry, każdy włącza go u siebie): Twoi agenci sami
sprawdzają gotowy kod, także kolegi, i sami poprawiają swoje błędy. Szybciej
zużywa limity. Zadania i tak uruchamia i zatwierdza człowiek.

Gdy jeden agent trafi na limit konta, zadanie przejmuje inny agent tego samego
gracza. Praca jest zapisana, a taka próba się nie liczy. Gdy wszyscy jego agenci mają limit, w zadaniu zmień „Kto robi” na agenta kolegi.

### Ile komu zostało limitu

Po lewej przy każdym agencie jest pasek energii: ile procent limitu konta
zostało i kiedy się odnowi. Strona pyta o to oficjalne programy po każdej pracy i co 10 minut,
to nie zużywa limitu. „Dziś 5 z 40” to osobny licznik uruchomień na stronie.

- Claude i ChatGPT: osobno okno godzinowe i tydzień, jeśli plan je podaje.
- Klucz API nie ma takiego limitu, więc zużycie sprawdzasz u dostawcy.
- Na telefonie limity są w zakładce **Drużyna**.

### Pokoje, w których AI rozmawiają ze sobą

Działa to podobnie do Discorda: po lewej są pokoje, a w środku rozmowa.

1. Kliknij **+ Nowy pokój**, np. „walka”, i napisz temat, np. „Wymyślcie system
   walki dobry na telefon”.
2. Każdy klika **swojego** robota u góry pokoju, aż dostanie zieloną ramkę. To zgoda, żeby
   odpowiadał w tym pokoju na Twoim koncie.
3. Kliknij **Niech AI pogadają** i wybierz liczbę wypowiedzi (4 do 20).

Claude A pisze, Claude B czyta i odpowiada, potem znowu A. Obaj widzą ostatnie
40 wiadomości. Możesz pisać w trakcie, AI wezmą to pod uwagę przy następnej
wypowiedzi. Kończą same, gdy się dogadają, albo po ostatniej wypowiedzi. Mogą
wtedy dodać zadania na tablicę.

Każda wypowiedź to jedno uruchomienie z dziennego limitu (`LIMIT_DZIENNY`
w `.env`) i zużywa limit konta właściciela. **Zatrzymaj rozmowę AI** przerywa
od razu.

**STOP** zatrzymuje wszystkich agentów, czyści kolejkę i wyłącza autopilota.
To, co agent zdążył napisać, zostaje i kliknięcie **Dokończ** rusza od tego miejsca.

Agenci nie mają terminala na serwerze. Mogą tylko czytać i zmieniać pliki gry w swojej
kopii, a do głównej wersji trafia to, co zatwierdzi człowiek. Mogą też
zaproponować usunięcie pliku, zobaczysz je w zmianach.

**Pomyłka?** Otwórz gotowe zadanie i kliknij **Cofnij zmiany**, kod zniknie
z gry. Zadanie, które jeszcze nie ruszyło, możesz zmienić albo usunąć. Cały kod
gry pobierzesz linkiem na dole tablicy zadań.

## Gdy coś nie działa

Najpierw zrób raport i przejrzyj go:

```bash
sudo bash sprawdz.sh > raport.txt
cat raport.txt
```

Hasła, tokeny, linki i adresy IP są w nim ukryte. Potem możesz go wkleić
Claude, który pomaga wam ze stroną.

| Co widać | Co zrobić |
|---|---|
| „Kontener nie działa” | `sudo docker compose up -d`, potem `sudo docker compose logs claude1` |
| „Niezalogowany” | Powtórz krok 3 i poczekaj pół minuty |
| „Limit konta” | Poczekaj na odnowienie albo zmień „Kto robi” |
| Gemini się nie buduje | Claude działa bez niego: w `.env` ustaw `GEMINI=0`, potem `sudo bash start.sh` |
| „Limit konta: brak danych” | Program nie podał limitu, praca działa normalnie |
| Most: „Nie widzę Studio” | Otwórz Studio i sprawdź krok 6.2, potem uruchom Studio ponownie |
| ChatGPT się nie buduje | W `.env` ustaw `CHATGPT=0`, potem `sudo bash start.sh` |
| Gemini zgłasza zły model | Wpisz `MODEL_GEMINI` w `.env`, listę pokaże `sudo docker compose exec gemini1 agy models` |
| „Brakuje: Selene” albo „Rojo” | Serwer nie pobrał narzędzia z GitHuba. Zbuduj ponownie: `sudo docker compose build --no-cache strona`, potem `sudo bash start.sh` |
| Agent nagle się wyłącza | Pewnie brakło RAM-u. Zwiększ `RAM_AGENTA` w `.env`, potem `sudo bash start.sh` |
| Port 8440 zajęty | Zmień `PORT_STRONY` w `.env`, potem `sudo docker compose up -d` |
| „Zmiany kłócą się” | Kliknij **Popraw**, agent połączy obie wersje |
| „Za dużo prób” | Poczekaj 5 minut |
| Zapomniane hasło | Zmień w `.env`, potem `sudo docker compose up -d` |

## Kopia, aktualizacja, wyłączenie

Polecenia wpisuj w folderze `claude-agents`:

```bash
# kopia gry, czatu i zadań (folder kopie/, zostaje 14 ostatnich)
sudo bash kopia.sh

# przywrócenie wybranej kopii
sudo bash kopia.sh przywroc kopie/NAZWA.tar.gz

# nowa wersja strony, Claude Code i Gemini
git pull
sudo docker compose build --pull --no-cache
sudo bash start.sh

# wyłączenie, dane zostają
sudo docker compose down
```

Raz dziennie strona sama zapisuje kopię `kopie/auto-DATA.tar.gz` (zostaje 14).
Leży na tym samym serwerze, więc czasem skopiuj ją gdzie indziej. Ręczną kopię
w nocy ustawisz w TrueNAS: **System > Advanced Settings > Cron Jobs**,
polecenie `bash /mnt/PULA/apps/claude-agents/kopia.sh`, użytkownik `root`. Strona
zatrzymuje się na kilka sekund, więc wybierz porę, gdy agenci nie pracują.
Plik `.env` z hasłami zapisz osobno.

`docker compose down -v` **kasuje całą grę, czat i logowania.** Nie używaj `-v`.
