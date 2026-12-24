# ORACLE Phase 7 — Kapcsolat, helyreállítás és végrehajtás

2026-12-23 · helyi integráció · integration/oracle-release-intelligence ·
c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e

A [Phase 6](PHASE_6_SECURE_EXECUTION.md) utáni állapot egyezett: 18 módosított,
21 nem követett, 0 indexelt fájl. A 39 fájlról és a 21 korábbi migrációról
induló ellenőrzőösszeg készült. A termékkód kliensoldalához nem kellett nyúlni.
Kizárólag helyi PostgreSQL 17.12, szintetikus rekordok és tesztidentitások.

## Driver és felelősségi határ

| Lehetőség                     | Tranzakció, szerep és RLS                                                                                   | Kapcsolat, költség és döntés                                                                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meglévő libpq a psql 17-en át | Valódi TCP, SCRAM, SQLSTATE, egy backend a teljes tranzakcióhoz, névtelen paraméterkötés, szerveroldali RLS | Kiválasztva a helyi Node 22 laborhoz. A kliensfolyamat megszakítható és újrafelhasználható. Folyamatonkénti költség, nincs beépített pool; nem Edge-telepítési megoldás.                                    |
| PGlite                        | A tranzakciók, migrációk és szerepkörszabályok tesztelhetők                                                 | Megmarad gyors regresszióra. Beágyazott motor, nem bizonyít TCP-t, hitelesítést, több fizikai kapcsolatot vagy valódi újraindítást.                                                                         |
| Supabase JS / PostgREST       | Kérésenkénti tranzakció és RLS; egymást követő kérésekhez nem rögzíthető ugyanaz a backend                  | HTTP-időkorlát nem bizonyít rollbacket. Új RPC vagy a motor áthelyezése nélkül alkalmatlan.                                                                                                                 |
| pg vagy Postgres.js           | Kizárólagosan lefoglalt klienssel lehetséges a tranzakció és a szerephatár                                  | Natív alkalmazáspool és kisebb folyamatköltség, de új függőség, eltérő megszakítási és előkészítési szabályok. A célruntime, TLS, timeout és hibás kapcsolat eldobása külön ellenőrzendő. Nem telepítettük. |

A [kapcsolati adapter](../../supabase/functions/_shared/release-connection.ts)
a meglévő Database szerződést valósítja meg. Csak a [helyi labor](../../tests/database/release-lab.mjs)
állítja össze. A szűk psql híd egyoszlopos eredményekre, ismert SQL-re és
korlátozott szintetikus értékekre készült, nem általános lekérdező vagy
éles bemeneti felület. Nincs új végpont, titok, háttérfolyamat vagy klienskód.

1. Az executor a tranzakció előtt olvassa és másolja a provider válaszát.
2. Kizárólagos kapcsolat, BEGIN, SET LOCAL ROLE. A labor átmeneti NOINHERIT
   loginja kizárólag SET joggal veheti fel az írót. A migráció nem ad tagságot.
   A szintetikus SCRAM-jelszó a konténerben keletkezik és ott marad.
3. A Phase 6 ellenőrzi a current_user értéket, tranzakcióra korlátozza a játékot
   és a limiteket. READ COMMITTED, tranzakciós advisory lock, majd külön FOR UPDATE.
   A Phase 4 a Phase 3 normalizálóval hasonlít össze. A Phase 5 revízióvédett
   fejírása, az új nyugta és az eseményköteg egy tranzakcióban marad.
4. Csak hibamentesen befejezett callback után COMMIT. Elnyelt SQL-hiba is
   érvényteleníti a munkát. A callbackből kilépve a kapott kezelő már nem használható.
   Munkahibánál rollbackkísérlet, minden hibánál eldobás. Csak nyugtázott,
   le nem járt kapcsolat kerül vissza. A labor egyhelyes, kizárólagos
   kapcsolattartókat használ, nem általános várósoros poolt.
5. Lejárt vagy megszakadt munkamenet nem folytathat írást. Az adapter nem
   versenyeztet egy tovább futó írást korai Promise-elutasítással: megszakítja
   a szállítást és megvárja a driver végét. A szerver a kapcsolatvesztést
   később észlelheti; az időkorlát és az azonos adatfolyamzár ezért is fontos.
   Megkezdett COMMIT-nál csak az egyeztetés dönthet.

