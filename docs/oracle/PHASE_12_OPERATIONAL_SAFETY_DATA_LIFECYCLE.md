# ORACLE Phase 12 — Üzemeltetési biztonság és adatéletciklus

## Induló adatleltár és retention v1

A 0023 utáni privát séma hét táblája, a batch_catalog származtatott nézet,
a run_history sorszámgenerátora, az indexek, idegen kulcsok, RLS és triggerek
együtt alkotják a helyreállítási határt. A nézet nem önálló adattár.
Az alábbi szabályok mindegyikénél határozatlan megőrzés és **tiltott törlés**
érvényes. Kor, lezárás vagy sikeres másolás önmagában nem törlési jog.

| Adat                                        | Cél, függőség, életciklus                                          | Másolás és megőrzési indok                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| baselines                                   | Játékonként a legutóbbi elfogadott állapot, CAS és összehasonlítás | Élő fej, nem run-tulajdon. Csak teljes sémamentés; nélküle hibás lenne a következő esemény.            |
| receipts                                    | Forrás, játék, idő, revízió és snapshot hash, a fejhez kötve       | Közös commitbizonyíték későbbi fej mellett is. Nem választható le egy run alapján.                     |
| events                                      | Változások sorrendje, egyedi eseménykulcs, a fejhez kötve          | A deduplikáció és a történet része, nem vihető ki az élő adatútból.                                    |
| runs, aktív                                 | Tervezés, kész, futó, megszakadt és lezárásra váró munka           | A kurzor, fingerprint és foglalások a folytatáshoz kellenek; archiválás kizárt.                        |
| runs, lezárt                                | Stabil azonosító, fingerprint, számlálók, idő és eredmény          | Csak ellenőrzött teljes kapcsolatrendszerrel másolható, az eredeti az újraregisztrálás gátja.          |
| run_slots                                   | Sorszám, lenyomat, elvárt és tényleges batch-kulcs                 | A sorrend és tulajdon bizonyítéka, csak a teljes run részeként másolható.                              |
| batches és items                            | Legfeljebb 100 fagyasztott megfigyelés, kurzor, állapot            | Csak bizonyítottan hozzárendelt, kész adag másolható. Nincs nyers provider-válasz.                     |
| batches.history és run_history              | Pozíciók, döntési okok és időrend                                  | Csak a teljes lezárt csomaggal másolhatók; nélkülük elvész a megszakítások és a költség története.     |
| attempts, executions, retries és limitek    | A következő kísérlet engedélyezése                                 | Az eredetivel együtt tartósak, kizárólag archivált állapotképként másolhatók, nem nullázhatók.         |
| review, failed, orphan, hiányos terv        | Bizonytalan kimenet, kapcsolat vagy kimerült keret                 | Karantén vagy kézi vizsgálat. Nincs automatikus összerendelés, törlés vagy archiválás.                 |
| holder, lease_until és technikai metaadatok | Kizárás, lejárat, séma és jogosultsági határ                       | A futó foglalás nem archív tartalom. A jogosultságok és séma ellenőrzött helyreállítása külön feladat. |

A [0024 migráció](../../supabase/migrations/202612240024_oracle_lifecycle.sql)
további öt táblát ad hozzá. Az új táblákra is határozatlan megőrzés vonatkozik:

| Adat            | Cél és függőség                                                            | Életciklus                                                                                                 |
| --------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| capacity        | Globális bemeneti és másolati kvóta, felhasználás                          | Meglévő adagokból indul, új beszúráskor tranzakciósan nő. Nem menthető vissza a manifestektől függetlenül. |
| operator_log    | Személyhez, kérelemhez, tervhez és bizonyítékhoz kötött döntések           | Hozzáfűzés, nincs felülírás. A művelet eredményének és ismételhetőségének bizonyítéka.                     |
| archive_catalog | Csomagverzió, run UUID, darabszámok, méret, SHA-256 gyökér                 | Csak a részekkel együtt, függetlenül megtartott gyökérrel ellenőrizhető.                                   |
| archive_parts   | Külön sor az eredeti runhoz, helyekhez, batch-ekhez és naplóbejegyzésekhez | Másolás után is érintetlen marad a forrás. Egy runhoz egy v1 csomag.                                       |
| restored_parts  | Az ellenőrzött csomag újraépített, elkülönített sorai                      | Vizsgálati karantén; nem tölti vissza az élő kurzort, korlátokat vagy adatfolyamot.                        |

