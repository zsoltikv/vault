# ORACLE Phase 8 — Runtime, pooler és üzemeltetés

2026-12-23 · integration/oracle-release-intelligence ·
c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e

Helyi, szintetikus ellenőrzés. A [Phase 7](PHASE_7_CONNECTION_RECOVERY.md)
utáni 18 módosított, 27 nem követett, 0 indexelt fájl és 22 migráció egyezett.
A 45 fájl és a 22 migráció külön induló SHA-256 listája helyben készült.
Nincs új migráció, szerepkör-telepítés, csomagletöltés vagy aktiválás.

## Döntés és hatókör

A Pages statikus kliens, nem tárolhat adatbázistitkot és nem futtat háttérmunkát.
A meglévő Supabase Deno Edge Functions HTTP-s provider- és RPC-határa nem
biztosít több kérésre lefoglalt adatbázis-kapcsolatot. Nem alakítottuk át
ezeket, és nem adtuk oda a monitoringjogot a meglévő szolgáltatásidentitásnak.

**Egyetlen megvalósított út: külön, nem publikus Node.js 22.23.1 folyamat
natív PostgreSQL 17.12 libpq driverrel.** Helyben a projekt Node-verziója
futtatja a már meglévő TypeScript végrehajtót. A folyamatot csak a teszt
állítja össze. Nem telepített szolgáltatás, nem futtatható változtatás nélkül
a meglévő Edge környezetben. A későbbi szerverhely, üzemeltető, költségkeret,
folyamatizoláció és felügyelt újraindítás egyelőre nyitott. Nincs új előfizetés.

| Alternatíva             | Előny                                                                                           | Miért nem ez a megvalósított út?                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| pg                      | Node-os kliens és pool, explicit lefoglalás, paraméterkötés                                     | Nincs helyi csomag vagy cache. A konkrét verzió hálózati megszakítása, hibás kliens eltávolítása, TLS-e nem mérhető offline.           |
| Postgres.js             | Tranzakciós callback, kiszolgálóoldali JS, lehetséges Edge-jelölt                               | Nincs helyi csomag vagy Deno. Külön igazolandó a driver életciklusa, előkészített utasítások és a kiválasztott pooler együttműködése.  |
| Supabase JS / PostgREST | Meglévő ellenőrzött HTTP-út                                                                     | Külön kérésekkel nem tartható meg a tranzakció. Új RPC vagy a motor áthelyezése más architektúra lenne.                                |
| Phase 7 psql            | Jó regressziós eszköz                                                                           | A metaparancsok, szöveges sorértelmezés és a fixture-kötés nem alkalmazásdriver.                                                       |
| Natív libpq             | Helyben lévő, tényleges PG-driver, SCRAM és verify-full; paraméterek szöveg-interpoláció nélkül | Kiválasztva. C fordítás, ABI, OpenSSL és gyermekfolyamatok karbantartási költsége. Korlátozott párhuzamossághoz, nem Edge-isolate-hoz. |

A választás a helyi készletre és mérésekre vonatkozik, nem friss külső
platformgaranciákra. Szerver nélküli futtatásnál a hidegindítás, a lefagyó
vagy megszűnő isolate, a teljes kérésidő és a példányszám szorzója külön
kockázat. Az aktív tranzakció nem hagyható a HTTP-válasz után futni.
A szolgáltatói időkeretet és a teljes retry + egyeztetési utat még össze kell mérni.

## A kapcsolati út

A [Node-adapter](../../server/oracle/runtime.ts) a [Phase 7 lease](../../supabase/functions/_shared/release-connection.ts)
szerződését szolgálja ki. A [natív munkafolyamat](../../server/oracle/libpq.c)
közvetlenül PQconnectdbParams és PQexecParams hívást használ. Nincs psql az
alkalmazási adatúton. A tesztadmin továbbra is psql-lel hozza létre és ellenőrzi
az eldobható klasztert. A fordító a már helyben lévő képből kivett fejléceket
és könyvtárat használja. A bináris és a könyvtár nem kerül Gitbe vagy Vite-ba.
Élesítéshez külön reprodukálható, ellenőrzött, nem írható bináriscsomag kell.

