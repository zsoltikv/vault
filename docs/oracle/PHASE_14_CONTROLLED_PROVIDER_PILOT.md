# ORACLE Phase 14 — Controlled Provider Pilot

2026-12-24 · **Sikeres pilot, részleges elfogadás** · IGDB · 3/3 játék

Egyetlen jóváhagyott kézi futás, 24,7 s, kilépési kód 0. Nem volt hiba
vagy újrapróbálkozás. Twitch OAuth: HTTP 200. IGDB: 6 games és
6 release_dates kérés, mind HTTP 200. A napló csak státuszt,
játékazonosítót és összesített eseményszámot tartalmazott a szolgáltatói
adatokból, hitelesítőt vagy nyers választ nem.

Mindhárom játéknál sikerült az eseménymentes baseline, a második élő
lekérés és mindkét normalizált állapot visszaolvasása. A laborban végül
3 aktuális állapot, 6 nyugta és 0 esemény volt. A lezárt batch ismétlése
és ugyanazon megfigyelés új batchben történő mentése sem módosította
a visszaolvasott állapotot, revíziót, nyugta- vagy eseményszámot.

**Elfogadási határ:** egyik második lekérés sem mutatott eseményt igénylő
változást. Egy valódi változásból pontosan egy megfelelő esemény létrejötte
élőben nem igazolt. Ehhez külön engedélyezett, ténylegesen változó mintán
az esemény típusát, előző és új értékét, valamint egyediségét is ellenőrizni
kell. A [Phase 13](PHASE_13_DEPLOYMENT_ENVIRONMENT_VALIDATION.md) valódi
poolerre vonatkozó korlátozása megmarad. Nincs élesítési engedély.

## 14.1–14.2 — helyi előkészítés

A [kézi futtató](../../tests/database/igdb-pilot.mjs) minden alkalommal új,
hálózat nélküli PostgreSQL 17 konténert használ, port, host mount, külső
adatbáziscím és Supabase-stack nélkül. A helyi CLI projektazonosítója is
különálló. Csak az ORACLE 0019–0024 migrációk futnak. A végén a labor
megszűnik, így a visszaolvasás és az ismétlés ugyanazon futáson belül történik.

Az [olvasó](../../server/oracle/igdb-pilot.ts) az IGDB-katalógus Twitch,
HTTP és lapozási kódját használja, nem a nyilvános Edge végpontot. A helyi
IGDB funkció 0600-as .env fájlját csak az élő ág olvassa. Nincs katalógusírás.
Rögzített IGDB-azonosítók: 1942, 1020, 7346. Két soros lekérés játékonként,
legalább 1,6 s IGDB-kérések között. Hiba esetén leáll, nincs automatikus retry.
A teljes adatsor a meglévő batch útvonalra kerül. Az első állapot eseménymentes,
az azonos megfigyelés újrajátszása nem hoz új nyugtát; a frissebb megfigyelés
új revízió, változatlan tartalomnál új esemény nélkül.

Offline: 3 célzott [laborpróba](../../tests/database/igdb-pilot.native.mjs)
és 70 katalógusteszt sikeres. A második dátum változása egy eseményt adott.

Új futás csak külön jóváhagyással, az integrációs gyökérből:

```sh
node --experimental-transform-types tests/database/igdb-pilot.mjs --approved-live-igdb
```