A két új nézet (operation_queue és lifecycle_source) lekérdezés, nem
további adattárolás. A privát séma jelenleg 12 táblát tartalmaz. Az archívum
operatív runbizonyíték, **nem** export a teljes történeti adatfolyamról.

## Tervezés és állapotvédelem

Az egyetlen engedélyezett retention policy jelenleg **retain-v1**. A
retention_plan stabil, read-only függvény; egy run vagy batch UUID-ra
ad pillanatképet. DB-idő, cél és állapot, ügytípus, számlálók, tényleges
kapcsolatokból számolt csomagdarabszámok, becsült másolási bájtok, függőségek
és kizárási ok szerepel benne. A retainedRecords az érintett csomagban
megmaradó eredeti sorok száma. Az archiveRecords ezek másolható részhalmaza,
az excludedRecords a másolásból kizárt rész. A megosztott fej-, esemény-
és nyugtaszám külön, globálisan látható; valamennyi megmarad. A számlálók
nem összeadandók. Másolással felszabadítható hely: **0 bájt**.

A terv SHA-256 lenyomatába az inspectedAt kivételével bekerül a teljes
döntési pillanatkép, benne a célcsomag, a batch-hash, a keretek, az utolsó
kapcsolódó sikeres döntés, illetve a rendezett fej-, nyugta- és eseményhash-ek.
Azonos tartalom és policy mellett azonos a tervkulcs; egy lease tényleges
lejárata megváltoztathatja az ügytípust. Az adatfolyam globális vizsgálata
konzervatív: másik játék változása is érvénytelenítheti a tervet. Egy
számláló vagy egy completed jelző nem jogosít másolásra.

A tervező ellenőrzi a pozíciók hézagmentességét, az elvárt UUID-kat,
a run-fingerprintet, a helyi és globális kurzorokat, az összes batch
teljességét, a befejezési naplót és kereteket. A JSONB kulcssorrendje
eltér a JavaScript sorrendjétől; a frozen_digest a rögzített Phase 10
sorrendben állítja elő az ellenőrző hash-t. A payload struktúráján kívüli
mezőket nem másoljuk át. A lease-holder soha nem része a csomagnak.

A fejhez tartozó legújabb nyugta hashének és idejének egyeznie kell.
A tervező jelzi a fej elé futó vagy azonos revíziójú többszörös nyugtát,
a nyugta nélküli eseményt és a hiányos eseménypozíciókat. A lezárt run
minden tételéhez ellenőrzi a forrás, játék és idő nyugtájának létezését.
Ezek szerkezeti ellenőrzések: önmagukban nem rekonstruálnak egy admin által
maradéktalanul eltüntetett régi eseménycsoportot. A régi, nyugta előtti
fej hiányos bizonyíték; nem gyártunk hozzá utólag elfogadást.

## Maintenance és archívum

A [runbook](ORACLE_OPERATIONS_RUNBOOK.md) tartalmazza a tényleges hívásokat.
A tervezés és végrehajtás külön művelet. A végrehajtó kizárólag előre
felsorolt parancsokat fogad, dinamikus SQL nincs. READ COMMITTED alatt
NOWAIT SHARE ROW EXCLUSIVE zárat kér az érintett élő és másolati táblákra.
Ütközéskor busy, nincs automatikus várakozási ciklus. Zár alatt újraszámol,
ellenőrzi a kérelmet, a jogosultságot és az előfeltételeket, majd a hatást
és a sikeres auditot egy tranzakcióban rögzíti. A hosszú ellenőrzés alatt
az új írók várhatnak vagy elérhetik a saját rövid timeoutjukat. **Kézi
karbantartási ablakban**, nyugalmi állapotban használandó.

