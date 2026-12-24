# ORACLE Phase 10 — Megszakítható feldolgozás és helyreállítás

2026-12-23 · integration/oracle-release-intelligence ·
c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e

**Hatókör:** kizárólag helyi, szintetikus, előre rögzített megfigyelések.
A [Phase 9](PHASE_9_POOLER_DEPLOYMENT_ARCHITECTURE.md) utáni Git-állapotot
ellenőriztük: 18 módosított, 35 nem követett, 0 indexelt fájl. Az induló
53 fájlról és 22 migrációról helyi SHA-256 lista készült. Nincs új függőség,
publikus belépési pont, ütemezés, külső provider, kézbesítés vagy telepítés.

## Miért kell új tartós állapot?

A korábbi fej és nyugta a már elfogadott megfigyelést igazolja. Sem a hátralévő
bemenetet és sorrendet, sem a megszakított próbálkozások számát nem tárolja.
Két azonos első tétellel induló, de másképp folytatódó adag az első commit
után ezekből nem különböztethető meg. A végrehajtó memóriája SIGKILL után
elvész. A nyugtát nem lehet a még el nem végzett munka bizonyítékaként használni.

A [0022 migráció](../../supabase/migrations/202612230022_oracle_batches.sql)
egyetlen táblát ad a privát sémához: vault_oracle.batches. Nem módosít régi
migrációt, RPC-t, logint, eseménykulcsot vagy Backup-formátumot. A NOLOGIN
író a tranzakcióban megadott adaghoz fér hozzá RLS mellett. Csak az id és
items oszlopokkal regisztrálhat, azokat nem írhatja át; a feldolgozási mezők
módosíthatók. Nincs törlési jog. PUBLIC, anon, authenticated és service_role
nem kap hozzáférést. A hatókör nem önálló hitelesítés: az író megbízható,
szerveroldali SQL-határ marad. A vezérlési műveletek ellenőrzik a current_user
értékét, tulajdonosi kapcsolat sem helyettesíti a korlátozott írót.

## Szerződés és állapotgép

A [feldolgozó](../../server/oracle/batch.ts) belső Node-modul. Nem indít
automatikus munkát. A meglévő [runtime](../../server/oracle/runtime.ts) és
[executor](../../supabase/functions/_shared/release-execution.ts) adatútját
használja. A megfigyelések előállítása és az élő provider nem része az adagnak.

1. **registerBatch:** a megbízható hívó adja a stabil UUID-t és 1–100
   rendezett, teljes megfigyelést. A bemenet együttes JSONB-szövegkorlátja
   4 MiB. Csak a forrás, játék, eredeti idő, hivatkozások, teljes állapot
   és az engedélyezett dátummezők kerülnek be. A Phase 4 validál, nincs új
   dátumalgoritmus. Azonos UUID és bizonyíték újraregisztrálható; eltérő
   tartalom manifest-conflict. A lista nem kliensoldali tárolás.
2. **runBatch:** az adatbázis azonosító alapján adja vissza a befagyasztott
   listát és az ellenőrzőpontot. Egy futtató, sorrendben egy aktív tétel.
   A kétkapcsolatos pool maximum, nem kötelező párhuzamosság. Így a processed
   mindig egy hézagmentes, már sikeres előtag hossza, nem a legnagyobb látott
   sorszám. Hiba esetén későbbi tétel nem előzhet az adagon belül.
3. **inspectBatch:** azonosító alapján visszaadja a státuszt, összes és
   sikeres tételszámot, az aktuális tétel próbálkozásait, rövid okkódját,
   létrehozási időt és az időbélyegzett előzményeket. A következő vagy hibás
   tétel emberi sorszáma processed + 1, kivéve befejezett adagnál. Nincs a
   jelentésben teljes bemenet, hozzáférési adat, tulajdonosi token vagy SQL.
4. **confirmBatchRollback:** elkülönített, megbízható kezelői művelet, nem
   automatikus retry. Csak bizonyított visszagörgetésnél használható, lásd alább.

