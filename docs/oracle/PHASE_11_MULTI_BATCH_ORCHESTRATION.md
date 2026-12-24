# ORACLE Phase 11 — Több batch tartós koordinációja

2026-12-24 · helyi integráció · integration/oracle-release-intelligence ·
c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e

Indulás: 18 módosított és 40 nem követett fájl, üres index. A Phase 10
a munkafában, nem külön commitban volt jelen. A 23 korábbi migrációhoz
induló SHA-256 lista készült. Kizárólag helyi PostgreSQL és szintetikus
megfigyelések. Nincs új függőség, publikus API, időzítés vagy aktiválás.

## Műveletek és invariánsok

A [koordinátor](../../server/oracle/run.ts) a [Phase 10](PHASE_10_RESILIENT_PROCESSING_RECOVERY.md)
adatútját használja. A megbízható szerver adja a kisbetűs, kötőjeles UUID-t,
a rendezett listát és opcionálisan a szűkebb kereteket. A sorrend jelentéssel
bír, a rendszer nem rendez át azonos játékhoz tartozó időpontokat.

1. **registerRun**: 1–50 000 tétel, egymást követő százas szeletek, csak az
   utolsó lehet rövidebb. A [batch modul](../../server/oracle/batch.ts)
   engedélylistája és validátora a forrást, játékot, időt, teljességet,
   hivatkozásokat és dátummezőket fagyasztja be. A tisztított, rögzített
   kulcssorrendű JSON UTF-8 SHA-256 lenyomata a szelet digestje. A run
   fingerprintje az oracle:v1: előtag és a sorrendben összefűzött, fix 64
   hex karakteres digestek SHA-256 értéke. Az azonosító, nullától induló
   pozíció és digest kettősponttal elválasztott hármasának hashéből az első
   128 bit a batch UUID. Ez belső kulcs, nem jogosultsági token.
2. A run és az összes elvárt pozíció **egy tranzakcióban** jön létre.
   Az egyes manifestek külön rövid tranzakciókban készülnek, az új batch
   és a tényleges kapcsolat együtt commitál. A tervező ismét ellenőrzi
   a digestet: a hívó utólagos mutációját nem fogadja el. Azonos run ID
   más bizonyítékkal vagy más kerettel konfliktus. Azonos fingerprint
   más UUID-val egyediségi hiba (23505), nem új keret.
3. **inspectRun**: a run sorzárában ellenőrzi az összes sorszámot, digestből
   számolt azonosítót, fingerprintet, kapcsolatot, batch-hosszt és kurzort.
   Az n-edik helyi kurzor a globális processed − 100n érték 0 és a helyi
   méret közé szorítva. Eltérésnél nincs automatikus számlálójavítás.
   A művelet nem puszta olvasás: auditáltan lezárhat teljes tervet vagy
   végrehajtást, illetve karanténba tehet. A riport minden pozícióról
   metaadatot ad, nem ad vissza manifestet vagy holder tokent.
4. **runSeries**: kifejezett indítás vagy folytatás. Kész pozíciót kihagy,
   a következőn a Phase 10 runBatch indul, a visszaolvasott bizonyítékot
   az első írási kísérlet előtt újra ellenőrzi. Az első nem sikeres batch
   megállítja a sort. A globális onProgress és a batch-idő callback csak
   diagnosztika. AbortSignal mellett az aktuális tranzakció befejezhető.
   Nincs háttérben futó retry, polling vagy párhuzamos feldolgozás.
5. **discoverRuns**: azonosító nélkül listázza az aktív pozíciókat,
   hiányzó helyeket, bizonyítatlan kapcsolatokat, részleges terveket,
   lejárt foglalásokat és a run nélküli, nem kész Phase 10 adagokat.
   Az unassigned nem tulajdonbizonyíték. Nincs automatikus párosítás,
   új UUID-val helyettesítés vagy lease-törlés.

## Adatmodell és tranzakciós határ

