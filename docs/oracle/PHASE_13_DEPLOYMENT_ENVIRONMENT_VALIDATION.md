# ORACLE Phase 13 — Deployment environment validation

2026-12-24 · integration/oracle-release-intelligence ·
c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e

**Részleges helyi validáció.** A közvetlen kapcsolat, a fizikai PostgreSQL
folyamatokkal végzett hibainjektálás és az alkalmazásoldali szerződéspróbák
nem igazolnak külső transaction poolert, hosted működést vagy valódi HA-t.
A [Phase 12](PHASE_12_OPERATIONAL_SAFETY_DATA_LIFECYCLE.md) adatmodellje
marad; nincs új migráció vagy élesítési engedély.

## Labor és reprodukció

A [labor](../../tests/database/release-lab.mjs) eldobható PostgreSQL 17.12
klasztereket indít a már meglévő 17.12.0.009 képből, hálózat, publikált
port, host mount és image pull nélkül. A [TLS-teszt](../../tests/database/release-runtime.native.mjs)
szintetikus SCRAM loginhoz ideiglenes tanúsítványt és privát CA-t használ.
A Node 22.23.1 folyamat csak loopback címen fogad; a helyi bájtrelé a
konténerbe továbbítja a TLS-folyamot, nem oszt át tranzakciókat. A
[libpq-híd](../../server/oracle/libpq.c) verify-full és legalább TLS 1.2
mellett fut. Nincs valódi szolgáltatói adat, hosztolt cél vagy külső tároló.

Az integrációs gyökérből, a [Phase 8](PHASE_8_RUNTIME_OPERATIONAL_READINESS.md)
meglévő offline binárisával, külön futtatásokban:

```sh
node --experimental-strip-types --test --test-reporter=spec --test-name-pattern='environment: read-only preflight' tests/database/release-runtime.native.mjs
node --experimental-strip-types --test --test-reporter=spec --test-name-pattern='environment:' tests/database/release-runtime.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-principals.native.mjs
ORACLE_SCALE=1 node --experimental-strip-types --test --test-reporter=spec --test-name-pattern=scale: tests/database/release-runtime.native.mjs
```

A preflight tesztjének környezete szándékosan létrehoz és megszüntet
hibás konfigurációkat a saját eldobható adatbázisában. Az ellenőrző
függvény maga ezek egyikét sem módosítja. A scale parancsnál a Phase 12
upgrade-kapcsoló nincs beállítva: a 0024 már feldolgozáskor jelen van.

## PostgreSQL-kompatibilitási leltár

| Felület          | Tényleges viselkedés és kockázat                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kapcsolat        | Egy libpq worker egy fizikai kapcsolat. A Node foglalási sora nem PostgreSQL transaction pooler. Hibás vagy bizonytalan kapcsolat eldobandó.                                                                                                            |
| Tranzakció       | A [kapcsolati adapter](../../supabase/functions/_shared/release-connection.ts) a BEGIN-től a COMMIT/ROLLBACK végéig ugyanazt a lease-t tartja. COMMIT parancscímke és idle állapot ellenőrzött. Hibás tranzakció lenyelt hibával sem commitálható.      |
| Izoláció         | A store READ COMMITTED alatt külön utasításban veszi fel a folyamzárat, majd olvassa a friss képet. A 0024 operate is READ COMMITTED módot kíván. A preflight ettől elkülönített REPEATABLE READ READ ONLY vizsgálat.                                   |
| SET LOCAL        | A writer szerep, search_path, game/batch scope és időkorlát tranzakciós. Session SET nem használható ügyfélállapot továbbvitelére. A teszt szándékos szennyezése következő belépéskor elutasítást és kapcsolateldobást eredményez.                      |
| Identitás        | A handshake ellenőrzése pooling mellett más backenden futhatna. A post-BEGIN vizsgálat a tényleges session_user és current_user párost, tagságot, jogosultsági és tartóssági feltételeket vizsgálja még a callback előtt.                               |
| Operátor         | A döntéshez külön, azonosítható login kell. Megosztott forced-user backend nem bizonyít személyazonosságot. A szerep RESET-je önmagában nem elegendő.                                                                                                   |
| Prepared és temp | A PQexecParams névtelen, paraméterkötött utasításokat küld. Nincs ügyféloldali névvel tárolt prepared statement, ideiglenes tábla vagy tranzakciókon át hordozott kurzor. A store prepare callbackje beállítás, nem SQL PREPARE.                        |
| Zárak            | pg_advisory_xact_lock és pg_try_advisory_xact_lock, továbbá rövid sor- és táblazárak. Nincs session advisory lock. A PostgreSQL zár nem helyettesíti a tartós holder, lease_until és processed feltételeket.                                            |
| Fencing          | Egy running batch az egyedi részindex miatt, 30 s DB-lease, UUID és kurzor. A [Phase 10](PHASE_10_RESILIENT_PROCESSING_RECOVERY.md) és [Phase 11](PHASE_11_MULTI_BATCH_ORCHESTRATION.md) foglalásai, historyja és keretei maradnak az igazság forrásai. |

