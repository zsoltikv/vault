# ORACLE Phase 4 — Helyi megfigyelés és változástörténet

2026-12-23 · `integration/oracle-release-intelligence` · alap: `c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e`

## Eredet és hatókör

A [Phase 1 leltár](PHASE_1_INTEGRATION_AUDIT.md), a [Phase 2 beszámoló](../PROGRESS.md#oracle-phase-2--v2-catalog-date-reader-local-2026-12-23),
a [V2 olvasó szerződése](../ARCHITECTURE.md#oracle-phase-2-reading-igdb-catalog-dates)
és a [Phase 3 jelentés](PHASE_3_BACKEND_BACKUP_V3.md) az alap. Külön Phase 2
jelentésfájl nincs ebben a fában. A kezdőállapot 18 módosított és 7 új fájl volt.

**Történeti eltérés:** a megőrzött tracked.patch PROGRESS szakasza kifejezetten
„No Milestone 2 work” állapotot rögzít. A ROADMAP külön mérföldkőként nevezi
meg a monitoring szabályait és az eseménytörténetet. Az ARCHITECTURE teljes,
platform- és régióspecifikus megfigyeléseket ír elő az egyetlen kiválasztott
rekord vagy forrás-ID helyett. A 63 fájlos leltárban és az untracked.tar
tagjai között nincs átvehető M2 motor, eseményséma vagy kész elfogadási
tesztsor. A mostani Phase 4 tulajdonosi feltételei adják a részletes
szerződést. Ez a dokumentált M2 cél helyi megvalósítása, nem bizonyított
bináris vagy mezőszintű egyezés egy korábbi M2-vel.

A [feldolgozó](../../supabase/functions/_shared/release-monitor.ts) tiszta
TypeScript függvény. Csak teszt hívja. Nincs Edge belépési pont, időzítő,
provider-kliens, automatikus frissítés, tartós vagy böngészős mentés,
értesítési sorba állítás vagy küldés. Az IGDB esemény katalógustény:
sem AppID-egyezést, sem Steam-premiert nem bizonyít. A manuális Web Push,
a Steam és a V2 felület kódja nem változott.

## Bemenet és alapállapot

1. A hívó egy forrás és egy pozitív játékazonosító adatfolyamát adja át.
   Csak IGDB engedett. Az observedAt UTC epoch ezredmásodperc; a hívó adja,
   az újrapróbálkozáskor változatlan. Az állapot kezdetben null, utána a
   függvény előző sikeres eredménye. Nem külső JSON-ból betöltött állapot.
2. Csak a complete jelzés és az explicit kapcsolati lista **együtt** elég.
   Az önállóan kapott references az elvárt halmaz, nem a beérkezett sorokból
   kell visszakövetkeztetni. A [Phase 3 lapozó](../../supabase/functions/igdb/release-dates.ts)
   teljes eredményével is működik. A monitor nem indítja el a lapozót.
   A közös normalizáló ellenőrzi a naptárt, a pontosságot és az azonosítókat.
3. Minden hivatkozáshoz kell sor, idegen sor nem megengedett. A forrás-ID
   szerint növekvő teljes halmaz a baseline. Azonos ID azonos tartalommal
   egyszer szerepel. Az első érvényes halmaz, az üres is, csendes.
   Később csak az explicit teljes üres halmaz igazol teljes eltűnést.
4. A következő sikeres megfigyelés leváltja a pillanatképet, akkor is, ha
   csak az idő vagy a forrásazonosítók változtak. A történet csak a
   változásokat őrzi, nem minden nyers választ. Nincs legacy vagy GET
   fallback, és nincs kiválasztott releasedAt alapú összehasonlítás.

## Azonosság és események

A forrás és játék az egész adatfolyamhoz tartozik. Ezen belül az azonos
platformId, regionId, precision és value ugyanaz a tény. A null ismeretlen,
nem helyettesítő karakter. Külön ID-khoz egy piacon több dátum is tartozhat;
ezeket nem írjuk egymásra, és nem választunk önkényesen győztest. Azonos
ID ellentmondó tartalommal viszont az egész válasz hibája.

Először a változatlan tények esnek ki, ezért a sorrend, a helykitöltő nap,
a többszörözés és a puszta ID-csere nem esemény. A maradékban csak közös
forrás-ID, azonos platform és régió, valamint egyértelmű egy-egy kapcsolat
alapján állítunk dátummódosítást. Ha több azonos jelentésű sor együtt
változik, a legkisebb közös ID képviseli a változást. Szétválás, összeolvadás,
más piac vagy ID-val együtt változó dátum esetén a nem párosítható tények
tagsági változások. Nincs bizonyíték azonos kiadásra.

| Esemény               | Feltétel                                                       |
| --------------------- | -------------------------------------------------------------- |
| added / removed       | Új vagy eltűnt tény; a hiányzó oldal null, nem TBD.            |
| announced / withdrawn | TBD → dátumos időszak, illetve ennek fordítottja.              |
| refined / broadened   | Szűkebb, belefoglalt időszak, illetve pontosságvesztés.        |
| advanced / delayed    | Egymást kizáró időszakok közül az új korábbi, illetve későbbi. |

Az év → negyedév → hónap → nap naptári útvonalakon az első eltérő komponens
adja az irányt. Ha az egyik út a másik előtagja, a két időszak átfed.
2027 → március → március 18. két pontosítás; Q1 → június 10. halasztás;
március 18. → Q1 pontosságvesztés. Nem gyártunk hónap- vagy évkezdő napot.

Az esemény tartalmazza a forrást, a játékot, az időt, a típust és a teljes
before/after rekordot (ID, platform, régió, pontosság, érték). Az ID sorrendje:
forrás, játék, observedAt, típus, régi és új forrás-ID, kettősponttal elválasztva.
Azonos pillanathoz egyetlen elfogadott halmaz tartozhat. Azonos idő és
kanonikus halmaz esetén az állapot változatlan, nincs új esemény. Régebbi
adat nem tekeri vissza az órát. Az újabb, azonos tényű állapot sem ismétli
a történetet. A → B → A → B három különböző esemény, mert az időpontok
különböznek. Ugyanazon bemenetsor újrajátszása ugyanazokat az ID-kat adja.

## Hibák, konzisztencia és adatbázis

Minden elutasítás visszaadja a korábbi állapotot változtatás nélkül.
A hibakódok: failed (provider), incomplete (hiányos válasz, hiányzó sor vagy
korábban ismert kontextus elvesztése ugyanazon ID-n), invalid-record
(hibás vagy idegen sor), conflict (ellentmondó ID), invalid-observation
(forrás, játék vagy idő hibás), wrong-stream (másik játék), stale (régebbi
adat), time-conflict (azonos idő, eltérő halmaz). A következő siker az utolsó
jó állapotból folytatódik. A hibába nem kerül nyers provider-adat.

A visszatérési érték együtt tartalmazza az új baseline-t és a bővített
történetet. Ez egyetlen helyi állapotátmenet, **nem adatbázis-tranzakció**.
Nincs új migráció, szerepkör, RPC vagy ACL. A sorrend vége továbbra is
0016 → 0017 → 0018, a korábbi migrációk érintetlenek. A meglévő
save_igdb_metadata idővédelme egyetlen kiválasztott katalógusrekordra
vonatkozik; két külön mentéssel nem adna atomi történetet. A Backup v1/v2/v3
nem monitormentés; a visszaállítás nem generál eseményt.

## Ellenőrzés és bizonyíték

- [Feldolgozási tesztek](../../tests/igdb/release-monitor.test.ts): 37 új eset.
  Az első és ismételt megfigyelés, sorrendcsere, duplikáció, ID-csere,
  szétválás, eltérő platformok, régiók, források, törlés, TBD, pontosság
  és mindkét dátumirány mellett hibás és hiányos bemenet, késői és ütköző
  megfigyelés, újrafeldolgozás és A → B → A → B is szerepel. A szintetikus
  lapozópróba attól függetlenül észleli egy régió változását, hogy a
  katalógus kiválasztott dátuma azonos. A hálózati hívásszám nulla.
- [PGlite integráció](../../tests/database/backup.test.ts): 1 új eset.
  Valódi változás után a teljes Steam-könyvtár, a manuális push tesztsor és
  az export tartalma (az exportidő kivételével) egyezik az előállapottal.
  A korábbi v1/v2/v3, legacy és Steam regressziós esetek is lefutottak.
- Célzott Vitest: 8 fájl, 185/185. Teljes Vitest: 21 fájl, 297/297.
  Egy worker, 30 mp teszt- és 60 mp hook-limit. A tesztadatok típusának
  javítása után a szigorú TypeScript, az ESLint és a production build sikeres.
- Külön helyi keresztellenőrzés: 2027 és a szökőév 2028 évei, negyedévei,
  hónapjai, első és utolsó hónapnapjai (82 időszak) összes rendezett párja.
  A naptári útvonal eredménye 6724/6724 esetben egyezett a független,
  balról zárt, jobbról nyílt UTC időintervallumokkal: 82 azonos, 200
  pontosítás, 200 pontosságvesztés, 3121 korábbi és 3121 későbbi.
- A teljes format:check egyetlen eltérése a már korábban is jelzett
  Phase 1 audit; nem formáztuk át. A 0018 SQL-hez nincs Prettier-parser.

## Kockázatok és a következő fázis előfeltételei

- A complete jelzés és az elvárt lista hitelessége a későbbi adapter feladata.
  A két egyformán csonka halmaz önmagában nem bizonyít teljességet.
  Nincs élő adatminőségi, időbélyeg-, ID-stabilitási vagy Steam-forrásigazolás.
  A hiányzó kiadás- és áruházazonosság miatt a változás nem küldési engedély.
- A történet csak a hívó memóriájában létezik, újraindítás után a bemenetekből
  játszható újra. Nincs tartós deduplikáció, megőrzési korlát vagy párhuzamos
  írók elleni garancia. A folytonos, növekvő időt és azonos időpontú
  ütközéseket a későbbi megfigyelési szerződésben rendezni kell.
- Tartós tárolás előtt külön jóváhagyott előrehaladó migráció, privát állapot,
  minimális jogosultságú szerveroldali írás és egy tranzakció kell. A játék és
  forrás szerinti sorosításnak az első beszúrást is védenie kell. Zárolás után
  újra ellenőrizendő az aktuális verzió és idő; egyedi eseménykulcs, a történet
  és a baseline közös commitja, hibánál teljes rollback szükséges. A PGlite
  próbák nem igazolnak natív PostgreSQL konkurenciát. Helyben nem volt natív
  PostgreSQL szerver; kétkapcsolatos verseny-, rollback- és újrapróbálási
  teszt szükséges. Külön döntés kell a történet megőrzéséről és helyreállításáról.
- Javaslat: külön engedéllyel először izolált, szintetikus perzisztencia- és
  konkurenciapróba. Élő megfigyelés előtt AppID-, kiadás- és régiószintű
  forrásbizonyíték és közös kvótakeret kell. Az ütemezés, kézbesítés,
  staging, production és telepítés nem része ennek a munkának.

## Záróellenőrzés

Playwright, egy worker, 60 mp tesztlimit, helyi fixture szerverek:
desktop Chromium 56/56; iPhone 13 profilú WebKit 55 siker, 1 tervezett
kihagyás (a Core szintetikus kontextusvesztése Chromium-bővítményt igényel).
Összesen 111 siker, 0 hiba, 0 ingadozó eredmény. Nem fizikai iPhone vagy CI.
A böngészős futás alatt a kliens és a böngészőtesztek nem változtak.

A git diff --check és a célzott Prettier-ellenőrzés (26 támogatott fájl,
a változatlan Phase 1 audit nélkül) sikeres. A korábbi 25 fájl teljes eredeti
tartalmát SHA-256 összevetés igazolta: 21 érintetlen, négy csak bővült
(ARCHITECTURE, BACKUP_RESTORE, PROGRESS és a backup integrációs teszt).
Három új fájl a feldolgozó, a célzott teszt és ez a jelentés. Összesen 18
módosított, 10 nem követett, 0 indexelt fájl. Nincs commit, push, merge,
CI-indítás, éles vagy staging művelet, hosted migráció vagy valódi küldés.