A [0023 migráció](../../supabase/migrations/202612240023_oracle_runs.sql)
csak a privát vault_oracle sémát bővíti. Az előző állományokat nem írja át.

| Objektum                    | Szerep                                                                                                                                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| runs                        | UUID, egyedi fingerprint, létrehozás és módosítás, állapot és ok, total, számított batch_count és remaining, processed, review_count, keretek és fogyasztás. A review a hátralévő részhalmaza, nem adandó újra hozzá. |
| run_slots                   | (run_id, position) elsődleges kulcs, digest, egyedi elvárt UUID, egyszer kitölthető azonos tényleges UUID idegen kulccsal. Nincs második teljes manifest.                                                             |
| run_history                 | Monoton sorszám, DB-idő, állapot, ok, kurzor és mindkét számláló állapot-, ok- vagy retryszám-váltáskor. Külön sorok, nem növekvő run JSON.                                                                           |
| batch_catalog               | Tulajdonosi security-barrier nézet kizárólag felderítési metaadatokra. A régi manifestek RLS-határa nem nyílt meg.                                                                                                    |
| coordinate_batch, audit_run | Rögzített üres search_path, triggerként használt, közvetlenül nem hívható függvények. A run zárolása és könyvelése a batch-módosítással közös tranzakcióban történik.                                                 |

A három új táblán RLS van. PUBLIC, anon, authenticated és service_role
nem kap hozzáférést. A NOLOGIN writer szerveroldali bizalmi határ, nem
tetszőleges ügyfél SQL-konzolja. A keretek, számlálók, azonosítók és audit
nem írhatók közvetlenül át ezzel a szereppel. A batch-re vonatkozó egyetlen
running részindex, 30 másodperces DB-lease, holder és kurzorfeltétel maradt.
Nincs második, a batch-ével versengő run-lease. Két adag között nincs
aktív tulajdonos; a következő foglalás ismét a DB-ben versenyez.

## Állapotgép és költségkeret

| Run         | Batch és teendő                                                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| planning    | Foglalt pozíciók; a hiányzó bemenetet ugyanazzal a teljes listával, UUID-val és limitekkel kell újraregisztrálni. Pusztán a digestből nem rekonstruálható. |
| ready       | Ellenőrzött teljes terv, minden adag pending.                                                                                                              |
| running     | Egyetlen foglalt batch. A próba előzetes tranzakciója növeli a számlálókat. A sikeres kurzor a fejjel, nyugtával és eseményekkel együtt lép.               |
| interrupted | Szabályos szünet vagy batch-boundary. Lejárt running lease olvasáskor szintén interrupted; az átvétel naplózza a lejáratot.                                |
| review      | Bizonytalan commit esetén az adott tétel, hibás tervnél a hátralévő rész zárolt. A későbbi batch sem előzhet.                                              |
| failed      | Tartós hiba, helyi vagy globális limit. Az újraindítás nem igazolja és nem nullázza.                                                                       |
| finalizing  | Az utolsó tétel commitált, a teljes terv és az összes kurzor ellenőrzése még hátravan.                                                                     |
| completed   | Az összes hely hiánytalan és kész. Ismételt futtatáskor nincs új írási kísérlet.                                                                           |

A run alapkerete total + 10 végrehajtás és 10 retry. Külön-külön csökkenthető
legalább egyre. Egy pozíció legfeljebb két írási próbát kap a teljes élettartama
alatt. A második egyszerre fogyaszt végrehajtást és retry-t. Nincs visszatérítés
rollback vagy processzhalál után. Az ellenőrző olvasás nem új írás. A legutolsó
kifizetett próba eredménye rendezhető; ha marad munka, a limit megállítja
a futást, batch-határon is. Az utolsó elem sikerénél nincs hátralévő munka.
Bizonytalanság elsőbbséget élvez a limittel szemben. Az azonos, blokkolt
aktuális manifest új önálló batch UUID-val sem indítható. Ez nem általános
kvóta más bemenetre, és nem véd rosszindulatú adatbázis-adminisztrátor ellen.