Az oracle-archive-v1 csomagban minden levél SHA-256 bemenete a kategória,
az eredeti pozíció vagy naplósorszám és az adott JSONB rekord. UTF-8,
UTC, ISO időformátum, C szerinti kategóriasorrend és numerikus kulcssorrend.
A fix hosszú levéllenyomatok rendezett összefűzésének SHA-256 értéke,
a típusonkénti és teljes darabszámok, a törzs logikai hossza, a verzió
és a run ID együtt alkotják a gyökérrel védett manifestet. A csomag nem
egyetlen beágyazott tömb. A PostgreSQL JSONB szövegre épülő formátumot
más szerververzión külön igazolni kell. Az SHA-256 integritást mutat,
nem digitális aláírás; a jóváhagyott gyökér független megőrzése szükséges.

Az archívum létrehozása és a karanténba visszaállítás után a teljes
gyökér újraszámítása még commit előtt megtörténik. Sérüléskor a másolás
és a kapacitásfoglalás együtt gördül vissza. A quarantine-v1 visszaállítási
tervhez külsőleg megőrzött gyökér és üres cél kell. A visszaállított
soroknak kulcs, tartalom, kapcsolatok és darabszám szerint egyezniük kell.
Az izolált célból nincs automatikus átvezetés vagy újrajátszás. A teljes
rendszer mentése továbbra is egyetlen konzisztens, jogosultságokkal és
sorszámgenerátorokkal együtt visszaállított privát sémát igényel.

## Operátori döntések és jogosultság

1. **Felismerés:** operation_queue mutatja a run aktuális helyét, a sérült
   kapcsolatokat és az önálló adagokat. A nézet nem párosít rekordokat.
2. **Bizonyíték:** read-only terv, előző audit, DB-kurzor, nyugta, fej és
   események. A primary és a régi futtató ellenőrzése külön emberi feladat.
3. **Előkészítés:** a szándékhoz kötött indokkód, eredeti target, tervhash,
   kérelem UUID és független bizonyítékhivatkozás.
4. **Döntés:** az operátor külön meghívja az operate függvényt. Nincs
   implicit jóváhagyás, automatikus review-lezárás vagy workerindítás.
5. **Végrehajtás:** tranzakciós újraellenőrzés; azonos sikeres kérelem
   ismétlése nem ismétli meg a hatást. Ütköző kérelem vagy elavult terv
   elutasítás. A sikertelen üzleti ág altranzakciója visszagördül.
6. **Utóellenőrzés:** napló, új terv, keretek, szükség esetén újraszámolt
   csomaglenyomat. Elveszett COMMIT-nyugtánál először kizárólag olvasás.

| Döntés                     | Engedélyezett átmenet                                                                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| hold                       | Vizsgálat naplózva, üzleti állapot változatlan. Nem biztonsági leállítókapcsoló.                                                                                                                                                      |
| record-commit              | Már előrelépett, nyugtával igazolt prefix, nincs függő próba. Naplózás, nem új checkpoint.                                                                                                                                            |
| rollback                   | Első próbás commit-unknown → interrupted vagy kimerült globális keretnél failed. Az operátor igazolja a rollbacket és a primary folytonosságát; a DB külön ellenőrzi az azonos folyamzárat, pozíciót és az ütköző fej/nyugta hiányát. |
| resume-ready               | Igazolt megszakítás vagy külön megerősített rollback → naplózott folytathatóság. Nem ír üzleti adatot, a Phase 10/11 ellenőrzéseit nem helyettesíti.                                                                                  |
| archive / restore          | Ellenőrzött completed → másolat; érvényes csomag + üres karantén → elkülönített rekonstrukció.                                                                                                                                        |
| set-limit / set-copy-limit | Csak az engedélyezett tartományon és a felhasználáson belül, előre tervezett értékre. Nem retry-keret.                                                                                                                                |