| Állapot     | Jelentés                                                 | Továbblépés                                                        |
| ----------- | -------------------------------------------------------- | ------------------------------------------------------------------ |
| pending     | Regisztrált, még nem indult                              | Kifejezett indítás → running                                       |
| running     | Érvényes, kizárólagos foglalás                           | Siker, korlátozott ismétlés, szünet, hiba vagy review              |
| interrupted | Szabályos szünet vagy a DB órája szerint lejárt foglalás | Azonos azonosítóval kifejezett folytatás                           |
| completed   | Minden tétel elfogadott vagy bizonyított                 | Ismételt futtatás csak a jelentést olvassa                         |
| failed      | Tartós hiba vagy elfogyott próbakeret                    | A hiba megmarad, ugyanaz az indítás nem nullázza a keretet         |
| review      | A korábbi kimenet nem bizonyítható                       | Nincs automatikus írás. Feltételes, külön kezelői döntés szükséges |

A retryable nem második állapotgép: a futó adag tartós okkódja és
előzménybejegyzése jelzi. Az előzmény a started, interrupted, resumed,
retryable, retry, completed, failed, review, rollback-confirmed eseményeket
tárolhatja. Az egyedi siker bizonyítéka a meglévő fej és nyugta, nem egy
második eseménynapló. Az onProgress opcionális, szinkron, commit utáni
visszahívás; nem helyettesíti a tartós állapotot.

## Kizárás, megszakítás és folytatás

- Az egyedi részindex legfeljebb egy running sort enged az adatbázisban.
  Azonos adagnál feltételes foglalás, másik azonosítónál az index akadályozza
  meg az átfedést. A második indító batch-busy eredményt kap.
- A foglalás 30 másodperc a PostgreSQL órája szerint. Indításkor,
  próbafoglaláskor és sikeres előrelépéskor megújul. Ez a rövid tranzakciók
  feletti futtatói korlát, nem a Phase 6–9 timeoutok módosítása.
  Minden módosításhoz egyező UUID, futtatói token, kurzor, running állapot
  és le nem járt határidő kell. Lejárt tulajdonosnál a hibás ellenőrzőpont
  az egész tételt visszagörgeti. A token nem szerepel a riportban.
- Az AbortSignal a tételek között állítja meg a felvételt. A folyamatban lévő
  tranzakció befejezhető. Kényszerleálláskor nincs garantált záró callback.
  A lejárt running sor olvasáskor interrupted; a megszakítás ténye és
  az újraindítás a következő sikeres átvételkor kerül a történetbe. Ez az
  észlelés ideje, nem az operációs rendszer pontos leállási időpontja.
  A lejárt sort a saját azonosítójával kell rendezni, egy másik adag nem
  törölheti és nem kerülheti meg.
- A próbálkozás száma külön, előzetes tranzakcióban tartós. Siker esetén
  a baseline, a 0021 trigger nyugtája, az eseményköteg és az előrelépés
  **ugyanabban a COMMIT-ban** történik. Az utolsó tételnél a completed és
  a foglalás felszabadítása is ennek része. Azonos fej újrajátszásakor
  csak a kurzor lép. Korábbi, már meghaladott megfigyelés elfogadásához
  a pontos tartalomhoz és időhöz tartozó nyugta kell; puszta stale nem siker.
- Ha egy korábban lefoglalt próbának nincs eredménye, az új futtató először
  a Phase 7 zárolt verifyReleaseCommit ellenőrzését végzi. Pozitív bizonyíték
  esetén csak a kurzort igazítja. Hiányzó vagy bizonytalan eredmény review.
  Elveszett válasznál a már előrelépett kurzort nem növeli újra.
- A kézi rollback-megerősítés előfeltétele a megszűnt régi futtató, bizonyított
  rollback és megszakítatlan elsődleges. A kód az első próbánál, pontos review
  pozícióval, az adatfolyamzár alatt ellenőrzi, hogy nincs azonos vagy újabb
  fej és nincs illeszkedő időpontú nyugta. Ez önmagában nem primarybizonyíték.
  A művelet csak interrupted állapotot ad és naplózza a döntést. Nem indít
  munkát, és az egyetlen hátralévő próbát nem állítja vissza kettőre.
