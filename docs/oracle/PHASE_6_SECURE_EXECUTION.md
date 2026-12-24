# ORACLE Phase 6 — Biztonságos helyi végrehajtás

2026-12-23 · `integration/oracle-release-intelligence` · HEAD: `c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e`

## Kiindulás és hatókör

A [Phase 1 leltár](PHASE_1_INTEGRATION_AUDIT.md), a [Phase 2 beszámoló](../PROGRESS.md#oracle-phase-2--v2-catalog-date-reader-local-2026-12-23),
a [Phase 3 adatút](PHASE_3_BACKEND_BACKUP_V3.md), a [Phase 4 összehasonlítás](PHASE_4_RELEASE_MONITORING.md)
és a [Phase 5 tranzakciós alap](PHASE_5_DURABLE_MONITORING.md) folytatása.
Induláskor 18 módosított és 15 nem követett fájl, 0 indexelt változás.
A HEAD és az ág egyezett. A 33 fájl és a 20 migráció induló SHA-256
lenyomata helyben rögzítve. Új függőség, telepített szolgáltatás és nyilvános
íróvégpont nem készült.

## Felelősségek és szerződés

1. A belső hívó adja a forrást, pozitív biztonságos egész játékazonosítót és
   az érvényes UTC epoch ezredmásodpercet. Az azonos megfigyelés újrajátszásakor
   ez az idő nem változhat. Az [executor](../../supabase/functions/_shared/release-execution.ts)
   nem HTTP-kezelő, nincs kliensoldali belépési pontja. A tranzakciós
   kapcsolatot és a providert a megbízható szerveroldali összeállítás adja,
   nem a kérés. Ebben a fázisban csak a tesztek állítják össze őket.
2. A [providerhatár](../../supabase/functions/_shared/release-provider.ts)
   read(gameId, AbortSignal) művelete nem kap DB-kapcsolatot. A helyi forrás
   bemásolt, sorban kiadott szintetikus válaszokat szolgáltat. Nincs kulcs,
   hálózati hívás vagy valódi provider-kliens. A forrásfüggetlen beolvasási
   szerződés mögött jelenleg kizárólag az IGDB-katalógus rekordformátuma
   támogatott. Egy másik forrást nem szabad IGDB-ként megjelölni.
3. A válasz elvárt alakja: source, gameId, status. Csak complete mellett
   jöhet létre megfigyelés, külön references és rows tömbbel. A references
   független kapcsolati lista, nem a beérkezett sorokból képezzük. Legfeljebb
   1500 hivatkozás és 1499 sor: a harmadik teljes, 500 soros oldal nem
   bizonyítja a lezárást. A hiányzó lista nem üres lista. A provider nem
   írhatja felül az időt vagy a játékot. A lekérés a tranzakció előtt történik.
4. A [tároló](../../supabase/functions/_shared/release-store.ts) a már
   meglévő READ COMMITTED, tranzakciós advisory lock és külön FOR UPDATE
   olvasást közös függvényben használja íráskor és ellenőrzéskor. Az opcionális
   előkészítés a korábbi hívási felületet megőrzi. Az új executor mindig
   beállítja a korlátokat és ellenőrzi a szerepkört. A tároló nem tölt be
   korlátlan naplót. A [Phase 4 motor](../../supabase/functions/_shared/release-monitor.ts)
   változatlanul a [Phase 3 normalizálót](../../supabase/functions/igdb/release-dates.ts)
   hívja, ellenőrzi a teljes halmazt és elvégzi a kontextusfüggő összevetést.
   Ez a lépés a zárolt tranzakción belül van, nincs második algoritmus.
5. A revízióval védett baseline és az eseményköteg együtt commitolódik.
   Az INSERT RETURNING 1 elegendő a darabszám ellenőrzéséhez, nem kell
   eseményolvasási jogosultság. A stabil eseménykulcs és a revízió szerinti
   sorrend marad. A közvetlen eredmény csak állapot, revízió és egyeztetési
   jelző, illetve engedélyezett hibakód és újrapróbálhatóság. A nyers válasz,
   SQL, stack és driverüzenet nem kerül a visszatérési értékbe vagy naplóba.

## Adatbázis- és jogosultsági határ

A [0020 migráció](../../supabase/migrations/202612230020_oracle_writer.sql)
a 0018 és 0019 után következő 21. helyi migráció. Egy tranzakcióban új
szerepkört, ACL-eket és négy RLS-szabályt hoz létre, nincs adatátírás,
táblacsere vagy RPC. Egy már létező név esetén nem vesz át ismeretlen
jogosultságokat: 42710, rollback, kézi felülvizsgálat. A korábbi migrációk
változatlanok. A 0019 sorrendtesztje az új utódot is ellenőrzi.

| Identitás                                 | Engedély                                                                                                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PUBLIC, anon, authenticated, service_role | Nem kapnak séma-, tábla-, függvény- vagy szerepkörjogot. A BYPASSRLS nem helyettesít ACL-t.                                                                                                 |
| vault_oracle_writer                       | NOLOGIN, NOINHERIT, NOBYPASSRLS, nem admin, nincs tagja. USAGE, validátor EXECUTE, a hatókörön belüli baseline SELECT és INSERT, UPDATE csak a revision, observed_ms és records oszlopokra. |
| Ugyanez a naplón                          | Csak INSERT, az aktuális játékhoz, revízióhoz és időhöz. Nincs SELECT, UPDATE, DELETE vagy TRUNCATE.                                                                                        |
| Tesztadminisztrátor                       | Kizárólag izolált inicializálás, szerepkörváltás, hibainjektálás, mérés és ellenőrzés. Az executor tulajdonosként is megtagadja a műveletet.                                                |

A tesztkapcsolat SET LOCAL ROLE útján szűkít. Az executor nem emel jogot:
current_user ellenőrzés és paraméterezett, tranzakcióra korlátozott
vault_oracle.game_id beállítás történik. Hiányzó hatókörben az RLS nem
mutat adatot. A beállítás önmagában nem hitelesítés: aki tetszőleges SQL-t
futtathat a szerepkörrel, maga is választhat játékot. Ezért a szerepkört
nem kapja kliens, általános Edge-folyamat vagy szolgáltatás. A szerepkör
nem tudja igazolni egy nyers provider-állítás valódiságát. Éles kapcsolati
identitás, jelszó, pooling és delegálás nincs kialakítva.

## Időkorlátok, hibák és újrapróbálás

| Határ                 | Helyi döntés                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider              | 2000 ms; megszakítási jel és külön időhatár akkor is, ha a forrás nem reagál. A megszakításkor érkező válasz sem fogadható el.                                                                    |
| PostgreSQL            | lock_timeout 750 ms, statement_timeout 3 s, transaction_timeout 8 s, csak az adott tranzakcióban. PostgreSQL 17+ szükséges.                                                                       |
| Hibás adatok          | invalid-request, invalid-response, incomplete, invalid-record, conflict, stale, time-conflict: nincs írás vagy automatikus ismétlés.                                                              |
| Átmeneti providerhiba | provider-timeout vagy provider-failed: új hívással próbálható, nincs belső provider-újrahívás.                                                                                                    |
| Commit előtt          | 40001, 40P01, 55P03, 57014, 25P04, 08003, 08006, 57P01, ECONNRESET: legfeljebb egy további teljes tranzakció ugyanazon másolt adatokkal. Kimenet: contention, database-timeout vagy disconnected. |
| Egyéb                 | forbidden vagy database-error. A határozott 23xxx, 42501 vagy P0001 commitelutasítás nem elveszett nyugta és nem újrapróbálható automatikusan.                                                    |

A tranzakciós adapternek a teljes callbacket egy kapcsolaton kell tartania,
csak sikeres visszatérés után commitolhat, és hiba esetén rollbacket vagy
a hibás kapcsolat eldobását kell garantálnia. Nem indíthat tovább futó írást
egy korai Promise-elutasítás után. A DB-időkorlátok nem korlátozzák a
kapcsolat megszerzését vagy egy hálózaton elvesző választ. Ezekre majd a
valódi drivernek kell külön, megszakítással járó határidőt adnia. Egyszerű
JavaScript időverseny nem biztonságos az adatbázis-írás körül.

### Bizonytalan commit

A callback elkészülte után elvesző visszaigazolásnál nincs vak újraindítás.
Egy új tranzakció egészséges kapcsolaton, ugyanazon elsődleges adatbázison,
ugyanazon adatfolyamzár megszerzése után olvassa a teljes baseline-t.
Ez az ellenőrzés nem ír és nem kér új provideradatot.

| Bizonyíték                                                          | Eredmény                                                                                                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Azonos idő és a Phase 4 által azonosnak talált kanonikus halmaz     | committed, reconciled=true és az aktuális revízió. A logikai hatás bizonyított, nem egy konkrét fizikai kapcsolat személyazonossága. |
| Nincs baseline vagy régebbi az idő                                  | not-applied, commit-absent. Külön újrahívás engedhető ugyanazzal a rögzített bemenettel.                                             |
| Azonos idő, más halmaz                                              | not-applied, time-conflict. Ütközés, nem próbáljuk újra.                                                                             |
| Újabb baseline, sikertelen ellenőrzés vagy nem bizonyítható egyezés | review, commit-unknown. Nincs új írás.                                                                                               |

Az utolsó állapot nem bizonyít köztes revíziót, különösen eseménymentes
megfigyelésnél. Az eljárás folyamatos, előrehaladó állapotot feltételez,
nem alkalmas visszatekert vagy késleltetett replika ellenőrzésére. Restore
esetén a folyamatot le kell állítani és a függő kimeneteket külön egyeztetni.

## Tárolás és kapacitás

### Tényleges helyi mérés

Külön üres PostgreSQL 17.12 adatbázis, a privát séma struktúrájával.
A [mérési SQL](../../tests/database/release-capacity.sql) 1000 játékhoz 5–5,
nap pontosságú release-t állít elő. Két lépésben játékonként 5, majd
összesen 10 változást ír, váltakozó két dátummal. Ez ellenőrzött méretű
tömeges SQL-minta, **nem** a TypeScript író átviteli sebességének mérése.
Az író tesztjei külön futnak. A számok bájtban, pg_table_size,
pg_indexes_size és pg_total_relation_size alapján:

| Minta                  | Tábla indexek nélkül |   Indexek |  Összesen |
| ---------------------- | -------------------: | --------: | --------: |
| 1000 aktuális baseline |              778 240 |    49 152 |   827 392 |
| 5000 esemény           |            1 900 544 |   770 048 | 2 670 592 |
| 10 000 esemény         |            3 760 128 | 1 597 440 | 5 357 568 |

Az utolsó két tábla együtt 6 184 960 bájt (5,90 MiB; 1000 baseline és
10 000 esemény, az 5000-es köztes állapotot nem adjuk hozzá). A kerekített
átlagos pg_column_size: baseline 704, ebből records 648; esemény 358 bájt.
A második 5000 esemény 827 392 bájttal növelte az indexeket. A fizikai
foglalt hely nem számítható kizárólag a logikai sorhosszból.

ANALYZE után EXPLAIN (ANALYZE, BUFFERS) a mérési adatbázis tulajdonosával:
egy baseline lekérése a baselines_pkey használatával 1 sor, 6 megosztott
puffertalálat, 0 beolvasás. Egy játék legutóbbi legfeljebb 20 eseménye
az events_pkey használatával 10 sor, 9 találat, 0 beolvasás. Ez meleg
gyorsítótár, nem hideg lemez-, RLS- vagy hálózati késleltetés. Az alkalmazási
író nem olvashatja a naplót. A mérés nem tartalmaz WAL-t, régi sorverziókat,
egyéb VAULT-táblákat, biztonsági mentést vagy hálózati forgalmat.

### Becsült növekedés — nem szolgáltatói mérés

Nem ismert a valós eseménygyakoriság. A 10 ezres minta indexekkel
kb. 536 bájt/esemény, ebből kb. 160 bájt index; a jelenlegi fejállapot
kb. 827 bájt/játék. Az alábbi érzékenységi számítás 1000, változatlan
számú játékot, hasonló rekordméretet, üres kezdőnaplót és lineáris
növekedést feltételez. Az eseményszám nem azonos a lekérések számával.

| Feltételezett esemény/játék/év | Esemény/év | Napló növekedése/év | 3 éves teljes hely | Ebből index |
| -----------------------------: | ---------: | ------------------: | -----------------: | ----------: |
|                            0,5 |        500 |            0,26 MiB |           1,56 MiB |    0,28 MiB |
|                              2 |       2000 |            1,02 MiB |           3,85 MiB |    0,96 MiB |
|                             10 |     10 000 |            5,11 MiB |          16,12 MiB |    4,62 MiB |
|                             50 |     50 000 |           25,55 MiB |          77,43 MiB |   22,90 MiB |

A free-tier aktuális keretét és foglaltságát nem olvastuk le, távoli művelet
nem volt. **Nem állítjuk, hogy a minta belefér egy adott csomagba.** A tényleges
mozgástér a jóváhagyott adatbázislimit mínusz a többi adat és a biztonsági
tartalék. Például 32 MiB feltételezett ORACLE-keretből a 10 eseményes
forgatókönyv három évre kb. 50%-ot igényelne, az 50 eseményes meghaladná.
A 32 MiB példa, nem szolgáltatói kvóta. A változatlan megfigyelés is írhat
új baseline-verziót; szükséges a frissítési terhelés, autovacuum, indexek,
TOAST, kapcsolatszám, kérési és adatforgalmi keret külön ellenőrzése.

### Megőrzési javaslat, nem aktív szabály

- Tartsuk meg az aktuális teljes baseline-t és egyelőre a teljes naplót.
  Nincs TTL, törlés, archiváló folyamat vagy automatikus ritkítás.
- Később havi kézi méret- és növekedésvizsgálat. Javasolt jelzési pontok
  a jóváhagyott saját keret 70%-ánál (újratervezés) és 85%-ánál
  (új adatfolyamok felvételének felülvizsgálata, nem törlés).
- Két évnél régebbi események esetleges archiválásáról csak külön döntés
  után, ellenőrzött visszaállítás, sértetlenségvizsgálat és a deduplikációs
  kulcsok megőrzése mellett döntsünk. A ritka változás is lehet fontos.
- [Backup v1/v2/v3](../BACKUP_RESTORE.md) nem tartalmaz monitoringot.
  A privát séma konzisztens mentése külön egység. A NOLOGIN szerepkör
  klaszterszintű, a sémadump nem hozza létre. A natív próba ugyanazon
  eldobható klaszter új adatbázisába állított vissza, nem új klaszterbe.

## Tesztbizonyíték és biztonsági ellenőrzés

| Helyi kör                                                                                       | Eredmény                                                |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| [Új Phase 6 egység- és teljes adatutas tesztek](../../tests/database/release-execution.test.ts) | 43/43                                                   |
| Célzott Vitest, IGDB, monitoring, Backup, Steam, kézi push                                      | 11 fájl, 252/252                                        |
| Teljes Vitest                                                                                   | 23 fájl, 357/357                                        |
| [Natív PostgreSQL 17.12](../../tests/database/release-store.native.mjs)                         | 17/17, ebből 11 korábbi és 6 új próba                   |
| Külön natív kétkapcsolatos Backup/Steam izoláció                                                | 1/1, csak a mentési szakasz                             |
| Desktop Chromium                                                                                | 56/56                                                   |
| iPhone 13 profilú WebKit                                                                        | 55 siker, 1 tervezett Chromium-specifikus Core-kihagyás |
| TypeScript strict, ESLint, production build                                                     | Siker                                                   |
| git diff --check és célzott Prettier                                                            | Siker, 34 támogatott fájl; SQL külön ellenőrizve        |
| Teljes format:check                                                                             | Egyetlen korábbi eltérés: a változatlan Phase 1 audit   |

A részhalmazok nem összeadandók. A szintetikus életciklus a bemásolt
provider-adattól a tényleges adatbázis-lekérdezésig tart. A → B → A → B
három esemény, az ismétlések nem változtatják a revíziót. A teszt ellenőrzi
az üres halmazt, a TBD-t, a régió és platform szétválasztását, a hiányos
és hibás bizonyítékot, az időtúllépést, a hibából visszatérést és a határozott
commitkori elutasítást is. Az ACL- és RLS-próbákban a kliens nem írhatott,
nem vehette fel a szerepkört, az író pedig nem olvashatta vagy törölhette
az eseményeket. A PGlite tesztben a munkamenet-azonosság helyett lokális
szerepkör és pg_has_role ellenőrzés izolálja a próbákat; tényleges SET ROLE
megtagadás külön natív kapcsolatokban is igazolt.

A natív próbában valódi zárolási várakozás, szerveroldali tranzakciólejárat
és új kapcsolat ellenőrizte a visszagörgetést. A commit-nyugta elvesztését
a tesztadapter sikeres valódi COMMIT után szimulálta. A frissebb fej,
ellenőrizhetetlen kimenet és eltérő azonos idejű állapot tesztje PGlite-on
futott. A szerverhiba részletei nem jelentek meg az executor eredményében.
A production build vizsgálata nem talált íróazonosítót, DB-címet vagy
privilegizált kulcsra utaló mintát. A kliens JS- és CSS-hash egyezik a
böngészős futás kiindulási buildjével.

Ismétlés az integrációs gyökérből, kizárólag helyi fixture-ökkel:

```sh
npm test -- tests/database/release-execution.test.ts --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000
npm test -- --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000
node --experimental-strip-types --test --test-reporter=spec tests/database/release-store.native.mjs
npm run typecheck
npm run lint
npm run build
npm run test:e2e -- --workers=1 --timeout=60000
```

A natív csomaghoz a [Phase 5 helyi előfeltételei](PHASE_5_DURABLE_MONITORING.md)
kellenek: már meglévő PostgreSQL 17.12-kép, helyi Unix socket, nincs pull,
hálózat vagy host-csatolás. A mérés nem hosted benchmark.

## Fennmaradó kockázatok és Phase 7 javaslat

Külön jóváhagyással izolált kapcsolati és helyreállítási próba javasolt.
Vizsgálandó a ténylegesen választott driver és pooler kapcsolatrögzítése,
a kapcsolatfelvétel határideje, a kapcsolat eldobása hiba után, a munkamenet
hatókörének ürítése, új klaszteres jogosultság-helyreállítás, illetve a
bizonytalan köztes revíziók tartós műveleti nyugtájának költsége. Külön
döntés kell a felhatalmazott szerveridentitásról, az adatmegőrzésről és
a tényleges free-tier keretről. A complete jelzés és a független kapcsolati
lista eredetét élő adapter előtt igazolni kell. Az IGDB-katalógus nem
Steam-premierbizonyíték.

Nincs CI-, hosted-, staging-, production- vagy fizikai iPhone-igazolás.
Nem indult providerhívás, ütemezés, automatikus monitoring vagy kézbesítés.
A Steam, kézi Web Push, archívum és kliens működésén nincs új változtatás.
Nincs commit, push, merge vagy deployment.