A confirmBatchRollback régi writer-hívása a 0024 után nem jogosít fel
review-feloldásra. A státuszvédelem az adatbázisban van; a korábbi
coordinate_batch trigger továbbra is könyveli és korlátozza az átmenetet.
Ha a következő bizonytalan tételre van nyugta, de nincs bizonyított
kurzoremelés, nincs automatikus jóváhagyás vagy kézi kurzorugrás sem.
A Phase 7 zárolt egyeztetése marad az adatút bizonyítási mechanizmusa.
Vitás vagy helyreállított primary esetén marad a manuális kivizsgálás.

A vault_oracle_operator NOLOGIN szerep, nincs létrehozott éles login.
A rutin a PostgreSQL session_user alapján ellenőrzi a tagságot, elutasítja
a writert és a privilegizált bejelentkezést. A labor külön loginokat,
izolált helyi socketet és tesztadmin által szimulált session identityt
használ; ez nem éles hitelesítés. Nincs kliensoldali operátornév-paraméter.
A megbízható DB-szerep és a tényekért felelős ember közti határ fontos:
az UUID-hivatkozás formáját ellenőrizzük, a külső bizonyíték valódiságát
nem egy élő ticketing rendszer igazolja.

Az operator_log a kérés, szereplő, DB-idő, cél, művelet, tervhash,
indok, bizonyíték, előző és következő állapot és eredmény rögzítésére
szolgál. A writer csak az elutasítást naplózó kaput éri el. Az operátornak
nincs közvetlen írási joga. Az operátori és run-napló UPDATE, DELETE és
TRUNCATE ellen is védett, a batch előzményének régi előtagja nem írható
át a writerrel. Az alkalmazott request ID egyedi. Az elutasítás normál
eredményként tér vissza az audit commitolhatóságáért. A kapu elé sem jutó
ACL-hiba, hibás SQL, kapcsolatvesztés vagy kívülről visszagörgetett tranzakció
nem hoz létre önálló tartós naplósort; külön szerveroldali audit szükséges
az ilyen kísérletekhez. A sématulajdonos ellen nincs változtathatatlan külső
napló. Nem tárolunk szabad szöveges hibát, titkot vagy teljes API-választ.

## Kapacitás, memória és költség

A storage_report táblánként méri a pg_total_relation_size és pg_indexes_size
értékét, sémaszinten a táblák (TOAST-tal, indexekkel) és szekvenciák összegét.
Az indexadat nem adandó újra hozzá. A számlálások pontos pillanatképi
darabszámok, a fizikai foglaltság közben változhat. Az aktív, kész és review
runok, valamint a review batch-ek külön látszanak. A batch-manifest és
history JSONB-szöveghossz, a tervsorok pg_column_size értéke és a csomag
logikai bájtjai nem azonosak a lemezen elfoglalt hellyel. A jelentésben
az archiveCandidateUpperBytes felső becslés a még nem archivált lezárt
runok törzsére, nem jóváhagyás. A konkrét terv külön ellenőrzi a jogosultságot
a másolásra. A riport nem futtat VACUUM FULL-t, REINDEX-et vagy cleanupot.

| Tartós, globális limit                   | Alapérték | Állítható tartomány |
| ---------------------------------------- | --------: | ------------------: |
| Összes eredeti batch items JSONB-szövege |    64 MiB |           4–256 MiB |
| Archív és helyreállított törzsek együtt  |   128 MiB |           4–512 MiB |

A 4 MiB egyedi korlát változatlan. Az induló számláló a meglévő sorokat
sorzárolással védett migrációs ablakban számolja össze. Meglévő túllépés
esetén sem távolít el adatot. Csak a ténylegesen beszúrt batch fogyaszt,
az ütközés miatt kihagyott beszúrás nem. A globális feltételes növelés
egyetlen soron sorosít; nincs reset processz- vagy UUID-cserével. Az új
érték nem lehet kisebb a felhasználásnál. Ha betelik, az új beszúrás
visszagördül; a már tartós terv és a korábbi részek megmaradnak. Részleges
tervhez továbbra is szükséges az eredeti bemenet. Egy eleve túl nagy terv
nem biztos, hogy kiegészíthető: ne emelj automatikusan limitet, ne kezdj
új, alternatív azonosítójú feldolgozást.