- Egy lefoglalt worker egy libpq kapcsolat. Hosszmezős, privát stdin-csatorna
  az értékekhez; nincs shell vagy connection string. A bridge egyoszlopos
  ORACLE-eredményekre készült. Megbízható belső SQL, nem általános SQL API.
- Induláskor hitelesítés, TLS és jogosultsági előellenőrzés. Ezután BEGIN,
  SET LOCAL ROLE, READ COMMITTED, helyi timeoutok és játékhatókör, tranzakciós
  advisory lock, FOR UPDATE, változatlan Phase 4–5 motor és tároló.
  A fej, nyugta és eseményköteg együtt commitolódik.
- A worker a COMMIT parancscímkét és az üres tranzakcióállapotot is ellenőrzi.
  Csak siker után kerül vissza. Hiba esetén rollbackkísérlet és eldobás.
  A megszakítás a folyamatot és a socketet zárja, a felszabadítás megvárja
  a folyamat végét. A szerveroldali takarítás nem feltétlenül azonnali.
- A [végrehajtó](../../supabase/functions/_shared/release-execution.ts) a korábbi
  átmeneti hibákra legfeljebb egyszer ismétel COMMIT előtt. Nem ismétel vakon
  commitkísérlet után. Az új adapter a [Database](../../supabase/functions/_shared/release-store.ts)
  szerződésben nem garantál folytonos primaryt. Ezért régebbi vagy hiányzó fej
  esetén az azonnali egyeztetés is review, nem commit-absent. A korábbi
  folyamatos elsődlegesre épülő labor eredménye változatlan. Az adaptert
  burkoló kód nem hagyhatja el az unverifiedPrimary jelzőt.
- A már meglévő metrikák: durationMs, stage, state, expired. Az eredmény
  engedélyezett hibakód és reconciled állapot. A driver szöveges hibája,
  paraméter, hitelesítő adat és stack nem része a diagnosztikának.
  A kapcsolódási hibák szándékosan összevontak; az okot elkülönített
  adminpróbával kell tisztázni, nem nyers hibanaplóval.

### Keretek és transaction pooling

| Határ                                                 |                           Érték |
| ----------------------------------------------------- | ------------------------------: |
| Aktív DB-munka / runtime                              |                               2 |
| További FIFO várakozók                                |                               4 |
| Várakozási idő                                        |                          750 ms |
| Login CONNECTION LIMIT                                |                               2 |
| libpq connect / worker indulás előellenőrzéssel       |                     2 s / 2,5 s |
| Provider / lock / statement / transaction / transport | 2 s / 750 ms / 3 s / 8 s / 10 s |

A régi határok nem változtak. A kapcsolati limit nem korlátozza az előtte
indított providerhívásokat. Később a teljes feladatsort is korlátozni kell.
A kapcsolatok egy folyamat élettartamáig használhatók újra; leállításkor
kötelező a stop. A helyi pool nem elosztott kvóta. Második példány is elérheti
a szerverkorlátot; külső poolernél külön frontend- és backendkeret kell.

**Supavisor és PgBouncer nem volt elérhető.** A loopback byte-relé nem pooler,
nem terminál TLS-t és nem oszt át tranzakciókat. Az alkalmazási pool
kimerülése, visszaadás, FIFO-várakozás, azonos backend tranzakción belül,
újrafelhasználás, TCP-vesztés és DB-restart mérhető volt. Nem igazolt a
pooler restartja, backendváltása, várakozási sora vagy commitvesztése.
Nincs tranzakciók közötti SET, temp tábla, session lock vagy névvel tárolt
prepared statement. A driver névtelen paraméterkötése önmagában nem
bizonyít külső kompatibilitást.

