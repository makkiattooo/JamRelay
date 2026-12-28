# Zainstaluj JamRelay

Jedno polecenie instaluje JamRelay, zadaje kilka pytań i uruchamia serwer. Nie potrzebujesz Gita, kompilatora ani uprawnień administratora. To samo polecenie uruchomione później aktualizuje, naprawia lub tylko sprawdza to, co jest, i nigdy nie tworzy drugiej instalacji.

## Jedno polecenie

### Windows

W PowerShellu:

```powershell
irm https://jamrelay.com/i | iex
```

### Linux i macOS

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

## Co się dzieje

1. Instalator sprawdza system, Node.js, Dockera, porty i istniejące instalacje, a potem pokazuje plan i pyta o zgodę.
2. Gdy brakuje Node.js 22.13 lub nowszego, proponuje prywatną kopię z nodejs.org w katalogu programu. Nic nie jest instalowane bez Twojej zgody.
3. Pobiera najnowsze stabilne wydanie, sprawdza podpis Ed25519, rozmiar i SHA-256 i dopiero wtedy je rozpakowuje. Obrazy kontenerów pobiera według podpisanego digestu.
4. Kreator pyta o język, adres, port, katalog danych, hasło właściciela, aplikację Spotify i preferencje. Serwer słucha tylko na tym komputerze, dopóki go nie [udostępnisz](public-access.md).

Polecenie `jamrelay` działa w nowych terminalach; w Windows jest też dodawane do bieżącego. Dalej: `jamrelay onboard` albo [Połącz Spotify](spotify.md).

## Systemy

| System                                     | Uwagi                                                                       |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| Windows 10, 11                             | PowerShell 5.1 i 7; x64 i ARM64                                             |
| Ubuntu, Debian, Fedora, RHEL 9, Arch Linux | glibc 2.28 lub nowsze; x86-64 i 64-bitowy ARM, także Raspberry Pi OS 64-bit |
| macOS                                      | 13.5 lub nowszy; Apple silicon i Intel                                      |
| Alpine (musl)                              | prywatna kopia Node.js tu nie działa: najpierw zainstaluj Node.js i npm     |

## Opcje

Aby użyć opcji, zapisz skrypt. W PowerShellu zapisuj je jako `-Mode docker` i `-NoStart`; `-ShowVersion` pokazuje wersję instalatora.

| Opcja                                | Działanie                                                               |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `--mode auto`                        | Docker, jeśli działa na Linuksie, w innym razie Node.js (domyślnie)     |
| `--mode docker`                      | działa w kontenerze; zalecane na serwerach, wstaje po restarcie systemu |
| `--mode native`                      | działa bezpośrednio z Node.js                                           |
| `--mode cli-only`                    | samo polecenie, bez serwera                                             |
| `--channel beta`, `--version 2.5.0`  | inny kanał wydań albo konkretne wydanie                                 |
| `--install-dir DIR`, `--port 5300`   | inny katalog programu lub port                                          |
| `--no-start`, `--no-setup`           | instalacja bez uruchamiania albo bez kreatora                           |
| `--dry-run`                          | pokaż plan, nic nie zmieniaj                                            |
| `--yes`                              | odpowiada „tak” na zwykłe pytania, dla skryptów i CI                    |
| `--no-modify-path`                   | nie zmieniaj plików powłoki ani `PATH`                                  |
| `--verbose`, `--debug`; `--no-color` | więcej szczegółów; wynik bez kolorów                                    |

`--yes` nigdy nie usuwa danych, nie instaluje Dockera i nie podnosi uprawnień. Serwer bez Dockera nie wstaje sam po restarcie komputera; użyj do tego Dockera albo menedżera usług.

## Aktualizacja, naprawa i powrót

| Cel          | Windows                             | Wszędzie                   |
| ------------ | ----------------------------------- | -------------------------- |
| aktualizacja | `irm https://jamrelay.com/u \| iex` | `jamrelay update`          |
| powrót       | `irm https://jamrelay.com/r \| iex` | `jamrelay rollback`        |
| naprawa      | `.\install.ps1 -Repair`             | `bash install.sh --repair` |

Wszystkie korzystają z tego samego [mechanizmu aktualizacji](../operations/updating.md) z kopią zapasową i automatycznym powrotem. Naprawa przywraca pliki programu zainstalowanej wersji, a dane i ustawienia zostają.

## Bez internetu

Na komputerze z internetem pobierz do jednego folderu instalator, `manifest.json`, `manifest.json.sig` i `jamrelay-<version>.tgz` z jednego wydania. Podpis i sumy są sprawdzane także offline. Działa to dla wydań nowszych niż 2.4.0, których paczka zawiera zależności. Jeśli na docelowym komputerze nie ma Node.js, dołóż archiwum, które wskaże instalator; tryb Docker wymaga wcześniej wczytanego obrazu.

```bash
bash install.sh --offline .
```

## Sprawdź przed uruchomieniem

`irm … | iex` uruchamia skrypt, którego nie widzisz. Instalator weryfikuje wszystko, co pobiera, ale nic nie weryfikuje samego instalatora: w tej chwili ufasz HTTPS, jamrelay.com i GitHubowi. Aby się od tego uniezależnić, najpierw go pobierz, zweryfikuj i przeczytaj. Podpisany manifest każdego wydania po 2.4.0 zawiera SHA-256 instalatorów. Z OpenSSL 3 (w Windows w Git Bash):

```bash
base=https://github.com/makkiattooo/JamRelay/releases/latest/download
curl -fsSLO "$base/install.sh" -O "$base/manifest.json" -O "$base/manifest.json.sig"
printf '%s\n' '-----BEGIN PUBLIC KEY-----' 'MCowBQYDK2VwAyEA0Ei3V2mImgaDoqB+eekxMNp+zXdhID85PKYRG/yP5eI=' '-----END PUBLIC KEY-----' > key.pem
openssl base64 -d -A -in manifest.json.sig -out manifest.sig
openssl pkeyutl -verify -pubin -inkey key.pem -rawin -in manifest.json -sigfile manifest.sig
grep "$(openssl dgst -sha256 -r install.sh | cut -d ' ' -f 1)" manifest.json
```

Przejdź dalej tylko po komunikacie `Signature Verified Successfully` i jednym wierszu z Twoją sumą; brak wiersza oznacza zmieniony plik. Dla Windows użyj `install.ps1` zamiast `install.sh`, a potem `powershell -ExecutionPolicy Bypass -File install.ps1`.

## Odinstalowanie

```bash
curl -fsSL https://jamrelay.com/uninstall.sh -o uninstall.sh && bash uninstall.sh
```

```powershell
irm https://jamrelay.com/uninstall.ps1 -OutFile uninstall.ps1; powershell -ExecutionPolicy Bypass -File uninstall.ps1
```

Usuwa program i polecenie. Ustawienia, dane, kopie zapasowe i wolumin Dockera zostają i zostaną użyte przy ponownej instalacji. Node.js i Docker nigdy nie są usuwane. Aby usunąć także dane, dodaj `--purge` (`-Purge`); pyta o to osobno, a skrypty potrzebują też `--confirm-purge`.

## Instalacja ręczna

Mając Gita i Docker Compose, możesz uruchomić JamRelay z kopii repozytorium, na przykład żeby go zmieniać. Używaj wtedy poleceń z tej dokumentacji w postaci `docker compose`.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
docker compose run --rm -it jamrelay setup
docker compose run --rm -it jamrelay connect provider spotify
docker compose up -d --wait
```