### Transaction pooling

Az alkalmazási út nem igényel két tranzakció között session-állapotot.
Nincs ideiglenes tábla, LISTEN, session-lock, névvel tárolt prepared statement
vagy tartós SET. A szerep, a GUC-ok és a zár a tranzakcióval megszűnnek.
A labor folyamatvezérlése, adminpróbái és a korábbi méretmérés ideiglenes
objektumai nem részei ennek az útnak. A közvetlen kapcsolat újrahasználatánál
a szerep és a játékhatókör visszaállását külön lekérdezés igazolta.

**Külső pooler nincs igazolva.** Nem volt helyi PgBouncer/Supavisor.
A javasolt modell jelenleg közvetlen vagy sessionhöz rögzített kapcsolat.
Transaction pooling csak akkor elfogadható, ha a teljes BEGIN–COMMIT egy
backendre jut, a delegált szerep, a névtelen kötés és a hibás backend
eldobása ténylegesen működik, és az ellenőrzés ugyanazon elsődlegest látja.
Statement pooling nem megfelelő.

## Hibák, időkorlátok és diagnosztika

- Változatlan Phase 6: provider 2 s, lock 750 ms, statement 3 s, transaction 8 s.
  A natív régi teszt valódi zárolási lejáratot és 8 s-os tranzakciólejáratot is vizsgál.
- Új laborhatár: libpq connect 2 s egy loopback címre. Hibás SCRAM,
  visszautasított port és válasz nélküli TCP-kézfogás külön teszt. Nem DNS-mérés.
  A driver szerződése határolt foglalást követel; nincs várakozó alkalmazássor.
- Foglalás utáni védőhatár 10 s, hogy a 8 s-os szerverkorlát előbb érvényesüljön.
  Célzott hibainjektálás: 300 ms klienshatár, 200 ms statement és transaction,
  300 ms idle session. Ezek nem az executor beállításai. A teszt ellenőrzi
  a zárolások és a nyitott tranzakciók megszűnését.
- Újraindítás és idle lejárat után az elavult slot hibázik, eldobódik, majd
  új kapcsolaton folytatódik a munka. A fejírás utáni kliensleállítás
  teljes tranzakciót ismétel, nem egyetlen utasítást. A Phase 6 átmeneti
  hibáinál legfeljebb egy ismétlés történik az eredeti másolattal.
- COMMIT előtt leállított kliens és halasztott triggerben megszakított backend:
  a friss zárolt olvasás hiányt igazolt. Az elveszett válasz próbájában a
  szerver már COMMIT-ban várt; a TCP-klienst megállítottuk, másik kapcsolaton
  megvártuk az új revíziót, majd olvasás előtt megszüntettük a klienst.
  Az új kapcsolat írás nélkül igazolta a sikert.
- A helyi metrika kizárólag durationMs, stage, state és expired.
  A feldolgozási kód, retry és reconciled állapot az executor eredményéből
  és a próbák számából értékelhető. Nincs nyers driverhiba, SQL, paraméter,
  azonosító, hitelesítő adat vagy külső naplózás. A diagnosztikai callback
  hibája nem változtathatja meg a commit eredményét.

## Miért szükséges tartós nyugta?

Az [előzetesen lefuttatott ellenpélda](../../tests/database/release-store.test.ts)
azonos játékot 1→2→4, illetve 1→3→4 időpontban dolgozott fel. A köztes
érték változatlan volt, a 4. időpontban egy valódi változás történt.
A két teljes régi tábla tartalma azonos, pedig a 2. megfigyelés csak az
első sorozatban történt meg. Az eseménynapló olvasási jogának bővítése
sem segítene. A duplikált írás megelőzéséhez elég volt a régi modell,
a köztes siker pozitív bizonyításához nem.