## Read-only preflight és folytonosság

A [preflight modul](../../server/oracle/preflight.ts) a [rögzített SQL-t](../../server/oracle/preflight.sql)
a helyi, megbízható adminisztratív olvasóval futtatja, nem a normál writer
jogosultságait bővíti. Az átadott függvény az izolált tesztlabor belső
függősége, nem általános SQL-végpont. Nincs kliensoldalról behelyettesített
SQL. A vizsgálat tranzakciója read-only és rollbackkel ér véget, a
próba-advisory lock csak a tranzakció idejére szól.

- A privát séma szerkezeti lenyomata a 0024-ig felépített tiszta PG17
  referenciához hasonlítja a relációkat, oszlopokat, megszorításokat,
  indexeket és állapotukat, triggereket, függvényeket, nézeteket,
  RLS-policykat és ACL-eket. Az implicit alapértelmezett tulajdonosi ACL
  és a szemantikailag azonos explicit ACL azonosnak számít. A pg_dump
  visszatöltés először éppen emiatt adott téves blokkolást; a két
  szerkezeti lista tételes összevetése után az eltérés megszűnt.
- Ez állapotvizsgálat, nem bizonyítja, hogy melyik migrációfuttató milyen
  időpontban dolgozott. A régi SQL-fájlok SHA-256 integritása külön ellenőrzés.
  Más szerververzió vagy DDL-reprezentáció eltérhet. A referenciahash-t
  nem szabad a hibás célról automatikusan lecserélni.
- A környezeti vizsgálat a PG-verzión, konfiguráción, szerepeken és
  szabad kapcsolatokon túl ellenőrzi a kapacitásszámlálókat, a globális
  kereteket és kurzorokat a naplóhoz képest, a tervpozíciókat, a fej,
  nyugta és események kapcsolatát, a sorszámgenerátorokat és a foglalásokat.
- PASS: a tesztelt közvetlen labor feltételei megfelelnek. WARN: kevés
  tartalék, legalább 90%-os logikai kihasználtság, review vagy lejárt
  lease. BLOCKED: szerződéshiba, nem jóváhagyott mód, read-only cél,
  hibás szerep vagy tartósság, sérült invariáns, elégtelen kapacitás,
  eltérő folytonossági bizonyíték vagy meghiúsult vizsgálat. A riport
  csak engedélyezett numerikus adatokat és fix okkódokat ad vissza.
- A pillanatkép a 12 privát tábla rendezett sorhash-eiből készül. A
  forrásnak nyugalomban kell lennie, az összehasonlításhoz a célon kívül
  megőrzött, legfrissebb igazolás szükséges. A teljes vizsgálat olvasási,
  rendezési és memóriaigénye a sormennyiséggel nő. Nem minden tétel
  előtti ellenőrzés, és nincs bekapcsolt háttérmonitorozás.
- A [runtime](../../server/oracle/runtime.ts) kötelező primaryPin értéke a
  szerverindítás idejét, az adatbázis és a runs reláció helyi azonosságát
  köti össze. A változás konzervatív leállási jel, nem elosztott konszenzus.
  Újraindítás vagy táblacsere jogosan is megváltoztathatja. Sem az
  egyezése, sem az új pin önálló kiolvasása nem bizonyít adatfolytonosságot.
  Azonos inkarnáción belüli logikai visszaírásnál különösen a független
  pillanatkép és az operátori eljárás számít.

A futtató eltéréskor review állapotban marad. Nem ír review-jelzőt egy
éppen megbízhatatlannak minősített adatbázisba. A tranzakció megkezdése
előtti biztonsági elutasítást és a már lefoglalt, bizonytalan megfigyelés
tartós review állapotát külön kell kezelni. A pin automatikus megtanulása
és a régi primary vak felülírása egyaránt tilos.

## Hibainjektálás és erőforrások