**Szélső eset:** 500 × 4 194 304 = 2 097 152 000 bájt, azaz 2000 MiB
pusztán a JSONB-szövegre. Egy eredeti, egy másolat és egy karanténpéldány
6000 MiB logikai manifestet jelentene, **plusz** a run, slotok, előzmények,
fejek, nyugták, események, TOAST, indexek, táblalapok, WAL és mentések.
A teljes fizikai igényre nincs biztonságos egyetlen szorzó. A payload nem
indexkulcs; 500 slot mellett a kulcsszám azonos lehet, a TOAST indexei,
a változások és a megszakítások költsége külön nő. Az előzményeknek nincs
rögzített életciklus-végi darabszáma. A normál Phase 11 mérés ezért nem
vetíthető ki egyszerűen az extrém esetre.

Az eredeti hívó teljes listája memóriában marad, az objektumok és
szerializációs másolatok költsége a JSON-nál nagyobb lehet. A DB a csomagot
rekordonként tárolja; a digestképzés szeletre bontott, de a terv és a
riport szkennelést, rendezést, átmeneti memóriát vagy lemezre írást igényel.
A globális hash összefűzése 100 000 bizonyítéksornál már 6,4 millió ASCII
karakter plusz rendezési költség. Sok runnál lapozott vagy hierarchikus
hash-képzés kell; a PostgreSQL mezőméret-korlátját és az ideiglenes
területet nem oldja meg a manifestkvóta. A visszaállítás újraolvassa,
ellenőrzi és újraírja a csomagot. Normál recovery során a Phase 11 teljes
tervellenőrzése és a fennmaradó batch-ek feldolgozása szükséges.

A 2000 MiB-os adatállományt nem építettük fel: még a legmagasabb
engedélyezett globális korlátot is meghaladná. A külön natív próba
**3 864 500 bájt** JSONB-szövegű, 100 × 340 dátumsoros manifestet
tárolt 4 MiB globális keret mellett. PostgreSQL-újraindítás után az új
UUID-s következő adag nem fért be. A darabszám és a számláló nem változott.
Külön ellenőrzött limitmódosítás után ugyanaz az új adag bekerült. A
korábbi, 100 × 405 soros, JSONB-ként már 4 MiB fölötti eset elutasítása
is része maradt a Vitestnek. A másolati limit tesztje külön, szándékosan
telített számlálóval igazolta az elutasítást és az eredeti adatok megőrzését.
Nem állítjuk, hogy 128 MiB-nyi valódi archívumot hoztunk létre.

## Valódi processzmegszakítás és helyreállítás

A [natív lifecycle-csomag](../../tests/database/release-lifecycle.native.mjs)
a hálózat nélküli PostgreSQL-konténerben a tényleges psql kliensfolyamatot
állítja le SIGKILL-lel. A teszt ellenőrzi a 137-es kilépést és a backend
megszűnését. Az írási pontokat eldobható AFTER STATEMENT teszttriggerek,
az olvasási pontokat külön kapcsolaton tartott zárak teszik reprodukálhatóvá.
Ezek nem részei a migrációnak. A COMMIT utáni próbánál a COMMIT és egy
várakozó utasítás ugyanabban a kliensüzenetben szerepel. Másik kapcsolat
már látja az auditot, miközben a teljes kérés még nem tért vissza.
Ez nem a PostgreSQL szerver áramtalanítása és nem élő failover.