A [0021 migráció](../../supabase/migrations/202612230021_oracle_receipts.sql)
egyetlen privát táblát ad hozzá. Kulcs: forrás, játék, megfigyelési idő.
Érték: revízió és a kanonikus JSONB szöveg UTF-8 SHA-256 lenyomata.
Az invoker trigger ugyanabban a tranzakcióban fut a fej tényleges írásakor.
Nincs külön második író, teljes snapshotmásolat, visszamenőleges kitöltés
vagy változás a régi ACL-eken. RLS mellett az író csak a kijelölt játék
nyugtáit láthatja, csak az aktuális fejhez illeszkedő nyugtát szúrhat be,
nem módosíthat vagy törölhet. A változásnapló továbbra sem olvasható.
Korábbi fej megtartása, eseményhiba miatti teljes rollback, ismételt
migráció elutasítása és ütközésmentes újrajátszás külön tesztelt.

Az [egyeztetés](../../supabase/functions/_shared/release-execution.ts)
azonos időnél továbbra is a teljes kanonikus állapotot ellenőrzi. Újabb
fejnél csak az eredeti időhöz és normalizált tartalomhoz tartozó, kisebb
revíziójú nyugta igazol sikert. Hiány, eltérő lenyomat vagy olvasási hiba:
review/commit-unknown. A szokásos késői írás továbbra is stale.
A külön verifyReleaseCommit csak olvas, a befagyasztott megfigyelést várja,
nem kér új provideradatot. Restore után egy hiányzó vagy régebbi fej sem
bizonyít abortot. Csak a folyamatos elsődlegesen végzett közvetlen belső
ellenőrzés jelenthet commit-absent eredményt. Egy nyugta a logikai hatást,
nem egy konkrét kliens személyét bizonyítja.

## Helyreállítás új klaszterben

1. Külön initdb, 0019–0021, privát séma; a normál natív regresszió emellett
   a teljes migrációs láncot futtatja. A forrásban valódi executorút, csendes
   revízió és változás, majd szintetikus terhelés. A tesztlogint eltávolítjuk.
2. Írások leállítása, mindhárom rendezett COPY-kimenet SHA-256 ellenőrzése,
   egyetlen pg_dump -n vault_oracle. Az adatfolyam memóriában marad.
3. Másik eldobható konténerben új initdb. Az üres célban az író hiányzik.
   A 0020 pontos CREATE ROLE utasítását futtatjuk, nem a teljes migrációt
   és nem globális szerepkördumpot. Ismeretlen meglévő szerepkört nem veszünk át.
4. Egyetlen tranzakciós, hibánál megálló psql restore, tulajdonosokkal és
   ACL-ekkel. A séma dumpja a véletlen restrict jelölők nélkül, a három
   ellenőrzőösszeg, a hat RLS-policy és a jogosultsági próbák egyeztek.
   Az író NOLOGIN, NOINHERIT, NOBYPASSRLS, nem admin, nincs tagsága.
   Anon, authenticated és service_role nem kap hozzáférést.
5. Ideiglenes tesztlogin, változatlan visszajátszás, köztes nyugta,
   hiányzó és jövőbeli bizonyíték, késői írás, majd új változás és ismétlés.
   Az eredmény 3. és 4. revíziójú esemény, négy nyugta. A tesztlogin
   eltávolítása után ismételt jogosultságvizsgálat. Nincs hosted restore.

## Mért helyi kapacitás

Egy teljes sikeres futás, nem becslés vagy production-modell. Egy év pontosságú
rekord/játék, három revízió. Az első játék köztes állapota csendes. A többi
tömeges SQL, nem provider- vagy executor-áteresztőképesség. Méretek bájtban.
Az index a három tábla indexeinek összege. A nyugta indexszel együtt értendő,
a teljes adatbázis része, nem hozzáadandó. WAL és mentés nincs benne.

|  Játék | Esemény |  Nyugta |      Index |   Teljes DB | Nyugtatábla | Fejolvasás ms | Esemény INSERT ms |
| -----: | ------: | ------: | ---------: | ----------: | ----------: | ------------: | ----------------: |
|  1 000 |   1 999 |   3 000 |    638 976 |  10 254 003 |     524 288 |         0,200 |             4,831 |
| 10 000 |  19 999 |  30 000 |  5 062 656 |  28 964 531 |   4 702 208 |         0,121 |             4,994 |
| 50 000 |  99 999 | 150 000 | 25 174 016 | 113 874 611 |  23 330 816 |         0,219 |             5,319 |

