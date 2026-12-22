# claude-agents

Strona na własny serwer (Docker), na której dwie osoby robią razem grę na
Roblox. Claude i Gemini każdej z nich piszą kod i sprawdzają się nawzajem,
a ludzie zatwierdzają zmiany.

**Zacznij tutaj: [INSTRUKCJA.md](INSTRUKCJA.md)**

## Co działa

- logowanie dla 2 osób, wspólny czat, tablica zadań, strona działa na telefonie
- do czterech agentów: Claude i Gemini obu graczy, każdy w osobnym kontenerze
- plan z czatu zamieniany na zadania, praca równoległa, sprawdzanie kodu
- pokoje, w których AI obu graczy same ze sobą rozmawiają
- autopilot, przejmowanie zadań po limicie, STOP
- repo gry z Rojo wbudowane w stronę

**Do sprawdzenia na żywo:** testy używają udawanych AI. Obsługa Gemini powstała
według dokumentacji Antigravity CLI i nie była uruchamiana z prawdziwym programem.

Test bez kont AI: `node testy/test.js` (Node 22+, git).

Repo jest publiczne. Nie wrzucaj tu haseł, kluczy API ani pliku `.env`.