- Restore vagy primarycsere után tilos vakon elindítani a mentésben szereplő
  pending, interrupted vagy lejárt adagot. A régi primaryt el kell keríteni,
  és a mentési pont utáni eredményeket külön kell igazolni. Kétség esetén
  nincs rollback-megerősítés. A helyi célcsere próbája csak ellenőrizte a
  visszatöltött kurzort, nem indította el a függő munkát.

## Retry és hibaút

Egy tétel egy adagon belül legfeljebb két adatúti próbát kaphat, azaz
egyetlen azonnali ismétlést. A checkpointot használó executor egy hívásban
egyetlen próbát tesz; a tartós vezérlő kezeli az ismétlést, így nincs 2 × 2
szorzó. A korábbi önálló executor viselkedése változatlan. Az egyeztető
olvasás nem új írási próba.

- A Phase 6 átmeneti adatbázis- és ütközési kódjai, például 40001, 40P01,
  55P03, 57014, 25P04 és 08006 a meglévő osztályozáson mennek át.
  A második sikertelenség failed. A korábbi sikerek megmaradnak.
- Tartós időütközés, jogosultsági vagy érvényességi hiba nem kap vak retry-t.
  Hibás manifest regisztrációja nem hoz létre félkész adagot.
- A vezérlési tranzakciók elérhetetlenségekor a futás hibával visszatérhet.
  Nem írunk hamis eredményt és nincs végtelen reconnect. Az utolsó tartós
  állapotból azonos UUID-val kell ellenőrizni és később folytatni. Ha már
  lefoglalt próbáról nincs bizonyíték, a konzervatív review út érvényes.
- A 30 s-os lease nem általános futásidőkorlát. A tesztben az eldobható
  klaszter adminja előrehozta a lejáratot; nem kellett falióra alapján
  találgatni. A folyamat megszüntetése és a PostgreSQL-rollback valódi volt.

## Tesztbizonyíték

| Próba                                              | Eredmény                                                                                                                                                                            |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Szabályos szünet 100 tételnél                      | Az 1., 50. és 99. tétel után 99, 50 és 1 további tétel. Mindhárom esetben új azonosítóval ismételve is 100 fej, 100 nyugta, 0 esemény.                                              |
| Valódi Node SIGKILL az 1. és 50. commit után       | A szülő új runtime-ja azonosító alapján folytatott. Lejárat előtt busy, utána csak a hátralévő 99 vagy 50 tétel futott le.                                                          |
| SIGKILL a második tétel írásai után, COMMIT előtt  | Az első megmaradt, a második fejfrissítés, nyugta, esemény és kurzor visszagördült. Review, hibás pozíció megtagadva, igazolt rollback és külön folytatás után 3 nyugta, 2 esemény. |
| Valódi backend megszüntetése az esemény írása után | Két próbából egyetlen tartós esemény, sikeres befejezés.                                                                                                                            |
| Valódi statement timeout                           | Két sikertelen próbálkozás, 0 részleges nyugta. Új indításkor sem volt harmadik próba.                                                                                              |
| Párhuzamos indítás                                 | Ugyanazon és másik UUID-val is busy. Lejárt tulajdonos nem tudott részlegesen commitolni.                                                                                           |
| Elveszett válasz                                   | Az adagteszt a sikeres adatbázis-commit után injektál hibát. A korábbi natív relépróba külön ténylegesen eldobja a választ.                                                         |
| Jogosultság és mentés                              | Hatókör nélküli olvasás, bemenet átírása és törlés tiltott. A v1–v3 felhasználói mentés nem viszi át és nem írja felül az adagot. A privát sémamentés megőrzi.                      |

Az [egység- és PGlite-tesztek](../../tests/database/release-batch.test.ts),
a [natív runtime-csomag](../../tests/database/release-runtime.native.mjs)
és a [megszakítható gyermekfolyamat](../../tests/database/release-batch-child.mjs)
kizárólag szintetikus adatokat használnak. A gyermek a tesztkonfigurációt
privát IPC-n kapja, nem parancssori argumentumban. A folyamat kilépési
jelét, a szerveroldali tranzakció megszűnését és a végső számlálókat is ellenőrizzük.