Az [environment tesztek](../../tests/database/release-environment.mjs)
a közvetlen TLS-laborban valódi PG-állapotot vizsgálnak: a feldolgozott
prefixet, az adagok állapotát és próbáit, holder/lease jelenlétét, nyugtákat,
eseménydarabszámot és egyediséget, review-számot, globális kereteket és
naplót. A változatlansági próbák a teljes privát pillanatképet is összevetik.

| Hiba vagy állapot                                          | Tényleges ellenőrzés és következmény                                                                                                                                                          |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sikertelen bejelentkezés, hibás CA/host, elakadt handshake | Nem fut író callback. A diagnosztika nem tartalmazza a jelszót vagy a libpq hibaüzenetét.                                                                                                     |
| Kapcsolat megszűnése BEGIN előtt                           | A szünetelő run változatlan. A régi kapcsolat eldobása után külön ép kapcsolaton folytatható.                                                                                                 |
| Backend megszüntetése az eseményírás után                  | A még nem commitált tétel visszagördül; a tartósan lefoglalt próbát nem kapja vissza. Négy tétel, öt próba, egy retry, négy nyugta, három külön esemény.                                      |
| COMMIT előtt elvágott relé                                 | Két siker után a harmadik próbára nincs bizonyíték. A tartós review ismételt indításra sem oldódik. Külön igazolt rollback és egy auditált döntés után egy retry.                             |
| COMMIT utáni elveszett válasz                              | A relé visszatartja a választ, külön kapcsolat látja a kurzort. A kliens SIGKILL után a tartós prefix marad, nincs vak ismétlés.                                                              |
| Batch-határ és végső lezárás                               | A 101 tételes próba 100-nál interrupted, illetve 101-nél finalizing. Új kliens csak a hiányzó részt vagy a lezárást végzi.                                                                    |
| PostgreSQL fast stop, majd start                           | A régi kliens és inkarnáció érvénytelen. A szolgáltatás kiesése alatt a külön friss kliens egyszer próbál kapcsolódni.                                                                        |
| PostgreSQL immediate stop, majd start                      | Valódi, nem tiszta PostgreSQL-leállítás, induláskor a szervernaplóban crash recovery / redo. Nem fizikai áramkimaradás vagy adatlemezvesztés.                                                 |
| Read-only login és alapértelmezett read-only tranzakció    | A szerveroldali munkakezdés előtt review, a konfigurációs kapu BLOCKED. Nem valódi hot standby.                                                                                               |
| Maintenance és operátori megszakítás                       | A [Phase 12 tesztek](../../tests/database/release-lifecycle.native.mjs) nyolc SIGKILL-esete mellett külön operátori loginon a COMMIT előtti EOF együtt görgette vissza a kvótát és a döntést. |

Mindkét szerverleállításnál előbb 50/101 commit után megszakítottuk a
gyermekfolyamatot. Újraindítás után az ellenőrzött régi adatok és a
foglalás egyeztek, a korábbi pin nem volt elfogadható. A még érvényes
holder mellett busy volt az eredmény. A tesztadmin csak ezután hozta
előre a lejáratot. Az 51 hátralévő megfigyelés feldolgozásával együtt
mért idők a terheléstől függenek, nem helyreállítási SLA-k.

### Primaryváltás és privát mentés

A forrásról két külön időpontban készült privát pg_dump. A régebbi
másolat után további igazolt commit és egy külön review-eset keletkezett.
A forrás postmasterét leállítottuk, a relé célját másik, frissen
inicializált valódi PostgreSQL-klaszterre váltottuk. A két dump külön
célra került. A klaszterszerepeket és tagságokat külön hoztuk létre.
Mindkettőn ellenőriztük a mentett archív gyökeret és az alkalmazott
operátori döntést. A régi kliens nem folytathatta a munkát.

- Régi cél: kettő megfigyelés a legutolsó igazolt három helyett. Új pin
  mellett is BLOCKED az eltérő tartalom miatt. Nem másoltunk oda hiányzó
  eseményeket, és nem játszottuk újra a hiányzó tételt.
- Friss cél: mind a tizenkét tábla tartalma és a sémaszerződés egyezett.
  A korábbi pin továbbra sem használható. Külön jóváhagyott új pin
  mellett WARN a meglévő review miatt. Csak az egyeztetett run haladt
  háromról négyre. A másik review változatlan maradt. Az operátori szerep
  átvétele tiltott, a külön writer-kérelem denied auditot adott.

Ez logikai mentésből felépített, szimulált primaryváltás. Nem történt
replikációs promóció, split-brain- vagy kvórumteszt.