## Helyreállítási eljárás

1. Ellenőrizni kell a primary folytonosságát és a régi futtató megszűnését.
   Elérhetetlen adatbázisnál nincs színlelt siker; kapcsolat után először
   felderítés és állapotellenőrzés szükséges. Ha a run létrehozása nem
   commitált, az eredeti bemenettel idempotensen regisztrálható.
2. Azonosítók felderítése után ellenőrizni kell a pozíciókat és a naplót.
   A hiányos terv csak az eredeti bizonyítékkal egészíthető ki. A várható
   UUID alatt már létező, de nem igazolt kapcsolat review; ne vakon linkeljük.
3. A foglalás érvényessége alatt busy. Lejárat után a korábbi lefoglalt
   próbánál a [Phase 7](PHASE_7_CONNECTION_RECOVERY.md) zárolt ellenőrzése
   következik. Csak azonos fej vagy a pontos időhöz és tartalomhoz tartozó
   nyugta bizonyít sikert. Az előrelépett kurzort nem növeljük kétszer.
   Bizonyíték hiányában commit-unknown, nem újraírás.
4. Csak bizonyított rollback, változatlan primary, első próbás commit-unknown
   és egyező pozíció esetén alkalmazható a Phase 10 külön confirmBatchRollback
   művelete a folyamzár alatt. Ez nem indít munkát, nem nullázza a keretet.
   Más review-ra nincs automatikus feloldás. Visszaállított primaryn a
   mentésből hiányzó nyugta önmagában soha nem elegendő.
5. A hét privát tábláról egyetlen konzisztens sémamentés kell. A VAULT
   Backup v1–v3 nem run-mentés. A visszaállítási teszt összeveti a szünetelő
   run riportját, nem folytat munkát igazolatlan primaryn.

A tartós történet lapozható megbízható kapcsolaton, kötött paraméterekkel:

```sql
select seq, at, state, reason, processed, executions, retries
from vault_oracle.run_history
where run_id = $1 and seq > $2
order by seq limit 100;
```

## Valódi folyamatmegszakítás

A [natív TLS-csomag](../../tests/database/release-runtime.native.mjs)
és [gyermekfolyamata](../../tests/database/release-run-child.mjs) külön
Node-processzt használ. A szülő ellenőrzi a SIGKILL kilépési jelet, a régi
tranzakció megszűnését és a tényleges DB-számlálókat. Minden esetben 101
megfigyelés ugyanahhoz a szintetikus játékhoz, váltakozó évvel. Az aktív
lease-ek lejáratát csak a tesztadmin hozza előre, miután a busy ágat igazolta.

| SIGKILL helye                                    | Tartós prefix / próba | Folytatás                                                                                                                      | Ellenőrzés és hátralévő munka (ms) |
| ------------------------------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------: |
| Run létrehozásakor, az INSERT után, COMMIT előtt | 0 / 0                 | Nincs run, újraregisztrálás az eredeti bemenettel                                                                              |                               4618 |
| Második batch tervezése közben                   | 0 / 0                 | Egy kész kapcsolat, egy hiányzó manifest; felderítés, azonos terv kiegészítése                                                 |                               3745 |
| Batch-ek között                                  | 100 / 100             | Csak a második batch                                                                                                           |                                483 |
| Batch közepén                                    | 50 / 50               | Lejárat után a 51. elemtől                                                                                                     |                               2374 |
| A második checkpoint után, COMMIT előtt          | 1 / 2                 | Egy nyugta, nulla esemény; ismételt indítás is review. Csak az igazolt rollback külön megerősítése után egy retry              |                               4388 |
| Második COMMIT után, válasz előtt                | 2 / 2                 | A TLS-relé nem továbbítja a választ. A szülő külön kapcsolaton látja a 2-es kurzort, majd SIGKILL. A harmadik tétel következik |                               5115 |
| Run lezáró UPDATE-je után, COMMIT előtt          | 101 / 101             | finalizing, csak állapotellenőrzés és lezárás                                                                                  |                                528 |

