# ORACLE Phase 3 — M1 backend és Backup v3

2026-12-23 · Lokális integráció · `integration/oracle-release-intelligence` · alap: `c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e`

**Eredmény:** a Phase 2 olvasó szerződéséhez illeszkedő M1 adatút és a v3 mentés helyben működik. A változás nincs commitolva vagy telepítve. Nincs új adatbázistábla, háttérfolyamat, értesítési esemény vagy platformintegráció. A katalógusdátumot nem tekintjük Steam-áruházi premiernek.

## 1. Kiindulás és fájlleltár

A [Phase 1 döntései](./PHASE_1_INTEGRATION_AUDIT.md) és a 2026-12-22-i történeti egyeztetés szerinti M1-komponensek a Phase 0 csomagból származnak. A megfelelő patch-szakaszokat az eredeti alapverzióval egyező V2-fájlokra vetítettem, az új modulokat az archívumból olvastam. A forrásváltozatok SHA-256 értékei egyeztek a manifesttel. Nem került át a teljes régi munkafa, a 0015 migráció vagy régi felületi kód. A Phase 2 alkalmazás- és tesztfájlok változatlanok, a két korábbi dokumentációs bejegyzés megmaradt.

| Phase 3 fájl                                                                                                    | Állapot    | Szerep                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| [release-dates.ts](../../supabase/functions/igdb/release-dates.ts)                                              | új         | M1 #48: teljes hivatkozáshalmaz, lapozás, normalizálás, determinisztikus kiválasztás. A komponensellenőrzés az összes dátumos pontosságnál közös. |
| [handler.ts](../../supabase/functions/igdb/handler.ts)                                                          | módosított | #24: a games és release_dates kérések közös korlátai, külön olvasási tartalékút és szigorú refresh.                                               |
| [normalize.ts](../../supabase/functions/igdb/normalize.ts)                                                      | módosított | #25: opcionális strukturált rekord és legacy kompatibilitás.                                                                                      |
| [backupContract.ts](../../src/services/backupContract.ts)                                                       | módosított | #19: v3 forma és szemantika a v1/v2 mellett.                                                                                                      |
| [202612230018_igdb_release_backup_v3.sql](../../supabase/migrations/202612230018_igdb_release_backup_v3.sql)    | új         | #54 működésének előrehaladó integrációja a 0017 után, előállapot-védelemmel.                                                                      |
| [release-dates.test.ts](../../tests/igdb/release-dates.test.ts)                                                 | új         | #61: normalizálás, kontextus, lapozás. A már meglévő Phase 2 legacy teszt nem duplikált.                                                          |
| [handler.test.ts](../../tests/igdb/handler.test.ts)                                                             | módosított | #34: mind az öt pontosság, részleges/ellentmondó eredmények, cooldown és olvasás/írás szétválasztása.                                             |
| [steam-sync.test.ts](../../tests/database/steam-sync.test.ts)                                                   | módosított | #28: opcionális release-hívás 429 után sem válik a kötelező Steam-frissítés részévé.                                                              |
| [backup.test.ts](../../tests/database/backup.test.ts)                                                           | módosított | #27: v1/v2/v3, hibás bemenetek, Steam-védelem, sémafrissítés, elavult preview és összekapcsolt adatút.                                            |
| [ARCHITECTURE.md](../ARCHITECTURE.md), [BACKUP_RESTORE.md](../BACKUP_RESTORE.md), [PROGRESS.md](../PROGRESS.md) | módosított | A helyi adatút, kompatibilitás, határok és ellenőrzés.                                                                                            |
| Ez a jelentés                                                                                                   | új         | Phase 3 eredmény és továbblépési feltételek.                                                                                                      |

## 2. Adatfolyam és hibapolitika

