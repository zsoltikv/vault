# ORACLE Phase 9 — Transaction pooler és deployment-architektúra

2026-12-23 · integration/oracle-release-intelligence ·
c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e

**Döntés:** egy elkülönített, véges munkamennyiségű Node-folyamat,
futáson belül újrahasznált, legfeljebb két közvetlen libpq kapcsolattal.
Később külön jóváhagyással rövid életű jobként indítható. Most csak a
szintetikus teszt indítja. Nincs ütemezés, szolgáltatás, providerhívás vagy
telepítés. **Külső transaction pooler: nem igazolt. Élesítés: nem engedélyezett.**

Indulás: a [Phase 8](PHASE_8_RUNTIME_OPERATIONAL_READINESS.md) szerinti ág,
HEAD, 18 módosított, 34 nem követett, 0 indexelt fájl. A 22 migráció egyezett
az előző lenyomatokkal. Az 52 induló fájl és a migrációk külön helyi SHA-256
listát kaptak. A Phase 9 a méréseket és a teszteket bővíti, az alkalmazás
írási útját, jogosultságait, timeoutjait és az adatmodellt nem változtatja meg.

## 1. Telepítési döntés

Azonos feltételezés minden modellnél: napi egy vagy négy teljes ellenőrzés
lehetősége, 50 000 külön adatfolyam, nem valós idejű feldolgozás. Nem ismert
az élő provider oldalszáma, sebességkorlátja, az elérhető host vagy a díjszabás.

| Szempont                  | Hosszú életű privát worker                                             | Véges, később ütemezhető folyamat                                                               | Alkalmazáson belül                                                                                  |
| ------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Üzemeltetés               | Felügyelő, életjel, leállítás, rotáció és frissítés folyamatosan       | Egy indítás, véges adag, kilépés. Átfedésgát és futási időkeret kell.                           | Pages-ben nem lehetséges. A meglévő Edge-be építéshez másik futtatási és driverhatár kellene.       |
| Erőforrás                 | Meleg pool, de két idle kapcsolat és folyamatok futások között is      | Indulási és TLS-költség adagonként, utána a két kapcsolat megszűnik                             | Példányonként többszöröződő kapcsolatok, közös CPU- és kéréskeret                                   |
| Megbízhatóság             | Kis indulási késés, de régi munkamenetek és memóriaszivárgás kockázata | Tiszta indulás és ismételt jogellenőrzés; futásmegszakításra fel kell készülni                  | Kérésmegszakítás vagy isolate-csere félbehagyhatja a feldolgozást                                   |
| Karbantartás              | Hosszú életű kapcsolatok ürítése és verzióváltás                       | Egy verziózott Node + natív csomag, cseréje két futás között                                    | Közös release-ciklus, nagyobb hatás a meglévő felhasználói funkciókra                               |
| Várható számítási költség | Dedikált hoston kb. 24 gépóra/nap, ha állandóan fut                    | Használatarányos hoston indítások × adagonkénti gépidő; fix díjas gépen nem feltétlenül olcsóbb | Már fizetett kapacitás mellett lehet kisebb, többletkérések és platformkorlátok mellett bizonytalan |
| Helyreállás               | Újraindítás előtt régi példány kizárása, poolürítés és egyeztetés      | Külön következő futás, tartós ellenőrzőpont és bizonytalan tételek egyeztetése szükséges        | Felhasználói kérés megismétlése nem biztonságos helyreállítási protokoll                            |

**Miért a véges folyamat?** A napi ritka futás nem indokol önmagában állandó
szervert. A folyamatonkénti két kapcsolat beleillik a próbált loginlimitbe,
a futás vége természetes kulcsrotációs és verzióváltási pont. A Pages kliens
és a meglévő Edge-funkciók nem kapnak új jogosultságot. Két egyidejű példány
már versenghet a két helyért. Az alkalmazáspool nem globális átfedésgát.