A mért idők a megszakítás utáni ellenőrzéseket, adminisztratív tesztlépéseket
és a teljes hátralévő feldolgozást is tartalmazzák, nem failover-SLA-k.
Mind a hétszer 101 nyugta, 100 különböző eseményazonosító, 100 esemény,
két lezárt adag és nulla hátralévő tétel. Újabb indítás azonos riportot adott.
A COMMIT előtti eset 102 próbát használt, a többi 101-et. Az első fejlesztői
futásban a teszt az IPC üzenet mellett kapott üres handle-t hibásan értékelte;
az üzenet javított ellenőrzésével a válaszelvesztés és a lezárás külön, majd
a teljes natív sorozatban is sikerült.

## Keret, migráció és regresszió

- A [run-tesztek](../../tests/database/release-run.test.ts) ellenőrzik a
  Phase 10 frissítését, a bemenet és limitek kötését, az átugrás tiltását,
  a sérült tervet és az eltérő, de azonos méretű manifestet. Két külön
  batch-ben kiváltott hiba és köztes szünet után a 102 elemű run 101 sikernél
  állt le: 103 próba, 2 retry. Külön teszt a végrehajtási limit az adag
  belsejében, pontosan a határon és az első sikertelen próbánál.
- A natív backend megszüntetése után az egyetlen megengedett retry sikerült.
  Az ezt követő elem már nem indult: 3 próbából 2 nyugta és 1 esemény.
  Új runtime, ismételt regisztráció és másik UUID sem nullázta a keretet.
  A felderítés külön mutatja a hiányzó tervsort, a nem igazolt kapcsolatot
  és a nem hozzárendelt régi adagot. Utóbbi nem kap kitalált tulajdonost.
- 24 migráció üres adatbázison; külön natív frissítés a korábbi négy
  ORACLE-migráció után változatlan pending és interrupted sorokkal.
  A privát sémamentés visszaállítása, jogosultságok és a szünetelő run
  egyezése sikeres. A korábbi 23 SQL-fájl SHA-256 ellenőrzése egyezett.
- Vitest: 27 fájl, 404/404, ezen belül 13 run- és 18 batch-teszt, Backup
  v1/v2/v3, migrációk és Steam. Natív runtime: 31/31 (22 korábbi és 9 új);
  store 17/17; Phase 7 recovery 10/10 (külön 50 000 fejes restore 16 834 ms);
  receipt-kapacitás 1/1 (150 000 nyugta, korábbi séma). Kétkapcsolatos
  Backup/Steam izoláció 1/1, kizárólag a backup-locks.sh első 84 sora.
- Playwright: desktop Chromium 56 siker, iPhone 13 profilú WebKit 55 siker,
  egy szándékosan desktophoz kötött teszt kimaradt. Helyi fixture-ök,
  nem élő szolgáltatások vagy fizikai készülék.

## 50 000 megfigyelés — módszer

Az [opt-in scale teszt](../../tests/database/release-runtime.native.mjs)
külön, üres, hálózat nélküli PostgreSQL 17.12 konténerben, teljes migrációs
láncon, Node 22.23.1 + libpq, ellenőrzött TLS és a helyi bájtrelé használatával
fut. A mérés kezdetén a klaszter már él. Nincs előre beszúrt eredmény vagy
gyorsított adatút. 25 000 külön játék egy-egy 2027-es megfigyelését további
25 000, azonos játékokra vonatkozó, későbbi 2028-as megfigyelés követi.
Így a teszt az első fejek mellett valódi változásokat is gyakorol.
Nem 50 000 külön játék, nem valódi provider-terhelés.

Az óra az input elkészítésétől az utolsó riportig jár, benne a tervezés,
a gyermekfolyamat, a SIGKILL az első batch után és a szülő folytatása.
A szülő nem kap memóriabeli kurzort a gyermektől. Az adatbázisméret a
pg_database_size különbsége, nem tartalmazza a WAL-t és a mentéseket.
A maxRSS a szülő Node-processz csúcsa Linuxon, KiB-ban, nem a teljes gép,
a gyermek, a relé vagy a PostgreSQL együttes csúcsa. A táblaméretek az
indexeket is tartalmazzák, a külön indexadat nem adandó még egyszer hozzá.