1. A meglévő owner-ellenőrzés minden kérésre érvényes. A keresés nem dúsít találatonként: a korábbi összefoglalót adja. Az [IGDB Release Date dokumentáció](https://api-docs.igdb.com/#release-date) alapján a részlet és frissítés a games.release_dates hivatkozásaira és a release_dates rekordokra támaszkodik, nem az elavult category/region sorszámokra. A dokumentált mezők megléte nem bizonyít élő provider-viselkedést.
2. Játékonként növekvő ID-kurzor, oldalanként 500 rekord, maximum három oldal. A teljes harmadik oldal is elutasítás: nincs bizonyított lezáró oldal. A hivatkozások, játékazonosság, teljesség és duplikátumok ellenőrzése megelőzi az írást. Azonos ismétlődés megengedett; hiányzó vagy idegen sor, hibás rekord, ellentmondó azonosító leállítja a frissítést. Az explicit üres kapcsolati lista és az elmaradt lista nem azonos.
3. A kibontott date_format.format adja a pontosságot. A megadott naptári komponenseket ellenőrizni kell egymással és az esetleges UTC-időbélyeggel. A hiányzó komponens pótolható az időbélyegből, de a pontosságot nem növeli. Nincs feltételezett év végi vagy negyedév végi helykitöltő-kivétel. Az explicit TBD nem kap dátumot. A kiválasztott rekord forrásazonosítója kötelező; ismeretlen platform/régió null marad.
4. A kiválasztás nem a Steam AppID-ra szűr. A legkorábbi lehetséges időszakkezdet, egyenlőségnél a nagyobb pontosság, majd a kisebb rekordazonosító a rendezés alapja. A TBD a dátumos sorokat követi. A rendszer egyetlen általános rekordot tárol, nem teljes platformtörténetet.
5. A GET details csak az opcionális release-dúsítás hibájánál tér vissza az egyébként érvényes alapadatokra, release mező nélkül. A [V2 olvasó](../../src/features/archive/gameRelease.ts) ilyenkor legfeljebb az évet mutatja. Sem a GET, sem a keresés nem ment. A POST refresh hibánál nem hívja a mentést. Az explicit üres lista sikeres null/null eredmény. A megfelelő frissítés a [meglévő Edge-adapteren](../../supabase/functions/igdb/index.ts) és a [save_igdb_metadata RPC-n](../../supabase/migrations/202612080002_igdb_metadata.sql) át ír; régebbi észlelés nem győzhet újabb felett.
6. Az upstream kérések a meglévő példányonkénti keretet használják: négy indítás másodpercenként, negyven percenként, hat másodperc kérésenként és 512 KiB válaszkorlát. A 429 várakozási idő az olvasási fallback után is érvényes. Nincs új globális kvótaállapot. A [Steam mapper](../../supabase/functions/steam/mapping.ts) nem indít release-lekérést, a manuális hozzáadás meglévő cache-t használhat. Új cache nélküli hozzáadásnál a sikertelen kötelező refresh blokkolhatja a mentést; nem keletkezik hiányos megfigyelés.

## 3. Mentési és migrációs szerződés

| Adat                            | Strukturált érték              | releasedAt                                            |
| ------------------------------- | ------------------------------ | ----------------------------------------------------- |
| day                             | érvényes YYYY-MM-DD            | ugyanaz a nap                                         |
| month                           | YYYY-MM                        | null                                                  |
| quarter                         | YYYY-Q1 … YYYY-Q4              | null                                                  |
| year                            | négy számjegyű év, 0000 nélkül | null                                                  |
| tbd                             | null                           | null                                                  |
| régi rekord vegyes v3 exportban | release: null                  | eredeti érvényes dátum vagy null, csak évként olvasva |

Az exportált IGDB-részhalmazban már egyetlen release kulcs, a JSON nullt is beleértve, v3-at választ. A v3-ban minden IGDB metadata objektum tartalmazza a mezőt. Az objektum öt megengedett kulcsa precision, value, sourceId, platformId és regionId. A kliens és SQL ellenőrzi a formátumot, értéket, pozitív biztonságos egész azonosítókat, a nullable kontextust és a releasedAt összhangját. A régi v2 boríték megmarad, beleértve az akár üres console_platforms listát. Strukturált mező nélkül a megszokott v1/v2 választás él. A fájlkorlát 8 MiB, a felső szintű tömbök határa 20 000 sor.

A v3 csak az archívum által már hivatkozott IGDB-rekordokat őrzi meg; nem bővíti a mentést a teljes Steam-cache-sel vagy telemetriával. Az archívum nem infrastruktúra-mentés. Meglévő eltérő céladatot a restore nem ír felül. Aktív, kiosztatlan Steam-státusz kitölthető, a meglévő státusz, játékidő és mapping nem cserélhető. A release-változás önmagában is elavulttá teszi a v3 előnézetet. Az owner-gate, NOWAIT védelem és a tranzakciós apply megmaradt.

**0018:** nem nyúl a korábbi migrációkhoz. Egy tranzakcióban ellenőrzi a felülírandó függvénytörzsek ismert, sortörés-normalizált SHA-256 lenyomatát. A v2 állapotban a 0013 szerinti backup_validate, backup_plan, export_vault_backup, a korábbi v3-ban ezek és a backup_snapshot_v3 ismert változata engedett. Ez nem teljes séma- vagy migrációtörténet-ellenőrzés. A függvények cseréje után a privát helper jogosultságait szűkíti és az export belépési pontot az authenticated szerepkörnek hagyja elérhetően, explicit owner-ellenőrzéssel. A preview/apply RPC-ket nem írja át. Nincs tömeges adatfrissítés.

### Elkülönített migrációs próbák

Négy friss, memóriában futó PGlite-példányon, szintetikus szerepkörökkel és adatokkal ellenőrizve. A staging-minta a megőrzött 0015 SQL-t ténylegesen a 0016 előtt kapta meg, nem csak a 0018 kétszeri alkalmazását szimulálta.

| Előállapot                                                                | Eredmény                                                                 |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Üres adatbázis, rendezett helyi lánc                                      | Siker.                                                                   |
| Production-minta 0017-ig, 0015 nélkül, már meglévő Steam- és IGDB-adattal | Siker; az adatok megmaradtak.                                            |
| Korábbi 0015 + 0016 + 0017 staging-minta                                  | Siker; nincs ütközés a már meglévő v3 helperrel.                         |
| Szándékosan eltérő validátor                                              | Az előellenőrzés elutasította; rollback után a v3 helper nem jött létre. |

A három sikeres próbában ugyanazt a hat függvénydefiníciót, beállítást, tulajdonost és ACL-t kaptam. A vizsgált Steam-könyvtár, IGDB metadata, push_control és steam_schedule állapota a frissítés előtt és után egyezett. A Vitest külön ellenőrzi a már v3-as állapotra történő alkalmazást és a privát függvények közvetlen hívásának tiltását. A minták nem a hosted adatbázisok másolatai.

## 4. Helyi tesztbizonyítékok

| Ellenőrzés                                                   | Eredmény                                                                                                                                                                                                                                      |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Célzott Vitest: IGDB, Backup és Steam-sync                   | 7 fájl, 147/147 siker.                                                                                                                                                                                                                        |
| Teljes Vitest                                                | 20 fájl, 259/259 siker. Egy worker, 30 mp teszt- és 60 mp hook-limit.                                                                                                                                                                         |
| TypeScript, ESLint, production build                         | Mind sikeres. A build újra futtatja a strict typechecket.                                                                                                                                                                                     |
| Teljes Playwright, desktop Chromium és iPhone-profilú WebKit | 111 siker, 0 hiba, 1 szándékos kihagyás: a desktop Core kontextusvesztési próba WebKiten. Egy worker, 60 mp limit.                                                                                                                            |
| Formázás és diff                                             | A Phase 2/3 változások Prettier által támogatott fájljai külön ellenőrizve. A SQL-hez nincs beállított Prettier-parser; a helyi végrehajtás és külön whitespace-ellenőrzés fedi le. A korábbi Phase 1 audit változatlan, nem része a portnak. |

Az összekapcsolt teszt valódi handlerrel, szintetikus HTTP-válaszokkal és beágyazott SQL-függvénnyel fut. Az igazolt Q3 2029 megfigyelés a V2 formázóban és v3 exportban azonos, a preview egyezést ad. A következő hiányos válasz hibát ad, a mentett megfigyelés és a Steam-sor nem változik. Külön tesztek ellenőrzik mind az öt pontosság fájlba írt JSON-jának olvasását, preview/apply körét és újraexportját, az érvénytelen mezők elutasítását, az Ignored státuszt és a telemetria megőrzését.

A Playwright helyi, szimulált API-kat használ, nem helyettesíti a hosted Edge vagy a fizikai iPhone próbáját. A böngészős futás alatt csak a szerveroldali normalizálás és a helyi backend/DB ellenőrzések finomodtak; a tesztelt klienscsomag és a böngészős tesztfájlok nem változtak. Nem történt élő IGDB-, Steam-, Supabase-, Web Push- vagy CI-művelet. A Deno Edge Runtime és külön többkapcsolatos natív PostgreSQL-lockpróba nem része a helyi eredménynek.

## 5. Nyitott kockázatok és a következő lépés feltételei

- **Adatminőség:** nincs igazolt élő minta az üres kapcsolatokról, az aktuális formátumértékekről és a provider esetleges helykitöltőiről. A szigorú refresh inkább megtagadja az írást. A GET fallback nem bizonyít teljes release-készletet. A meglévő cache nem válik automatikusan strukturálttá.
- **Sématörténet:** külön engedélyezett rollout előtt hasonlítsd össze mindkét cél migrációs naplóját, függvénytörzseit, tulajdonosait és ACL-jeit. A lokális 0018 nem javítja meg a stagingben már szereplő 0015 miatt esetleg eltérő CLI-történetet. A szigorú lenyomat ártalmatlan szöveges eltérésnél is leállhat. Nincs automatikus history repair vagy kényszerített újrafuttatás.
- **Kiadási sorrend:** előbb olvasókompatibilitás és elkülönített visszaállítási próba, majd külön jóváhagyott séma, végül strukturált író. Régi PWA-k esetén az első v3 export után nem elég egy v1/v2 kliensre visszaállni. Hibánál állítsd le az új írást, tartsd meg a kompatibilis olvasást és az adatokat.
- **Következő fejlesztés, külön jóváhagyással:** az eredeti M2 csendes alapállapota és változásdetektálása először rögzített, teljes, platform- és régióazonos halmazokon. A kiválasztott egyetlen katalógusrekord és a forrás-ID önmagában nem történet vagy Steam-premier. Steam-specifikus állításhoz továbbra is külön áruházi bizonyíték szükséges. A monitorozási állapot, ütemezés, értesítés és ezek backup-szerződése nincs ebben a fázisban.