Pótlás: helyi, verziórögzített Supavisor transaction mód (alternatívaként
külön megjelölt PgBouncer), két korlátozott backend, több kliens, mindkét
szakaszon ellenőrzött TLS és a tényleges delegálási modell. Ismétlendő a
teljes runtime-csomag kényszerített backendcserével, tranzakción belüli
PID-azonossággal, szerep/GUC ürüléssel, RLS-sel, zárral, sorbeteléssel,
pooler- és DB-restarttal, megszakítással és elvesző COMMIT-válasszal.
Ha a pooler más session_user-t ad vagy nem támogatja a kötést, ne lazítsuk
a vizsgálatot. Maradjon a közvetlen modell. Statement pooling kizárt.

## Identitás, TLS és konfiguráció

Az izolált tesztlogin oracle_runtime: LOGIN, NOINHERIT, NOSUPERUSER,
NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS, CONNECTION LIMIT 2.
Egyetlen tagság: vault_oracle_writer, SET igen, INHERIT és ADMIN nem.
Az író NOLOGIN marad. A helyi HBA csak a megadott adatbázisra és loginra
enged loopback hostssl + SCRAM kapcsolatot, az admin külön Unix socketet használ.
Az olvasási és szereppróbák mind a login, mind az író kontextusában futnak.
A gyűjtemény, Steam, privát push, export RPC, eseményolvasás, nyugtatörlés
és service_role felvétele tiltott. A teszt idegen tagság esetén még az első
írás előtt elutasítja a kapcsolatot.

Az előellenőrzés nem folyamatos jogfelügyelet. ACL-változáskor üríteni kell
a poolt. A célrendszerben külön ellenőrizendő a PUBLIC, CONNECT, TEMP,
függvény-EXECUTE, alapértelmezett ACL és a hálózati hozzáférés is.
A tranzakciós játékazonosító nem felhasználó-hitelesítés; az írót nem
kaphatja meg böngésző, általános Edge vagy tetszőleges SQL-t fogadó szolgáltatás.

Szintetikus szerveroldali példa, nem betölthető éles konfiguráció:

```ts
const config = {
  mode: "local-synthetic",
  hostname: "oracle.test",
  port: 5544,
  caFile: "/temporary/fixture/root.crt",
  password: generateEphemeralFixtureSecret(),
};
```

A konfiguráció explicit objektum, nem VITE-változó. Kötelező .test név,
1024–65535 port, abszolút CA-fájl, legalább 16 karakteres szintetikus jelszó.
Hiányzó vagy idegen mező, automatikus mód, TLS-felülírás vagy más cél tiltott.
A driver hostaddr értéke rögzítetten 127.0.0.1. Nincs DNS vagy production
fallback. A titok csak memóriában és a privát csatornán halad, nem argv-ban.
A teszt ideiglenes tanúsítványait és kulcsait a labor eltávolítja.

Későbbi környezet: ellenőrzött CA-lánc és SAN/hostname, verify-full,
minimum TLS 1.2, SCRAM, célhoz kötött egress, rotálható szerveroldali
titoktár. Pooler esetén mindkét TLS-szakasz külön vizsgálandó.
Hibás név, ismeretlen CA, lejárt tanúsítvány és hibás jelszó helyben
elutasítva. Nincs ellenőrzés nélküli vagy titkosítatlan visszaesés.

## Nyugták: tényleges mérés

A [mérés](../../tests/database/release-receipts.native.mjs) játékra vetítve
három csendes revíziót ír üres, teljes rekordhalmazzal. Nulla esemény.
Méretek bájtban, a tábla index nélkül. A harmadik revízió UPDATE és a benne
futó record_head trigger szerverideje az újonnan felvett játékokra vonatkozik.
A triggeridő az UPDATE része, nem hozzáadandó. Tulajdonosi tömeges írás,
majd egy korábbi nyugta lekérdezése az író RLS-hatókörében, meleg Index Scan.

|  Játék |  Nyugta |      Tábla |     Index | Frissített sor | UPDATE ms | Trigger ms | Keresés ms |
| -----: | ------: | ---------: | --------: | -------------: | --------: | ---------: | ---------: |
|  1 000 |   3 000 |    344 064 |   180 224 |          1 000 |    81,076 |     56,733 |      0,118 |
| 10 000 |  30 000 |  3 072 000 | 1 630 208 |          9 000 |   946,076 |    620,218 |      0,113 |
| 50 000 | 150 000 | 15 204 352 | 8 126 464 |         40 000 |  5052,005 |   3751,659 |      0,143 |

