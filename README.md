# claude-agents

Strona, na której dwie osoby robią razem grę na Roblox, a ich Claude
i Gemini pracują jako jeden zespół: dzielą zadania, piszą kod i sprawdzają
się nawzajem.

**Stan:** na razie jest opis zadania i plik startowy Dockera. Samej strony
jeszcze nie ma, zbuduje ją Claude według `CLAUDE.md`.

## Jak zacząć

Na komputerze z dostępem do serwera (SSH) i z zainstalowanym
[Claude Code](https://code.claude.com/docs/en/setup):

```bash
git clone https://github.com/hauknaMatata/claude-agents
cd claude-agents
claude
```

Potem napisz: **„Przeczytaj CLAUDE.md i zacznij od sprawdzenia serwera”**.

## Pliki

| Plik | Co to jest |
|---|---|
| `CLAUDE.md` | Pełne polecenie dla Claude: co zbudować i jak ma działać |
| `docker-compose.yml` | Start: 2x VS Code w przeglądarce i Forgejo |
| `.env.example` | Wzór pliku z hasłami, skopiuj go jako `.env` |

Repo jest publiczne. Nie wrzucaj tu haseł, kluczy API ani pliku `.env`.