### Első teljes mérés, párhuzamosan zajló regressziókkal

A korai változat még a külön manifest-újraellenőrzés, szigorúbb slot-policy,
önálló UUID-védelem és nagyméretű JSONB-előellenőrzés előtt indult.
A többi teszt más adatbázisokon, de ugyanazon a gépen futott. Az eredményt
nem hagytuk el a terhelés miatt. Teljes idő 1 628 793,9 ms, ebből tervezés
és bemenet 27 297,7 ms. Az első batch a gyermekindítással és leállással
2930,4 ms. A folytatás 499 batch-ének átlaga 3193,4 ms, p50 2238,5,
p95 7280,3 és p99 9395,4 ms. A DB auditideje szerint az első lezárás és
a következő foglalás között 213,19 ms, a következő lezárásig összesen
2231,16 ms telt el. A korai kliensoldali összegzés a későbbi batch-közi
időket is hozzáadta volna a recoveryhez; ezért itt a tartós időbélyegeket
használjuk, az ismétlésben közvetlenül az első új lezáráskor mérünk.
A szülő csúcsa 160 008 KiB; az adatbázis 9 418 419-ről 43 382 451 bájtra
nőtt (+33 964 032). 500 kész batch, 50 000 elfogadott elem, 50 000 nyugta,
25 000 esemény, 1003 run-naplósor, nulla retry és review.

### Végleges változat, külön futtatva

Új üres klaszter, ugyanaz a minta, a többi tesztcsomag nélkül. Az opt-in
labor biztonsági élettartama két óra, a többi laboré továbbra is 30 perc;
ez nem változtatott a feldolgozási limiteken. Mindkét mérés 30 percen belül
lefutott. A két idő közötti különbség nem bizonyít kódoptimalizálást.

| Mutató                                                               |                                  Eredmény |
| -------------------------------------------------------------------- | ----------------------------------------: |
| Teljes idő                                                           |           1 074 639,4 ms (17 perc 54,6 s) |
| Bemenet és terv                                                      |                               27 073,2 ms |
| Első batch, gyermekindítás és SIGKILL együtt                         |                                 2916,5 ms |
| Első lezárás → új foglalás, PostgreSQL-óra                           |                                 206,12 ms |
| Újraindítás mérésétől az első folytatott batch visszatéréséig        |                                 2187,9 ms |
| Mind az 500 batch, DB-foglalástól lezárásig: átlag / p50 / p95 / p99 |      2075,0 / 2115,7 / 2319,3 / 2576,1 ms |
| A szülő 499 runBatch hívása: átlag / p50 / p95 / p99                 |      2087,5 / 2127,8 / 2331,6 / 2658,0 ms |
| Szülő maxRSS                                                         |                               196 644 KiB |
| DB előtte / utána / növekmény                                        | 9 418 419 / 43 161 267 / +33 742 848 bájt |
| Feldolgozva / batch / végrehajtás                                    |                     50 000 / 500 / 50 000 |
| Nyugta / esemény / retry / review                                    |                   50 000 / 25 000 / 0 / 0 |
| Run-auditsorok / batch-history JSONB szövege                         |                        1003 / 97 899 bájt |

### Tárhely és korlátok

| Reláció     | Teljes bájt | Ebből index |
| ----------- | ----------: | ----------: |
| runs        |     122 880 |      32 768 |
| run_slots   |     245 760 |     122 880 |
| run_history |     229 376 |      98 304 |
| batches     |   7 053 312 |      57 344 |
| baselines   |   5 873 664 |     802 816 |
| receipts    |   8 167 424 |   3 063 808 |
| events      |  12 107 776 |   2 752 512 |