### Becsült nyugtahely indexszel, GiB

Játékszám × napi új megfigyelés × 365 × év × (23 330 816 / 150 000) / 2³⁰.
A legnagyobb mintán kb. 155,54 bájt/nyugta, ebből 54,18 index. Az azonos
időpontú újrajátszás nem új megfigyelés. A napi négy példa, nem ütemezés.

|  Játék | Napi |   1 év |   3 év |   5 év |
| -----: | ---: | -----: | -----: | -----: |
|  1 000 |    1 |  0,053 |  0,159 |  0,264 |
|  1 000 |    4 |  0,211 |  0,634 |  1,057 |
| 10 000 |    1 |  0,529 |  1,586 |  2,644 |
| 10 000 |    4 |  2,115 |  6,345 | 10,575 |
| 50 000 |    1 |  2,644 |  7,931 | 13,218 |
| 50 000 |    4 | 10,575 | 31,724 | 52,873 |

Lineáris érzékenységi számítás, nem kvóta vagy SLA. Nem tartalmaz egyéb
táblát, WAL-t, mentést, régi sorverziókat, hosszú történet indexfragmentációját
vagy nagy snapshotok hash-költségét. A napi négyes legnagyobb eset öt év
alatt 365 millió nyugta lenne; ilyen terhelést nem futtattunk.

Most teljes megőrzés. Első költségcsökkentési lehetőség a jóváhagyott
megfigyelési gyakoriság korlátozása. Később csak igazoltan visszakereshető,
integritásvédett archívum vagy bizonyított egyeztetési időablak jöhet szóba.
Függő művelethez vagy még visszaállítható mentéshez szükséges bizonyítékot
nem szabad törölni. Archívumhiány sosem bizonyít sikertelenséget.
Nincs TTL, ritkítás, archiválás vagy eseménymegőrzési változás.

## Üzemeltetési runbook

Ez eljárásterv, nem futó automatizmus. Minden hiba esetén először zárjuk
az érintett kaput. Az eredeti, változatlan megfigyelést és idejét csak
engedélyezett privát egyeztetési környezetben őrizzük meg, ne a naplóban.
Nincs tartós bemeneti várólista; ha az eredeti adat nem áll rendelkezésre,
egy új providerolvasás nem helyettesíti a bizonyítékot.