**Újraértékelési feltétel:** napi négyszeri teljes körhöz átlagosan legalább
50 000 / 21 600 = 2,315 játék/s, napi egyszerihez 0,579 játék/s kell.
20% időtartalékkal az ablak 4,8 vagy 19,2 óra, a cél rendre 2,894 és
0,724 játék/s. Ez számított küszöb, nem mért áteresztőképesség. Ha a host
rövidebb futást enged, ellenőrzőpontos részadagokra kell bontani. Ha a
providerkeret vagy a teljes futásidő így sem elegendő, kisebb hatókör,
ritkább ellenőrzés vagy felügyelt, hosszú életű worker vizsgálandó.
A worker önmagában nem oldja meg a providerkvótát. Konkrét havi díj és
free-tier megfelelés nem igazolt.

### Tervezett életciklus, nem aktív job

1. Egyetlen jóváhagyott indító, egyszerre legfeljebb egy futás. A későbbi
   indító tartósan azonosítsa az adagot, az ellenőrzőpontot és a félbeszakadt
   tételeket. Ne csak egy folyamatmemóriában tartott jelzőre támaszkodjon.
2. A teljes adatútra korlátozzuk a párhuzamosságot, már a provider előtt.
   Két feldolgozó fokozatosan vegyen fel munkát; ne küldjünk 50 000 Promise-t
   a négyelemű várólistára. A provider nem foglal DB-kapcsolatot. A köteg
   nem egy hosszú SQL-tranzakció: megfigyelésenként egy tranzakció.
3. Ne induljon új tétel, ha a hátralévő idő nem elég a kapcsolódáshoz,
   munkához, lehetséges ismétléshez, egyeztetéshez és leálláshoz. A 10 s
   kapcsolati határ nem a teljes feladat maximális ideje.
4. Normál leállás: felvétel leállítása, folyamatban lévő ígéretek megvárása,
   eredmények összesítése, végül stop. A stop kényszermegszakításra is képes,
   nem helyettesíti a kifuttatást. A tetszőleges, SQL-en kívül váró JS callbacket
   nem szakítja meg; a hívó felel annak befejezéséért.