### Kapcsolati szerződés és ajánlás

A kód a helyi laborhoz egy vagy két fizikai kapcsolatot enged. A várólista
legfeljebb négy, várakozási korlát 750 ms. A driver kapcsolódási korlátja
2 s, a workeré 2,5 s; a teljes tranzakciós adapter határideje 10 s.
Az író transaction_timeout 8 s, statement_timeout 3 s, lock_timeout 750 ms,
a tranzakcióban tétlen kliens alapvédelme 5 s. A teszt ennél rövidebb,
120 ms idle és külön 100 ms statement határt is ténylegesen kiváltott.
A hosszú, aktívan futó SQL nem azonos a tétlen tranzakcióval.

A max_connections = 5 kísérletben három fenntartott hely és a vizsgáló
kapcsolat mellett a konzervatív ellenőrzés két további helyet nem hagyott
jóvá. Egy slot WARN-nal működött. A sorzárat külön kapcsolaton tartottuk:
a timeout után az állapot változatlan maradt. A helyi soros feldolgozáshoz
egy slot is elegendő volt; a második kapcsolat tesztelt tartalék, nem
teljesítményígéret. Az egyéb szolgáltatások, adminisztratív tartalék és
pooler mögötti kapcsolatok külön kapacitástervezést igényelnek.

### Poolerhatár és identitás

A PATH, csomaglista, helyi gyorsítótárak és a két előre telepített
PostgreSQL-kép vizsgálata nem talált futtatható PgBouncer, Supavisor,
PgCat vagy Odyssey példányt. A képen talált PgBouncer SQL-migráció
nem szolgáltatás. Sem telepítés, sem képletöltés nem történt.

A teszt egyetlen fizikai kapcsolatot két egymást követő logikai klienshez
használ, majd külön próbában 21 tranzakciót váltogat két direkt backend
között. Tranzakción belül azonos PID-t, határokon tiszta beállításokat,
nincs átvitt prepared statement, ideiglenes séma vagy advisory lock.
A tartósan szennyezett kapcsolatot és a megváltozott tagságot a runtime
elutasítja. A [külön loginpróba](../../tests/database/release-principals.native.mjs)
valódi helyi socketen ellenőrzi a writer/operator elkülönítést, a
szerepkör visszaállását, az elutasított újabb és az idempotens korábbi
döntést. Az operátori socket az eldobható labor helyi trust szabályát
használja, nem éles identitásszolgáltató.

Nem igazolt: külső pooler frontend/backend kiosztása, SCRAM és TLS mindkét
szakaszon, tényleges poolerkimerülés, pooler SIGKILL és restart, pooleren
át végrehajtott operátori vagy 50 000 tételes próba. A transaction és
statement mód jelenleg BLOCKED. A közvetlen kapcsolat nem automatikus
tartalék útvonal. A [Phase 9 feltételei](PHASE_9_POOLER_DEPLOYMENT_ARCHITECTURE.md)
érvényben maradnak.

## Zárás — részleges elfogadás

A közvetlen helyi PostgreSQL-útvonal elfogadva. A kötelező valódi
transaction pooler próba hiányzik, ezért nincs teljes környezeti elfogadás.
A Phase 14 Controlled Provider Pilot nem indult el, külön jóváhagyást igényel.

- A lezáráskor ellenőrzött korábbi scale napló (vault13, 1/1 sikeres,
  2350,31 s teljes tesztidő): 50 000 végrehajtott és feldolgozott tétel,
  500 lezárt adag, 50 000 nyugta, 25 000 esemény. Nulla retry, duplikált
  nyugta, ismétlődő eseményazonosító vagy review-bejegyzés. A megszakítás
  utáni helyreállítás 11,00 s volt. Ez helyi mérés, nem pooler-kapacitás.
- A meglévő SHA-256 listákkal végzett fájlellenőrzés: 25/25 migráció
  egyezik a fázis eleji állapottal, a scale lista 11/11 fájlja változatlan.
  Ez nem igazolja a migrációk alkalmazását külső adatbázison.
- Korábbi helyi naplók: runtime 44/44, külön loginok 3/3, recovery 10/10,
  Vitest 414/414, Playwright desktop 56 és iPhone WebKit 55 sikeres,
  összesen egy kihagyott eset. A fent részletezett rollback, idempotencia,
  leállítás, újraindítás és mindkét visszaállítás eredményét újrahasználtuk.
  A lezáráskor nem indult új tesztfutás. Nincs CI- vagy élő provider-igazolás.