| Helyzet                            | Teendő és visszaengedési feltétel                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DB nem elérhető                    | Állítsuk le az új munkát. Ellenőrizzük a célazonosságot, elérhetőséget, hitelesítést és a szerverkorlátot. Friss, csak olvasó próba után egyeztessünk. Ne indítsunk retry-hurkot.                                                                                                                                                                                            |
| Pooler nem elérhető                | Állítsuk le a felvételt, zárjuk le a foglalásokat. Ellenőrizzük a két TLS-szakaszt, várakozási sort és backendkeretet. Nincs automatikus közvetlen kerülőút. Újraindítás után teljes izolációs próba kell.                                                                                                                                                                   |
| Hibás hitelesítés vagy jogosultság | Tiltsuk a login használatát. Ellenőrizzük a titok verzióját, HBA-t, tagságot, role attribútumokat és ACL-eket. Ne használjunk admin- vagy service_role helyettesítést.                                                                                                                                                                                                       |
| Lejárt vagy hibás TLS              | Kapcsolatok lezárása. Óra, SAN, név, lánc és lejárat ellenőrzése. Javított tanúsítvány, jó és rossz CA-val végzett ellenpróba, majd friss kapcsolat.                                                                                                                                                                                                                         |
| Kapcsolatkeret betelt              | Új feladatok szüneteltetése. Vizsgáljuk az aktív, várakozó és idle-in-transaction munkameneteket, a több példányt és a visszaadásokat. Csak saját elárvult munkamenet zárható le azonosítás után. Ne emeljük vakon a keretet.                                                                                                                                                |
| Ismétlődő timeout                  | Állítsuk meg az érintett adatfolyamot. Vizsgáljuk a blokkoló tranzakciót, tervet, indexeket és a callback időtartamát. A határok módosítása előtt reprodukció és mérés kell.                                                                                                                                                                                                 |
| Bizonytalan commit                 | Azonos játékra ne küldjünk újabb írást. Friss kapcsolaton, azonos zárral verifyReleaseCommit az eredeti bemenetre. Azonos fej vagy egyező korábbi nyugta pozitív bizonyíték. Eltérő azonos idejű fej konfliktus. Egyébként review, kézi vizsgálat.                                                                                                                           |
| DB újraindítása                    | Régi poolt lezárni. Új hitelesített kapcsolat, elsődleges és szerepek ellenőrzése, nyitott munkák egyeztetése, majd egy szintetikus próba.                                                                                                                                                                                                                                   |
| Primary csere                      | Kerítsük el a régi írót és zárjuk le a régi kapcsolatokat. Bizonyítsuk az új cél azonosságát és írhatóságát, ellenőrizzük a folytonossági pontot. Ne olvassunk késleltetett replikáról. A következő bekezdés szerinti egyeztetés kötelező.                                                                                                                                   |
| Restore                            | Állítsuk le az írókat, hozzuk létre az ellenőrzött NOLOGIN szerepet üres klaszterben. Egy konzisztens privát dumpból egy tranzakcióban állítsuk vissza a három táblát. Ellenőrizzük a [Phase 7](PHASE_7_CONNECTION_RECOVERY.md) szerinti sémát, ACL-t, RLS-t, rendezett lenyomatokat, trigger meglétét, majd külön telepítsük a szűk logint. Nem felhasználói Backup import. |
| Fej és nyugta eltérése             | Vizsgáljuk a forrás, játék, idő, revízió, kanonikus lenyomat és eseménysorrend egyezését. A 0021 előtti állapothoz nyugta hiányozhat. Ne gyártsunk visszamenőleges nyugtát, ne módosítsuk a naplót.                                                                                                                                                                          |
| Titokrotáció                       | Új felvétel leállítása, folyamatban lévő munka kifuttatása, pool bezárása. Titokcsere védett admincsatornán, titoktár verzióváltása. Új kapcsolaton régi jelszó elutasítása és új jelszó elfogadása, valamint jogosultságteszt.                                                                                                                                              |
| Biztonságos leállítás              | Tiltsuk a feladatfelvételt és a kézbesítést. Várjuk meg a futó tranzakciókat, majd stop. Kényszerleállítás esetén a stop megszakítja az aktív workereket is; a commitkísérleteket jelöljük bizonytalannak. Ellenőrizzük a backendek és zárak megszűnését.                                                                                                                    |
| Kontrollált újraindítás            | Új runtime, üres pool, érvényes konfiguráció, TLS, jogteszt, egyeztetés, egy jóváhagyott kontrollált próba. A korábbi automatizálás és kézbesítés nem állhat vissza magától.                                                                                                                                                                                                 |

A restore próbában a mentés a harmadik revíziónál készült, a régi elsődleges
ezután még nyugtázta a negyediket. A másik klaszterre irányított új runtime
a csendes másodikat igazolta, a negyedikre review eredményt adott, és
a fej a harmadik maradt. **A hiány a célon nem bizonyít abortot a forráson.**
Az újabb fej sem bizonyítja önmagában a köztes állapotot. Eltérő idősík,
hiányzó nyugta, ismeretlen replikációs rés vagy elveszett bemenet esetén
nincs automatikus újraírás. A próba logikai célcsere, nem fizikai HA-promóció.

## Aktiválási kapuk

Mind a hét éles kapu zárt. Az előfeltétel teljesülése nem kapcsolja be a
következőt. A táblázat döntési feltételeket ír le, nem új kapcsolófelületet.