ANALYZE után egy-egy tulajdonosi EXPLAIN ANALYZE Execution Time:
kulcsos fejolvasás és egy visszagörgetett INSERT SELECT, nem percentilis,
nem commitidő. Két-két teljes fej+nyugta+esemény köteg kliensoldali ideje
a helyi folyamatindítással: 999 sor 450/429 ms, 9 000 sor 2327/2299 ms,
40 000 sor 11398/12033 ms. A nagy kötegek nem az egyjátékos, 8 s-os
executor tranzakciói. Négy párhuzamos kliens, 200 executortranzakció:
1764 ms. Egy mesterségesen tartott játékzár három igazolt várakozójának
zárhívása 270/273/275 ms. A teljes 50 ezres séma és adat visszatöltése
16 938 ms a kész, szereppel ellátott célba, initdb, dump és utóellenőrzés nélkül.
A mérések helyi párhuzamos tesztek mellett ingadozhatnak.

## Ellenőrzés és következő döntés

A végső megismétlésben azonos sorszámok és méretek mellett a fej/INSERT
időpárok 0,229/7,205, 0,204/4,843 és 0,343/7,839 ms voltak. A kötegek
549/553, 3342/3420 és 13694/13790 ms alatt futottak le. A 200 tranzakció
3610 ms, a három várakozás 360/362/375 ms, a visszatöltés 16 713 ms volt.
Két mérésből nem vezethető le SLA, szabad szolgáltatói kvóta vagy reprezentatív
eseménygyakoriság.

Helyi ismétlés a worktree gyökeréből, meglévő függőségekkel, böngészőkkel,
Node 22.23.1 és a Phase 6-ban használt, már helyben lévő képpel.
A natív tesztek csak helyi Docker socketet, --network none és --pull=never
módot használnak. A TCP-próba a konténer saját loopbackjén marad.

```sh
npm test -- --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000
node --experimental-strip-types --test --test-reporter=spec tests/database/release-store.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-recovery.native.mjs
npm run lint
npm run build
npm run test:e2e -- --workers=1 --timeout=60000
npm run format:check
git diff --check
```

A [kapcsolati egységteszt](../../tests/database/release-connection.test.ts),
az [executor](../../tests/database/release-execution.test.ts), a migrációk,
a Backup v1–v3, a Steam és a kézi push regressziói a teljes Vitest részei:
24 fájl, 363 siker. [Korábbi natív csomag](../../tests/database/release-store.native.mjs):
17 siker. [TCP és restore](../../tests/database/release-recovery.native.mjs):
10 siker. A [Backup/Steam kétkapcsolatos próba](../../tests/database/backup-locks.sh)
első, önálló mentési szakasza (1–84. sor) izolált képen külön sikeres;
a scheduler-szakaszt nem futtattuk. A mentésbe nyugta sem jut, és a
felhasználói restore nem módosítja a nyugtákat.

Következő, külön engedélyezendő lépés: a célfuttató és a szűk szerveridentitás
kiválasztása, valódi poolerrel driverhiba-, kapcsolatkeret-, TLS- és
visszaállítási teszt. A JSONB szövegre épülő lenyomatot főverzióváltásnál
újra kell ellenőrizni. A nyugta csendes megfigyelésnél is nő, ezért külön
kapacitás- és megőrzési döntés szükséges. Nincs automatikus törlés.
Restore vagy elsődlegesváltás idején az írókat le kell állítani; a mentés
utáni állapothoz önmagában a dump nem bizonyít semmit. A független providerlista
teljessége, éles terhelés, valódi iPhone, CI és hosted működés nem igazolt.
Nincs aktiválás, kézbesítés, távoli művelet vagy commit.

Záróellenőrzés: strict TypeScript, ESLint, production build és git diff --check
sikeres. Chromium 56/56; iPhone 13 profilú WebKit 55 siker, egy szándékosan
Chromiumra korlátozott Core-teszt kihagyva. A célzott Prettier sikeres.
A teljes format:check egyetlen eltérése a változatlan [Phase 1 leltár](PHASE_1_INTEGRATION_AUDIT.md).
A 21 korábbi migráció lenyomata egyezik. Záráskor 18 módosított,
27 nem követett, 0 indexelt fájl, változatlan HEAD.