### Helyi záróeredmények

| Ellenőrzés               | Eredmény                                                                                                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vitest                   | 26 fájl, 391/391, ebből 18 új adagteszt. Tartalmazza a migrációkat, Backup v1/v2/v3, Steam és kézi push regressziókat.                                                                         |
| Natív Node/libpq runtime | 22/22, ebből 6 új adagpróba, továbbá a meglévő primarycsere kibővített sémavisszaállítással.                                                                                                   |
| Natív store              | 17/17, teljes 23 migrációs lánc és a négy privát tábla ACL-je.                                                                                                                                 |
| Phase 7 recovery         | 10/10, korábbi 0019–0021 sémán; 50 000 játék visszatöltése 16 861 ms. Nem a batch-tábla teljesítménymérése.                                                                                    |
| Nyugtakapacitás          | 1/1 a korábbi háromtáblás mintán.                                                                                                                                                              |
| Backup/Steam             | Külön kétkapcsolatos izoláció 1/1, csak a [mentési rész](../../tests/database/backup-locks.sh) első 84 sora.                                                                                   |
| Playwright               | 111 siker: 56 desktop Chromium, 55 iPhone 13 profilú WebKit. 1 szándékosan desktophoz kötött Core-teszt kihagyva.                                                                              |
| Minőség                  | Strict TypeScript, ESLint, production build, célzott Prettier és git diff --check sikeres. Teljes format:check: a változatlan [Phase 1 leltár](PHASE_1_INTEGRATION_AUDIT.md) korábbi eltérése. |

A célzott és ismételt futások nem összeadandók. Helyi ismétlés a [Phase 8
előfeltételeivel](PHASE_8_RUNTIME_OPERATIONAL_READINESS.md#ismétlés-és-bizonyíték):

```sh
npm test -- --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000
node --experimental-strip-types --test --test-reporter=spec tests/database/release-runtime.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-store.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-recovery.native.mjs
node --experimental-strip-types --test --test-reporter=spec tests/database/release-receipts.native.mjs
npm run lint
npm run build
npm run test:e2e -- --workers=2 --timeout=60000
npm run format:check
git diff --check
```

## Korlátok és következő döntés

- Egyszerre egy rendezett adag, soros feldolgozás. A 100-as korlát nem
  50 000 játékos élő kapacitásigazolás. Az adagonkénti újrafelvételt
  a megbízható hívó irányítja; nincs automatikus kereső, scheduler vagy
  tartós globális futási katalógus. Az UUID megőrzése és visszakeresése
  a hívó feladata. A próbakeret ugyanazon adagra és pozícióra érvényes;
  nem lehet új UUID-k gyártásával üzemeltetési retry-t megvalósítani.
- A manifest és az előzmény új tárhelyköltség. A Phase 9 nyugtabecslése
  nem tartalmazza ezeket. Nincs automatikus törlés, TTL vagy archiválás.
  A történet nem megváltoztathatatlan biztonsági auditnapló. A privát
  szerepet csak megbízható szerverfolyamat használhatja.
- A restore és a feltételezett rollback emberi bizonyítást igényelhet.
  Külön jóváhagyott üzemeltető, hozzáférési és auditfolyamat, mentési
  határok és valódi failoverpróba szükségesek. Éles adatkapcsolat,
  külső transaction pooler, valós provider, CI és fizikai iPhone nincs igazolva.
- **Phase 11 javaslat:** több, egyenként legfeljebb 100 tételes adag tartós
  futásazonosítója, sorrendje és költségkerete; megszakítás két adag között,
  elárvult azonosító visszakeresése, review karantén, mért manifest- és
  naplónövekedés. Csak külön engedéllyel. A [Phase 9 blokkolói](PHASE_9_POOLER_DEPLOYMENT_ARCHITECTURE.md#6-élesítési-blokkolók-és-következő-döntés)
  továbbra is érvényesek; minden éles aktiválási kapu zárt.

Zárás: 18 módosított, 40 nem követett, 0 indexelt fájl. A 22 korábbi migráció
SHA-256 lenyomata és a HEAD változatlan. Nincs commit, push, merge vagy deployment.