| Kapu                      | Külön igazolandó feltétel                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1. Runtime                | Engedélyezett host, verziózott és ellenőrzött bináris, erőforráskeret, izoláció és leállítás.          |
| 2. Adatbázis              | Ellenőrzött végpont, TLS, kapcsolati keret, megszakítás és a tényleges kapcsolati mód tesztje.         |
| 3. Jogosultság            | Szűk identitás, pozitív és negatív ACL/RLS próba, rotáció és visszavonás.                              |
| 4. Provider               | Forrás, kapcsolati lista, teljesség, adatminőség és kvóta igazolása.                                   |
| 5. Kézi feldolgozás       | Külön tulajdonosi jóváhagyás, rögzített hatókör, mentés, egyeztetés és visszaállási pont.              |
| 6. Automatikus monitoring | Külön engedély, költség- és megőrzési döntés, tartós hibakezelés, párhuzamossági keret, vészleállítás. |
| 7. Értesítés              | Külön engedély, címzett, deduplikáció, visszavonás és kézbesítési kontrollok.                          |

## Ismétlés és bizonyíték

Előfeltétel: meglévő Linux x86-64 Node 22.23.1, GCC, OpenSSL, helyi
Docker socket, a Phase 7 PostgreSQL 17.12 képe, már meglévő projektfüggőségek
és Playwright-böngészők. Nincs image pull vagy host mount. A teszt ideiglenes
helyi reléje kizárólag 127.0.0.1-en figyel, és csak az eldobható, hálózat
nélküli konténer saját PostgreSQL-jéhez továbbít bájtokat. Nem adminvégpont.

```sh
bash tests/database/release-build.sh
node --experimental-strip-types --test --test-reporter=spec tests/database/release-runtime.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-receipts.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-store.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-recovery.native.mjs
npm test -- --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000
npm run lint
npm run build
npm run test:e2e -- --workers=1 --timeout=60000
npm run format:check
git diff --check
```

- [Runtime](../../tests/database/release-runtime.native.mjs): 12/12.
  A COMMIT válaszánál a relé leállította a visszirányú továbbítást, másik
  kapcsolat igazolta a revíziót, újabb írás történt, majd a kapcsolat megszűnt.
  A nyugta alapján a köztes csendes siker azonosítható volt. A TLS-állapotot
  az admin ellenőrizte a tényleges backend PID-jén, nem adtunk statisztikai
  többletjogot az írónak.
- Nyugtamérés 1/1, Phase 5–7 natív regresszió 17/17 és recovery 10/10.
  A nagy klaszter visszatöltése ezúttal 18 902 ms. A kétkapcsolatos
  Backup/Steam izoláció külön 1/1, csak a mentési szakasz futott.
- Teljes Vitest 25 fájl, 373 siker, benne konfiguráció, migrációk,
  Backup v1/v2/v3, Steam és kézi push. Strict TypeScript, production build
  és ESLint sikeres. A klienscsomagban nem találtunk runtime-azonosítót
  vagy adatbázis-konfigurációt.

A következő döntés előfeltétele a ténylegesen támogatott szerverhely és
kapcsolati mód bizonyítása, a lokális poolerpróba, a teljes kapacitáskeret
és az adatmegőrzés jóváhagyása. CI, hosted működés, élő provider, fizikai
iPhone, valós HA és éles költség nem ellenőrzött. Nincs új publikus végpont.

Záróellenőrzés: desktop Chromium 56 siker, iPhone 13 profilú WebKit 55 siker
és egy tervezett Chromium-specifikus Core-kihagyás. Git diff --check és a
célzott Prettier sikeres. A teljes format:check egyetlen eltérése a változatlan
[Phase 1 leltár](PHASE_1_INTEGRATION_AUDIT.md). Mind a 22 korábbi migráció
SHA-256 lenyomata egyezik. A 45 induló fájlból 40 bájtra változatlan, két
szerződésfájl és három dokumentum bővült. Hét új fájl, záráskor 18 módosított,
34 nem követett, 0 indexelt, változatlan HEAD. Nincs commit vagy távoli művelet.