| SIGKILL pont                                | Ellenőrzött eredmény                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Tervkészítés közben, olvasási záron         | Nincs írás; új terv azonos lenyomattal.                                                    |
| Archív részek beszúrása közben              | Nincs részleges csomag vagy sikeres audit; igazolt abort után külön végrehajtás.           |
| Integritásellenőrzés közben, olvasási záron | A meglévő csomag megmarad, újraellenőrizhető.                                              |
| Maintenance COMMIT előtt                    | A csomag és a sikeres döntés együtt gördül vissza.                                         |
| COMMIT után, kliensvisszatérés előtt        | Egy sikeres döntés, egy ép archívum. Csak olvasásos egyeztetés, nincs második végrehajtás. |
| Review-átmenet írásakor                     | A korábbi review megmarad, nincs automatikus folytatás.                                    |
| Operátori audit beszúrásakor                | Az állapot és az audit együtt gördül vissza; nincs döntés napló nélkül.                    |
| Visszaállítási részek írásakor              | Nincs félkész rekonstrukció; a csomag ép, a külön helyreállítás igazolt.                   |

Mind a nyolc esetben összevetettük a tartós állapotot, a kurzort, az
execution- és retry-limiteket és fogyasztást, a nyugtákat és az egyedi
eseményeket. Az abortált műveletek újrahívása csak a tesztben önállóan
bizonyított backendkilépés és folytonos primary után történt. A jóváhagyott
művelet azonos requesttel nem duplikálódott. A review-tesztekben az
adatfolyamot nem archiváltuk; a várt másolatszám nulla. A kétkapcsolatos
versenyben először busy, majd stale-plan volt a második kérés eredménye.
A sikeres rollback melletti kimerült keret külön próbában failed maradt.

## Ismétlés

A [Phase 11](PHASE_11_MULTI_BATCH_ORCHESTRATION.md) offline PostgreSQL
és Node/libpq előfeltételei mellett, az integrációs gyökérből:

```sh
node --experimental-strip-types --test --test-reporter=spec tests/database/release-lifecycle.native.mjs
ORACLE_UPGRADE_SCALE=1 ORACLE_SCALE=1 node --experimental-strip-types --test --test-reporter=spec --test-name-pattern=scale: tests/database/release-runtime.native.mjs
```

A második parancs önállóan futtatandó. A Phase 11 adatútján, a 0023-as
állapotban hozza létre a teljes adatállományt, majd leállítja a futtatót,
és csak ezután telepíti a 0024-et ugyanazon a lokális, eldobható klaszteren.
Így a mérés valódi frissítést és a meglévő adatok életciklusát vizsgálja,
nem a triggerrel terhelt új import áteresztőképességét.

## Mért nagyadat-eredmények

Az [életciklus-mérés](../../tests/database/release-lifecycle-scale.mjs)
a Phase 11 szintetikus mintáját használta. A bemenettől a run lezárásáig
1 703 262 ms telt el (28 perc 23,3 s), benne a terv 26 664 ms, az első
batch utáni valódi SIGKILL és folytatás. Az első folytatott batch 2350 ms
alatt tért vissza. 25 000 játék két-két megfigyelése, 500 × 100 tétel,
50 000 nyugta, 25 000 esemény, 1003 run-naplósor, nulla retry és review.
Az 500 batch DB-átlaga 3318,7 ms, p50 2295,9, p95 8354,9, p99 9684,5 ms.
Más izolált tesztek ugyanazon a gépen futottak, ezért ez nem tiszta
sebesség-összehasonlítás, és nem provider-terhelési próba.

| Lépés                                                   | Eltelt idő | PostgreSQL backend VmHWM |
| ------------------------------------------------------- | ---------: | -----------------------: |
| 0024 frissítés a feltöltött sémán                       |     240 ms |                        — |
| Read-only storage riport                                |    1051 ms |                        — |
| Retention-tervezés                                      |    3883 ms |               69 212 KiB |
| Archiválás, ismételt validálás, audit, belső ellenőrzés |    4877 ms |               70 572 KiB |
| Külön SHA-256 integritásellenőrzés                      |     472 ms |                        — |
| Új adatbázis, sémamentés, csomagmentés és betöltés      |    1128 ms |                        — |
| Visszaállítási terv                                     |     480 ms |                        — |
| Karanténba visszaállítás                                |     935 ms |               34 244 KiB |
| Visszaállított csomag külön ellenőrzése                 |     487 ms |                        — |