- Az 500 tervsor összesen 70 500 bájt pg_column_size szerint. A runban
  csak fix hosszú lenyomat van. A batch-ek JSONB szövege 11 450 000 bájt,
  maximum 22 900 bájt adagonként. Ez nem fizikai lemezméret. A tényleges
  méretet a tömörítés, TOAST, lapok, MVCC és vacuum is befolyásolja.
- A 4 MiB **batch-enkénti**, nem run-szintű korlát. 500 maximális szelet
  elméletileg 2000 MiB JSONB-szöveg is lehet, indexek és eredmények nélkül.
  Nem mértünk ilyen terhelést. A tervező a nagy szállítási JSON-t a DB-ben
  is megméri. Teszt: 100 × 405 dátumsor tömör JSON-ként még befért, de
  JSONB-szövegként nem; elutasítás a katalógus létrehozása előtt. A DB
  ellenőrző korlátja is megmarad. Nincs csonkítás vagy automatikus átvágás.
- A bemeneti listát a hívó memóriában tartja, a koordinátor szeleteket
  szerializál. A tervezés és ellenőrzés lineáris. Az aktuális batch UUID-ját
  egyedi index, a pozíciókat összetett kulcs, a történetet (run_id, seq)
  index szolgálja ki. A nyugták most kb. 163 bájt/nyugta teljes relációs
  költséget jelentettek. Ez nem általános kapacitásgarancia.
- Minden próbafoglalás és checkpoint ugyanazt a run-sort is módosítja.
  A soros működés és a sok hálózati forduló költsége valós. A felderítés
  a teljes katalógust átnézheti; az önálló UUID-k külön ellenőrzése a
  nem lezárt runok aktuális manifestjeit is összehasonlíthatja. Sok run
  vagy nagy manifest mellett külön mérés, lapozás és kapacitástervezés kell.
- A run-napló a váltásokkal és retry-kkal, a Phase 10 megmaradt batch-
  története a megszakításokkal is nő. Nincs új, korlátlan JSON-tömb,
  automatikus törlés, TTL vagy archiválás. Szükséges a megőrzési politika,
  WAL-, backup- és vacuum-mérés, illetve a tárhelykeret ellenőrzése.

## Ismétlés és élesítési hiányok

A [Phase 10 ellenőrző parancsai](PHASE_10_RESILIENT_PROCESSING_RECOVERY.md)
a teljes regresszióra érvényesek. A külön mérettesztet önállóan kell futtatni,
mert az üres labor teljes relációit méri:

```sh
ORACLE_SCALE=1 node --experimental-strip-types --test --test-reporter=spec \
  --test-name-pattern=scale: tests/database/release-runtime.native.mjs
```

Helyi bizonyíték, nem production readiness. A valódi provider, hosted
PostgreSQL, tranzakciós pooler, hálózati régiók, élő failover, kezelői
jogosultság és független audit, valós adateloszlás, fizikai iPhone és CI
nincs igazolva. Az audit nem manipulációbiztos a séma tulajdonosával
szemben. A rendszer nem helyettesíti a primary kerítését vagy a mentés
óta elfogadott eredmények külön egyeztetését. A [Phase 9 kapui](PHASE_9_POOLER_DEPLOYMENT_ARCHITECTURE.md)
zárva maradnak. Nem indult következő fázis.

## Helyi záróellenőrzés

Strict TypeScript, ESLint, production build és git diff --check sikeres.
Mind a 13 érintett Prettier-formátumú fájl megfelel, az új SQL-ben nincs
sorvégi whitespace. A teljes format:check egyetlen eltérése a változatlan
[Phase 1 leltár](PHASE_1_INTEGRATION_AUDIT.md); az induló SHA-256 egyezik.
A korábbi 58 munkafájl mind megmaradt, közülük 9 bővült vagy változott,
49 bájtra egyezik, 5 új fájl készült. Zárás: 18 módosított, 45 nem
követett, 0 indexelt fájl. Nincs commit, push, merge, deploy vagy külső
szolgáltatásaktiválás.
