# Instrukcja: od zera do działającej strony

Strona ma wspólny czat i tablicę zadań. Claude każdego z was pisze kod gry,
sprawdza kod drugiego, a wy zatwierdzacie.

**Potrzebne:** serwer z Dockerem (TrueNAS 24.10 lub nowszy), ok. 8 GB wolnego
RAM-u na dwóch agentów, dla każdego płatny plan Claude (np. Pro lub Max) albo
konto API.

Kroki 1-4 robi raz właściciel serwera. Krok 5 robi każdy u siebie.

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

Skrypt zapyta o loginy i hasła do strony dla was obu, a potem zbuduje
i uruchomi kontenery. Pierwszy raz trwa to kilka minut. Hasła wymyślcie nowe,
nie te z Claude ani z Robloxa. Zapisują się w pliku `.env`, tylko na serwerze.

Sprawdź, czy wszystkie trzy działają:

```bash
sudo docker compose ps
```

Strona jest pod adresem `http://IP-SERWERA:8440`.

## 3. Zalogujcie Claude

Gracz 1 loguje się w `claude1`, gracz 2 w `claude2`:

```bash
sudo docker compose exec claude1 claude auth login
sudo docker compose exec claude2 claude auth login
```

Polecenie pokaże link. Otwórz go w przeglądarce, zaloguj się i wklej kod
z powrotem do terminala. Po chwili na stronie przy agencie będzie „Wolny”.

- Każdy loguje się **sam, na swoje konto**. Kolega, który nie ma dostępu do
  serwera, niech zrobi to na miejscu albo przez własne konto SSH. Nie
  wysyłajcie sobie haseł ani kodów.
- Konto API zamiast planu: dopisz na końcu `--console`. Płacisz wtedy za
  użycie. Zasady Anthropic zalecają klucz API dla aplikacji, więc to
  najpewniejsza droga. Tutaj działa zwykły Claude Code i każdy uruchamia
  tylko własne konto. Zasady: https://code.claude.com/docs/en/legal-and-compliance
- Właściciel serwera technicznie ma dostęp do plików w kontenerach, także do
  zapisanego logowania. Musicie sobie ufać.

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

---

## Jak tego używać

1. Napisz na czacie, np. „zróbmy sklep z mieczami”. Zaznaczone „Niech odpowie
   mój Claude” sprawia, że Twój Claude odpowie i rozpisze zadania dla was obu.
2. Otwórz zadanie i kliknij **Uruchom**. Każdy uruchamia tylko swojego Claude,
   bo to jego konto i limity. Dwaj agenci mogą pracować naraz.
3. Drugi gracz klika **Niech sprawdzi mój Claude**.
4. Są błędy? Właściciel zadania klika **Popraw** (najwyżej 3 razy).
5. **Zatwierdź** dodaje kod do gry. Potem `git pull` i test w Studio.

**STOP** zatrzymuje wszystkich agentów i czyści kolejkę.

Agenci nie mają terminala. Mogą tylko czytać i zmieniać pliki gry w swojej
kopii, a do głównej wersji trafia to, co zatwierdzi człowiek. Nie mogą usuwać
plików, to robi człowiek.

## Gdy coś nie działa

| Co widać | Co zrobić |
|---|---|
| „Kontener nie działa” | `sudo docker compose up -d`, potem `sudo docker compose logs claude1` |
| „Niezalogowany” | Powtórz krok 3 i poczekaj pół minuty |
| „Limit konta” | Poczekaj na odnowienie limitu Claude albo daj zadanie drugiemu |
| Port 8440 zajęty | Zmień `PORT_STRONY` w `.env`, potem `sudo docker compose up -d` |
| „Zmiany kłócą się” | Kliknij **Popraw**, agent połączy obie wersje |
| „Za dużo prób” | Poczekaj 5 minut |
| Zapomniane hasło | Zmień w `.env`, potem `sudo docker compose up -d` |

## Kopia, aktualizacja, wyłączenie

Polecenia wpisuj w folderze `claude-agents`:

```bash
# kopia gry, czatu i zadań
sudo docker compose cp strona:/data ./kopia-$(date +%F)

# nowa wersja strony i Claude Code
git pull
sudo docker compose build --pull --no-cache
sudo docker compose up -d

# wyłączenie, dane zostają
sudo docker compose down
```

`docker compose down -v` **kasuje całą grę, czat i logowania.** Nie używaj `-v`.
