# Architektura

Jeden proces Node.js: serwer Express mówiący protokołem Model Context Protocol (Streamable HTTP, bezstanowo, rewizje do 2026-07-28).

```text
AI assistant ──HTTPS, OAuth──▶ JamRelay ──OAuth──▶ Spotify Web API
                               │
                               ├─ permissions, safe mode, audit log
                               ├─ playlist pipeline: snapshot → write → verify → restore
                               └─ SQLite state + encrypted credentials
```

- **Warstwa MCP** rejestruje narzędzia i przy każdym wywołaniu sprawdza uprawnienia.
- **Potok playlist** to jedyna droga przepisania istniejącej playlisty.
- **Adaptery** tłumaczą odpowiedzi Spotify na wspólny model. Wydane jest tylko Spotify; interfejs pozwala dodać inne później.
- **Dane** to SQLite i trzy pliki JSON w katalogu danych.
- **Zadania** obsługują duże dodawanie w tle i przed zapisem czekają na zatwierdzenie.
