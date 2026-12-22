# claude-agents

Strona na własny serwer (Docker), na której dwie osoby robią razem grę na
Roblox. Claude, Gemini i ChatGPT każdej z nich piszą kod i sprawdzają się nawzajem,
a ludzie zatwierdzają zmiany.

**Zacznij tutaj: [INSTRUKCJA.md](INSTRUKCJA.md)**

## Co działa

- logowanie dla 2 osób, wspólny czat, tablica zadań, strona działa na telefonie
- do sześciu agentów: Claude, Gemini i ChatGPT obu graczy, każdy w osobnym kontenerze
- plan z czatu zamieniany na zadania, praca równoległa, sprawdzanie kodu
- pokoje, w których AI obu graczy same ze sobą rozmawiają
- podgląd, ile komu zostało limitu konta
- połączenie z Roblox Studio każdego gracza przez MCP
- automatyczne sprawdzanie kodu (Selene i `rojo build`) przed zatwierdzeniem
- cofanie zatwierdzonych zmian i pobieranie kodu gry
- `kopia.sh` (kopie i przywracanie, codzienna robi się sama) oraz `sprawdz.sh` (raport bez haseł)
- autopilot, przejmowanie zadań po limicie, STOP
- repo gry z Rojo wbudowane w stronę

**Do sprawdzenia na żywo:** uruchamianie Claude Code i Codex sprawdzono na
prawdziwych programach z udawanym serwerem AI. Gemini (Antigravity CLI)
i połączenie z prawdziwym Roblox Studio powstały według dokumentacji.

Test bez kont AI: `node testy/test.js` (Node 22+, git).

Repo jest publiczne. Nie wrzucaj tu haseł, kluczy API ani pliku `.env`.