A részidők a helyi konténer- és psql-hívásokat is tartalmazzák, nem pusztán
az SQL motoridejét. A Linux VmHWM egyetlen érintett backend csúcsa, nem
a klaszter összege. A szülő Node-processz maxRSS értéke 196 960 KiB
a teljes teszt során. A memóriaértékek nem adhatók össze csúcsterheléssé.

| Tárhely                                        |                   Bájt |
| ---------------------------------------------- | ---------------------: |
| Üres Phase 11 adatbázis                        |              9 418 419 |
| Import után, frissítés előtt                   |             42 915 507 |
| 0024 után, archiválás előtt                    |             43 136 691 |
| Archiválás után                                |             44 660 403 |
| Adatbázis tényleges növekedése archiváláskor   |             +1 523 712 |
| Privát séma archiválás után                    |             35 184 640 |
| Archívum két táblája indexekkel                |              1 523 712 |
| Operátori napló relációnövekedése (egy új sor) |                 32 768 |
| Archív rekordtörzsek logikai mérete            |             11 973 048 |
| Helyi adatmentés a két archívtábláról          |             12 071 796 |
| Eredeti batch-manifestek JSONB-szövege         |             11 450 000 |
| Tervsorok / batch-history                      |        70 500 / 97 885 |
| Nyugták összesen / ebből index                 |  8 167 424 / 3 063 808 |
| Események összesen / ebből index               | 12 107 776 / 2 752 512 |
| Run-history összesen / ebből index             |       229 376 / 98 304 |

A fizikai relációméret és az adatbázis különbsége eltérő mérés; nem
összeadandó. A csomag 1 run + 500 slot + 500 batch + 1003 naplósor =
**2004 rekord**. Az üres célban ellenőrzött 2004 rekonstruált rekord,
egy restore-audit, nulla élő run és nulla élő nyugta volt. A független
gyökér mindkét oldalon egyezett. Becsült és tényleges törlés: nulla.
Nem mértünk WAL-t, teljes klaszter-RSS-t vagy külső hálózati költséget.

## Ellenőrzések és élesítési hiányok

- Vitest 27 fájl, 404/404; benne 22 backup-teszt és az új archívum,
  keretek és audit változatlanságának ellenőrzése. A PGlite tesztben a
  szimulált session identityt még a tranzakció végén vissza kellett állítani.
- Natív PostgreSQL 17.12: lifecycle 19/19, runtime 31/31, store 17/17,
  Phase 7 recovery 10/10, receipt capacity 1/1; külön upgrade-scale 1/1.
  A korábbi 50 000 fejes Phase 7 restore 17 208 ms, nem azonos a
  karantén-visszaállítással. Backup/Steam kétkapcsolatos izoláció 1/1
  (csak a backup-locks.sh első 84 sora). A teljes 25 migrációs lánc és a
  hét korábbi táblát review állapottal együtt megőrző frissítés is lefutott.
- Playwright 111 siker, egy szándékosan desktophoz kötött WebKit-kihagyás.
  Strict TypeScript, ESLint és production build sikeres. A fejlesztés közben
  javítottuk az SQL paraméternév ütközését, a szintetikus esemény alakját,
  egy hibás tesztadat-módosítást és a migráció függvényhatárolóját.
  A célzott ismétlések nem kerültek kétszer a darabszámokba.

A helyi ellenőrzés nem igazol production identitást, külső bizonyítéktárat,
független auditot, éles primarycserét, hosztolt DB-t, valós providert,
CI-t vagy fizikai iPhone-t. Üzembe helyezés előtt szerepszétválasztás,
független bizonyíték- és gyökérmegőrzés, visszaállítási gyakorlat, adatköltség,
terhelés alatti zárolás, hosszú történetek és valódi adateloszlás vizsgálata
kell. Semmi nincs ütemezve vagy élesítve. Nincs automatikus törlés,
archiválás, megfigyelés vagy review-jóváhagyás.
