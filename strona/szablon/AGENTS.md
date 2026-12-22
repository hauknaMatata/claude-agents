# Zasady dla wszystkich AI

- `src/server` to skrypty serwera (`*.server.luau`), `src/client` gracza (`*.client.luau`), `src/shared` moduły wspólne (`*.luau`).
- Rób tylko swoje zadanie i nie ruszaj plików z cudzych zadań.
- Każda funkcja gry w osobnym pliku lub folderze, żeby zmiany się nie kłóciły.
- Pieniądze, przedmioty i obrażenia liczy zawsze serwer. Sprawdzaj wszystko, co przychodzi z RemoteEventów.
- RemoteEventy twórz w kodzie serwera, a klient czeka na nie przez `WaitForChild`.
- Zapis graczy przez DataStoreService z `pcall` i zapisem przy wyjściu.
- Mapę ludzie budują w Studio. Jeśli kod potrzebuje obiektu na mapie, napisz jego nazwę i miejsce.
