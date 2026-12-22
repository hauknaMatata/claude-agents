# claude-agents

Strona na własny serwer (Docker), na której dwie osoby robią razem grę na
Roblox. Claude każdej z nich pisze kod i sprawdza kod drugiego, a ludzie
zatwierdzają zmiany.

**Zacznij tutaj: [INSTRUKCJA.md](INSTRUKCJA.md)**

## Co działa

- logowanie dla 2 osób, wspólny czat, tablica zadań, strona działa na telefonie
- dwóch agentów Claude, każdy w osobnym kontenerze i na koncie właściciela
- plan z czatu zamieniany na zadania, praca równoległa, sprawdzanie kodu, STOP
- repo gry z Rojo wbudowane w stronę

**Jeszcze nie ma:** Gemini (następny etap, opis w `CLAUDE.md`).

Test bez konta Claude: `node testy/test.js` (Node 22+, git).

Repo jest publiczne. Nie wrzucaj tu haseł, kluczy API ani pliku `.env`.