5. Leállás, újraindítás vagy primarycsere után a kérdéses tételeket előbb
   az eredeti megfigyelésből, időből és nyugtából ellenőrizni kell.
   Hiányzó bizonyíték esetén review, nem automatikus újraírás. A receipt
   nem állítja vissza az eredeti providerbemenetet és nem feladatlista.
   Részletes [hibaeljárás](PHASE_8_RUNTIME_OPERATIONAL_READINESS.md#üzemeltetési-runbook).

## 2. A tényleges kapcsolati út és határok

[Node runtime](../../server/oracle/runtime.ts) → [natív worker](../../server/oracle/libpq.c)
→ közvetlen TLS/SCRAM PostgreSQL. [A tranzakciós adapter](../../supabase/functions/_shared/release-connection.ts)
kizárólagos munkamenetet használ. Minden új libpq kapcsolat saját gyermekfolyamat.
A Node eseményhurok közben nem vár blokkoló libpq-hívásban.

| Határ         | Érték és jelentés                                                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Foglalás      | 2 aktív, 4 FIFO várakozó. A 7. egyidejű igény azonnal capacity. A várakozó 750 ms után kiesik; az azonnali és lejárt igény hibakódja azonos.                                                                |
| Szerver       | A laborlogin CONNECTION LIMIT 2. Egy újabb runtime nem kap automatikusan két további kapcsolatot.                                                                                                           |
| Indítás       | libpq 2 s; az indulás és az identitásvizsgálat együttes védőhatára 2,5 s.                                                                                                                                   |
| Feldolgozás   | Provider 2 s, lock 750 ms, statement 3 s, transaction 8 s, foglalás utáni transport 10 s. Külön, részben egymásba ágyazott határok.                                                                         |
| Hibák         | Commit előtt a Phase 6 átmeneti hibáinál legfeljebb egy további tranzakció. A kapacitási és kapcsolódási hiba nem indít korlátlan retry-t. Bizonytalan commit után csak ellenőrzés.                         |
| Felszabadítás | Sikeres COMMIT és üres tranzakcióállapot után visszaadás, munkahibánál rollbackkísérlet és eldobás. Megszakításkor a worker lezárása és a kilépés megvárása. Idle lejáratot nem állít be az alkalmazáspool. |

A tesztlaborban a login NOINHERIT, a writer NOLOGIN. A séma- és tagságvizsgálat
az új fizikai kapcsolat elején történik. A jelenlegi kód nem egy általános
privilegizált SQL-szolgáltatás; csak megbízható belső SQL-hez használható.

### Külső transaction pooler: nyitott követelmény

Helyi parancsok, gyorsítótárak, Docker-képek és a használt PostgreSQL-kép
ellenőrzésekor nem volt elérhető használható Supavisor, PgBouncer, PgCat vagy
Odyssey. Nem történt telepítés vagy letöltés. A TCP byte-relé nem oszt át
tranzakciókat, a két közvetlen backend váltogatása sem valódi poolerteszt.

- A tranzakción belüli követelmények kedvezők: külön BEGIN–COMMIT, névtelen
  PQexecParams, SET LOCAL ROLE és GUC, tranzakciós advisory lock, külön zárolt
  olvasás, nincs tartós prepared statement vagy temp tábla az írási úton.
- **Lényeges korlát:** a kapcsolódáskori identitásvizsgálat külön utasítás.
  Transaction pooling mellett nem biztos, hogy ugyanaz a backend végzi,
  amelyik később a BEGIN-t. A tranzakciós current_user ellenőrzés nem igazolja
  önmagában a login eredetét. A dedikált backend-identitás és a szerephatárok
  igazolása vagy tranzakción belüli kiegészítő ellenőrzés szükséges. A jelenlegi
  runtime csak loopback célra, rögzített adatbázis- és loginnévvel működik.
- A kliens kapcsolatszáma és a pooler mögötti kapcsolatszám külön keret.
  A frontend bontása nem bizonyít backend-rollbacket. Az idle session és
  az új backend különböző állapotát ténylegesen ellenőrizni kell.
- Elfogadási próba: előzetesen jóváhagyott, helyben elérhető verziórögzített
  Supavisor, külön alternatívaként PgBouncer. Több frontend, kisebb backendpool,
  ellenőrzött TLS mindkét szakaszon. Bizonyított PID-váltás két tranzakció
  között ugyanazon frontend mellett, PID-azonosság a tranzakción belül.
  Minden backenden login, szerep, RLS és tiltott hozzáférések; újrahasználatkor
  üres scope, zár és prepared állapot. Kimerülés, várakozási idő, kliensvesztés,
  pooler- és DB-restart, eldobott commitválasz, újabb revízió, nyugta és
  szivárgásvizsgálat. Poolerenként külön eredmény kell.
- Addig a közvetlen út az elsődleges döntés, nem automatikus tartalék.
  Statement pooling kizárt. Ha a célszolgáltatás csak pooleren át érhető el,
  a telepítés addig blokkolt. Igazolt közvetlen út esetén külső pooler nem
  öncélú előfeltétel.

## 3. Natív driver: build és karbantarthatóság

A [buildszkript](../../tests/database/release-build.sh) a már helyben lévő
public.ecr.aws/supabase/postgres:17.12.0.009 képből veszi a fejléceket és
a libpq.so.5 fájlt. A tag önmagában nem megváltoztathatatlan azonosító.
A laborban mért képazonosító és SHA-256 lenyomatok:

```text
image ID    284152f16ba3f38a86092f53e7b9b7a42a32d01ef9f1f23d430413a1af3b22a5
libpq.so.5  1928cc31e6e1be744657b8716077b8cbfae47f0e13ba7d07d25d01cf1c9c3ef7
worker      50afe39290c5b24642980e3e7fb9f0db305db167e17343021b77bc71fbe1ca42
```

Linux x86-64, Node 22.23.1, PostgreSQL/libpq 17.12, GCC 13.3.0, C17,
-O2 -Wall -Wextra -Werror, glibc 2.39 és OpenSSL 3.0.13. Az ELF RUNPATH
$ORIGIN, közvetlenül libpq.so.5 és libc.so.6, közvetve a host OpenSSL 3,
libcrypto és Kerberos/GSS könyvtárai is szükségesek. A laborban új üres
buildkönyvtárban fordítva a meglévő worker és libpq is bájtra egyezett.
Ez azonos hoston végzett újrafordítás, nem más ABI vagy architektúra igazolása.

A külön folyamat nem kötődik Node addon ABI-hoz, de a keretezést és a platformot
nekünk kell karbantartanunk. Legfeljebb 8 paraméter, mezőnként 8 MiB,
egy eredményoszlop, egysoros szöveg vagy JSON. Nincs általános SQL-típuskezelés.
A blokkoló driverhívás idejére foglalt folyamat, memória és socket kell.
A fejlesztői, írható node_modules útvonal nem elfogadott éles csomagolás.

**Frissítési sorrend:** kijelölt felelős és támogatási ablak → Node, PG,
libpq, OpenSSL, libc és tranzitív függőségek javításainak ellenőrzése →
jóváhagyott, azonosított forrás és összeillő fejlécek → tiszta célplatformos
build, függőséglista, hash és ABI-ellenőrzés → hibás TLS, SCRAM, SQLSTATE,
protokoll, időkorlát, párhuzamosság és restore teszt → régi JSONB-nyugták
ellenőrzése új főverzióval → jóváhagyott, csak olvasható csomag. Csere két
futás között, előző azonosított bináris megtartása. Visszalépéskor írók
leállítása, bizonytalan műveletek egyeztetése, kompatibilis korábbi csomag;
nem adatbázis-visszatekerés. Más CPU, musl és Edge nincs igazolva.

## 4. Tárolás és megőrzés 50 000 játékra

### Mért bájtok, nem előrejelzés

A [Phase 8 nyugtamérés](../../tests/database/release-receipts.native.mjs)
ismétlése 150 000 csendes nyugtán ugyanazt a 15 204 352 táblabájtot és
8 126 464 indexbájtot adta. Az előrejelzéshez ez a minta az alap:
101,3623 bájt adat + 54,1764 bájt index = 155,5388 bájt/nyugta.
Az időpontot növelő változatlan megfigyelés is ír, az azonos újrajátszás nem.

A [külön helyreállítási mérés](../../tests/database/release-recovery.native.mjs)
egyetlen év pontosságú release-t tartalmaz játékonként, két változással,
az első játék egy csendes köztes revíziójának kivételével. A pg_table_size
a táblához tartozó járulékos helyet is tartalmazza; az indexet külön mértük.

| Objektum                      |     Sor | Tábla index nélkül (B) |                 Index (B) |  Együtt (B) |
| ----------------------------- | ------: | ---------------------: | ------------------------: | ----------: |
| Baseline                      |  50 000 |             28 614 656 |                 3 178 496 |  31 793 152 |
| Esemény                       |  99 999 |             36 962 304 |                13 869 056 |  50 831 360 |
| Nyugta                        | 150 000 |             15 212 544 |                 8 126 464 |  23 339 008 |
| Más adatbázishely, különbözet |       — |                      — |                         — |   7 935 667 |
| Teljes izolált DB             |       — |                      — | 25 174 016 a három táblán | 113 899 187 |

A két nyugtaminta táblamérete 8192 bájttal eltér; az előrejelzésben nem
adjuk őket össze. Az adatbázis maradéka nem a valódi VAULT-gyűjtemény
mérete. Nincs benne a szerver teljes WAL-ja, más adatbázis, mentés vagy replika.

### Becsült növekedés — GiB, nem szolgáltatói mérés

N = 50 000 × napi futás × 365 × év. Minden tétel új, elfogadott időpontot
kap. Az első két oszlopnyi nyugtahely alapja N × a Phase 8 mintamérete /
150 000 / 2³⁰. A nyugtaösszeg az adatot és az indexet már tartalmazza.
Az eseménygyakoriság **nem ismert**. Szemléltetésként 100 megfigyelésenként
átlagosan egy eseményt számolunk, a fenti 99 999 esemény külön tábla- és
indexátlagával. A baseline és a maradék együtt 39 728 819 bájt, a modellben
állandó 0,037 GiB. Az összeg kerekítés előtt készül.

| Napi kör |  Év | Nyugta (millió) | Nyugtaadat | Nyugtaindex | Nyugta együtt | Eseményadat (példa) | Eseményindex (példa) | Modell összesen, fix résszel |
| -------: | --: | --------------: | ---------: | ----------: | ------------: | ------------------: | -------------------: | ---------------------------: |
|        1 |   1 |           18,25 |      1,723 |       0,921 |         2,644 |               0,063 |                0,024 |                        2,767 |
|        1 |   3 |           54,75 |      5,168 |       2,762 |         7,931 |               0,188 |                0,071 |                        8,227 |
|        1 |   5 |           91,25 |      8,614 |       4,604 |        13,218 |               0,314 |                0,118 |                       13,687 |
|        4 |   1 |              73 |      6,891 |       3,683 |        10,575 |               0,251 |                0,094 |                       10,957 |
|        4 |   3 |             219 |     20,674 |      11,050 |        31,724 |               0,754 |                0,283 |                       32,797 |
|        4 |   5 |             365 |     34,456 |      18,416 |        52,873 |               1,256 |                0,471 |                       54,638 |

A példa nem felső korlát: egy megfigyelés több eseményt is okozhat.
Tízszeres eseménysűrűségnél mindkét eseményoszlop tízszeres, a nyugtaoszlopok
nem változnak. Az 50 000 játékos valós rekordhalmaz, az indexek töredezettsége,
a baseline sorverziói, TOAST, autovacuum, egyéb VAULT-adatok, átmeneti
karbantartási hely, WAL, replikák és mentések külön keretet igényelnek.
Ezeket nem becsültük nullának: a táblázat nem teljes üzemeltetési kvóta.

### Retention-döntés

1. **Ma:** nincs törlés, TTL, archiválás vagy ritkítás. Marad az aktuális
   teljes baseline, az eseménytörténet és minden nyugta. A nyugta hiánya
   nem lehet automatikus újraírási feltétel.
2. **Először a keletkezést korlátozzuk.** Méretkeret nélkül ne induljon
   50 ezres teljes kör. Napi egy kör a négyhez képest 75%-kal kevesebb
   új nyugtát jelent. Később csak jóváhagyott adatfolyamokra, indokolt
   gyakorisággal, a provider korlátaihoz is igazítva tervezzünk.
3. **Tervezési példa:** 90 nap online nyugtája 4,5 vagy 18 millió sor,
   kb. 0,652 vagy 2,607 GiB indexszel. Ez nem engedélyezett TTL.
   A tényleges minimum a leghosszabb újrapróbálási, kézi egyeztetési és
   restore/PITR-horizont maximuma, biztonsági ráhagyással. Minden függő
   művelet nyugtáját időkorlát nélkül védeni kell. Jelenleg nincs tartós
   függőművelet-leltár, így biztonságos törlési határ sem bizonyított.
4. **Csak külön jóváhagyással:** változtathatatlan, verziózott és ellenőrzőösszeggel
   védett archívum, forrás/játék/idő szerinti lookup, azonos hozzáférési
   határok és visszaállítási próba. Régi nyugta ellenőrzését az archívumból
   is igazolni kell. Az archívum elérhetetlensége review. Az aktív adatbázis
   csökkentése nem szünteti meg az archívum tárolási költségét.
5. **Kézi kapacitáskontroll:** a jóváhagyott saját kerethez viszonyítva
   rendszeresen mérjük a táblát, indexet, napi növekményt és restore-időt.
   70%-nál újratervezés, 85%-nál a bővítés megállítása javasolt; egyik sem
   automatikus törlési küszöb. Mentésekhez és újraindexeléshez külön tartalék kell.

## 5. Helyi tesztbizonyíték és ismétlés

A [runtime-tesztek](../../tests/database/release-runtime.native.mjs) négy
új esetet tartalmaznak. A teljes várólista két aktív foglalás mellett négy
tételt FIFO-sorrendben adott át ugyanannak a felszabaduló backendnek; az ötödik
várakozó nem futott. Leállításkor mind a négy várakozás megszűnt, a két foglalás
nem commitolt és az új felvétel tiltott maradt. Másik közvetlen PID-re kényszerített
tranzakcióval és friss runtime-mal a scope nem szivárgott, a korábbi csendes
nyugta igazolható maradt. A teszt utáni adminpróba ellenőrzi a nulla login-backendet
és nulla advisory lockot.

Két véges, egyenként 100 tételes futás ugyanabban a Node-folyamatban, külön
runtime-mal és friss workerpárokkal. A végleges mérésben az első két írás
527 ms, a további 98 írás 2485 ms; ismétléskor 353 és 1149 ms. Mindkét
futásban két üres munkamenet volt a végén, stop után nulla. Az újrajátszás
után továbbra is 100 baseline, 100 nyugta, 0 esemény. Nem tartalmaz Node
folyamatindítást, valós providert, schedulert vagy külső poolert. Egy másik
futás 768/4454 és 496/2516 ms értékeket adott. Nem SLA.

Az első, még 15 tesztes futásban 14 siker és egy zármegfigyelési hiba volt.
A szinkron adminlekérdezés blokkolhatta a TLS-relé eseményhurkát; az eredeti
próba ismétléskor átment. A végleges teszt a zártartó kapcsolaton aszinkron
kérdezi le a tényleges, általa blokkolt várakozót. A teszt megfigyelési
ablaka 3 s, nem a PostgreSQL lock_timeout változott. Nem hagytuk el a
zárbizonyítékot vagy a szerverkorlát ellenőrzését.

A helyi előfeltételeket a [Phase 8 ismétlési útmutató](PHASE_8_RUNTIME_OPERATIONAL_READINESS.md#ismétlés-és-bizonyíték)
tartalmazza. A buildet külön üres munkakönyvtárban is ellenőriztük a meglévő
forrásra mutató server könyvtárral; Gitbe csak forrás kerülhet.

```sh
bash tests/database/release-build.sh
node --experimental-strip-types --test --test-reporter=spec tests/database/release-runtime.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-store.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-receipts.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-recovery.native.mjs
npm test -- --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000
npm run lint
npm run build
npm run test:e2e -- --workers=2 --timeout=60000
npm run format:check
git diff --check
```

### Záró eredmények

| Helyi kör                | Eredmény                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Natív Node/libpq runtime | 16/16, ebből 4 új eset. Az aszinkron zárpróba külön 3/3 ismétlésben is sikerült, nem további három teszteset.                                      |
| Natív store és recovery  | 17/17 és 10/10. Az új klaszterbe töltés 22 865 ms, nem tartalmazza az initdb-t, dumpot és az utóellenőrzést.                                       |
| Nyugtamérés              | 1/1; 150 000 soros mintán az RLS-es kulcsos olvasás 0,182 ms, Index Scan.                                                                          |
| Backup/Steam             | Külön kétkapcsolatos izoláció 1/1, csak a [mentési szakasz](../../tests/database/backup-locks.sh) első 84 sora. Scheduler-szakaszt nem futtattunk. |
| Vitest                   | 25 fájl, 373/373; a Backup v1/v2/v3, migrációs, Steam és kézi push regressziók is benne vannak.                                                    |
| Playwright               | 2 worker, 111 siker: desktop Chromium 56/56, iPhone 13 profilú WebKit 55/56, 1 tervezett desktop Core-kihagyás.                                    |
| Build és ellenőrzés      | Natív C-fordítás, strict TypeScript, Vite production build, ESLint, célzott Prettier és git diff --check sikeres.                                  |
| Teljes format:check      | Egyetlen korábbi eltérés: [Phase 1 leltár](PHASE_1_INTEGRATION_AUDIT.md), változatlanul hagyva.                                                    |
| Külső pooler             | Nem futott: nincs helyi komponens. Nem számít sikernek.                                                                                            |

Nem volt CI-, hosted-, fizikai iPhone- vagy élő providerellenőrzés. A
klienscsomagban nem jelent meg ORACLE driver- vagy hitelesítőadat-minta.
Az induló fájlok közül két teszt és két dokumentum bővült, 48 bájtra
változatlan. Az új döntési dokumentummal 18 módosított és 35 nem követett
fájl, 0 indexelt változás. A HEAD és mind a 22 migráció változatlan.

## 6. Élesítési blokkolók és következő döntés

- Tulajdonosi jóváhagyás, kijelölt szerverhely, felelős, szolgáltatói és
  költségkeret. A jelenlegi kód csak szintetikus .test névre és loopbackre
  enged kapcsolódást. Nem éles konfiguráció.
- Védett, verziórögzített natív csomag, javítási és visszalépési rend,
  célplatformos teszt és CI. A helyi reprodukció nem ellátásilánc-garancia.
- Célhálózat, TLS, titoktár, rotáció, HBA vagy szolgáltatói megfelelője,
  tényleges login, ACL-ek, PUBLIC-jogok, RLS és szerverkapacitás ellenőrzése.
  Pooleres cél esetén mindkét TLS-szakasz és a 2. fejezet teljes tesztje kötelező.
- A későbbi indító globális átfedésgátja, részadagok és teljes futási keret,
  leállási türelmi idő, tartós ellenőrzőpont és bizonytalan tételek privát
  eredeti bemenete. A 100-as próba nem 50 000 valós providerlekérés.
- Provider-adatok eredete, független teljességi bizonyíték, kvóta és a valós
  eseménygyakoriság. A szolgáltatói ellenőrzés nincs engedélyezve.
- Jóváhagyott adatmegőrzés, teljes költség és helytartalék; mentési és
  helyreállítási célidő, elfogadható adatvesztési ablak, valódi failoverpróba,
  függő kimenetek egyeztetése, titokmentes diagnosztika és incidensfelelős.
  A helyi logikai primarycsere nem fizikai HA-teszt.
- A [hét éles kapu](PHASE_8_RUNTIME_OPERATIONAL_READINESS.md#aktiválási-kapuk)
  továbbra is zárt. Külön döntés kell a kézi feldolgozásról, automatizálásról
  és a kézbesítésről. Egyik sem következik az architektúra elfogadásából.

**Következő, még el nem kezdett fázis javaslata:** helyi, megszakítható és
folytatható véges adag próbája, azonos futás egyidejű második indításának
kizárásával. Elfogadás: félbeszakítás után egyező fej, nyugta és eseményszám,
bizonytalan tétel elkülönítése, nulla automatikus újraírás, zár- és
kapcsolatszivárgás nélkül. Ha a célplatform csak poolert támogat, elsőként
a tényleges helyi poolerpróba feltételeit kell biztosítani. Nincs automatikus
továbblépés vagy új függőség telepítésére szóló jóváhagyás.
