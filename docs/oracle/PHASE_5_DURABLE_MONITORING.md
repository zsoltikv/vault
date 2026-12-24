# ORACLE Phase 5 — Tartós megfigyelési állapot és tranzakciós eseménytörténet

2026-12-23 · `integration/oracle-release-intelligence` · HEAD: `c13cbbcc7e5909bc5fb5d4bd0e456953ad19df4e`

## Hatókör és kiindulás

Az induló 18 módosított, 10 nem követett, 0 indexelt fájl és a HEAD egyezett.
A [Phase 4 szerződés](PHASE_4_RELEASE_MONITORING.md) és a
[feldolgozó](../../supabase/functions/_shared/release-monitor.ts) változatlan.
A [tároló](../../supabase/functions/_shared/release-store.ts) ezt a függvényt
hívja, nem fordítja újra SQL-re az összehasonlítást. Nincs új függőség.
A tartósságot az átadott PostgreSQL-adatbázis biztosítja; a tesztpéldányok
eldobhatók. Nincs bekötött éles adatbázis-kliens vagy automatikus futás.

## Séma, migráció és jogosultság

A [202612230019_oracle_monitoring.sql](../../supabase/migrations/202612230019_oracle_monitoring.sql)
az egyetlen új migráció. A 20 fájlos, név szerint rendezett helyi lánc vége
0016 → 0017 → 0018 → 0019. Nincs 0015-visszajátszás vagy történetjavítás.
A korábbi 19 SQL SHA-256 lenyomata egyezik az indulóval. A 0019 egy tranzakció,
nem cserél vagy tölt vissza korábbi objektumokat. Meglévő vault_oracle séma
esetén hibával megáll; ez szándékos, nem vak IF NOT EXISTS. Újrafuttatáskor
a 42P06 hiba és rollback után a meglévő adatok változatlanok.

| Objektum                   | Szerep és adatbázisvédelem                                                                                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| vault_oracle.baselines     | Elsődleges kulcs: (source, game_id). A teljes, forrás-ID szerint növekvő records JSONB, UTC epoch ezredmásodperc és pozitív bigint revision együtt alkotják az aktuális állapotot.        |
| vault_oracle.events        | Elsődleges kulcs és rendezett index: (source, game_id, revision, event_position). Külön UNIQUE index az event_id-n. Az adatfolyamra mutató idegen kulcs nem töröl kaszkádolva.            |
| vault_oracle.valid_records | Privát, immutable, rögzített üres search_path mellett futó ellenőrző. Pontos kulcskészlet, azonosítók, sorrend, null kontextus, pontosság és naptári érték. Nem dátumváltozás-osztályozó. |

Mindkét táblán RLS aktív, nincs engedélyező policy. A PUBLIC, anon,
authenticated és service_role nem kap hozzáférést a sémához, táblákhoz
vagy a validátorhoz. A BYPASSRLS nem helyettesíti a hiányzó ACL-t.
Nincs új nyilvános RPC, SECURITY DEFINER belépési pont, meglévő szerepkör
vagy jogosultság módosítása. A teszt írója a helyi adatbázis tulajdonosa;
ez **nem** javasolt alkalmazási identitás. A tulajdonos közvetlen SQL-je
megbízható adminisztrációs határ, nem védett a saját kézi felülírása ellen.
Éles írójogot nem osztottunk ki.

## Egy megfigyelés feldolgozása

1. A hívó teljes szintetikus bemenetét a tároló másolja, hogy zárolásra
   várva ne változhasson meg. Csak IGDB és pozitív, biztonságos játék-ID
   mehet tovább. A provider-választ nem a tranzakció alatt kell lekérni.
2. A tranzakciós adapter egyetlen kapcsolaton kezd, READ COMMITTED módban.
   A forrás és játék névtérrel ellátott kulcsának 64 bites hash-ére
   pg_advisory_xact_lock kerül. Ez még a nem létező első sort is védi.
   Hash-ütközés legfeljebb fölösleges várakozást okoz, a tényleges SQL-kulcs
   sosem a hash. Egy tranzakció egy adatfolyamot kezel.
3. **Külön utasításban**, már a zárolás után történik a SELECT FOR UPDATE.
   Így a várakozó az előző commitot látja. A korábbi teljes rekordhalmazt
   és időt adjuk át a Phase 4-nek, nem a teljes eseménynaplót. A korábbi
   események nem befolyásolják a naptári összevetést. A visszaadott changes
   csak az új köteg, a történet a táblában marad.
4. Hibás, hiányos vagy ellentmondó megfigyelés, régi idő (stale), illetve
   azonos időhöz eltérő halmaz (time-conflict) kivétel és rollback.
   A jogosan üres teljes lista nem hiányos válasz. Az első elfogadott
   pillanatkép revision=1 és eseménymentes.
5. Egyező idő és kanonikus halmaz esetén nincs írás. Újabb, de változatlan
   megfigyelés növeli a revíziót és az időt, esemény nélkül. Frissítéskor
   az SQL a zárolt revízió egyezését és az idő szigorú növekedését is kéri.
   Az elmaradt RETURNING sor hiba. Első beszúrásnál a PK is véd.
6. Az események egyetlen paraméterezett INSERT-ben, WITH ORDINALITY
   sorszámmal kerülnek a naplóba. Az érintett sorok számának egyeznie kell
   a várt darabszámmal. Nincs ütközést elnyelő ON CONFLICT DO NOTHING.
   Az eredmény csak sikeres COMMIT után adható vissza. Külön HTTP-hívások
   nem helyettesíthetik a tranzakciós kapcsolatot.

## Eseményazonosítás, sorrend, retry

A Phase 4 stabil kulcsa maradt: `source:gameId:observedAt:kind:beforeId:afterId`.
A nem létező oldal üres ID-t ad. SQL CHECK is ellenőrzi az összetett ID-t,
a megengedett típust, a hiányzó oldalakat és páros változásnál a közös
rekord-, platform- és régióazonosságot. Az előző és az új rekord külön
JSONB érték, így a TBD nem azonos a hiányzó rekorddal. A UNIQUE kulcs
más revízióban is elutasítja ugyanazt az eseményt. Az önálló pozíciókulcs
ugyanazon revízió azonos sorszámát eltérő ID-vel sem engedi újraírni.

Adatfolyamon belül ORDER BY revision, event_position a sorrend; a sorszám egytől
indul a Phase 4 determinisztikus kimenete szerint. Eseménymentes revíziók
miatt lehetnek rések. Nincs globális játékok közötti sorrend. A → B → A → B
három esemény, mert nem az értékpár az egyedi kulcs.

Adatbázishiba vagy kapcsolatvesztés commit előtt minden írást visszavon,
a tranzakciós zárolás felszabadul. Átmeneti hibánál az egész műveletet
ugyanazzal a bemenettel és idővel kell újrakezdeni, nem csak az INSERT-et.
Ha a commit sikerült, de a válasz elveszett, az azonos ismétlés nem ír;
ha már újabb állapot nyert, az időben régebbi megfigyelés stale.
Ez nem garantált időrendi beérkezés: egy elkésett köztes változást nem
játszunk vissza. Érvénytelen bemenetet vagy kulcsütközést nem szabad vakon
újrapróbálni. Nincs automatikus retry vagy ütemezés.

## Backup és helyreállítás

A [Backup v1/v2/v3](../BACKUP_RESTORE.md) az archívum szerződése maradt.
A privát táblák nem részei az exportnak és az előnézet revíziójának.
A [Backup integrációs teszt](../../tests/database/backup.test.ts) egy korábbi
előnézet után ír monitoringeseményt, majd az exportot és az alkalmazást
ellenőrzi. Az archívum nem szivárogtatja vagy állítja vissza a monitort.
A Steam-sorok és a kézi push tesztsor változatlanok. A legacy releasedAt
és egyetlen kiválasztott v3 rekord nem helyettesíthet teljes baseline-t.

A helyreállítás egysége a teljes privát séma egy konzisztens időpontból.
PGlite adatkönyvtár-pillanatképet új példányban nyitottunk meg. Natív
PostgreSQL-en egy pg_dump -n vault_oracle mentést üres, azonos szerepkörű
adatbázisba, egy tranzakcióban töltöttünk vissza. Az összes baseline és
esemény minden oszlopa egyezett; az ACL/RLS, az ismétlés és az új írás is
ellenőrzött. A szintetikus dump csak memóriában létezett. Valós helyreállítás
előtt egyező tulajdonosok, szerepkörök, megbízható mentés és külön izolált
próba szükséges. Különböző időpontú táblamentéseket nem szabad összefűzni.

## Helyi ellenőrzés és megismétlés

A [PGlite-csomag](../../tests/database/release-store.test.ts) 16 új esetet,
a meglévő Backup teszt további egyet kapott. Egy worker, 30 mp teszt- és
60 mp hook-limit. A célzott kör: tests/igdb és a release-store, backup,
steam-sync és web-push adatbázistesztek. A teljes Vitest külön futás.

| Ellenőrzés                                       | Eredmény                                                              |
| ------------------------------------------------ | --------------------------------------------------------------------- |
| Célzott Vitest                                   | 10 fájl, 209/209                                                      |
| Teljes Vitest                                    | 22 fájl, 314/314                                                      |
| Natív PostgreSQL 17.12                           | 11/11, nincs kihagyás                                                 |
| Külön natív Backup/Steam kétkapcsolatos izoláció | 1/1                                                                   |
| Desktop Chromium                                 | 56/56                                                                 |
| iPhone 13 profilú WebKit                         | 55 siker, 1 tervezett kihagyás                                        |
| TypeScript strict, ESLint, production build      | Siker                                                                 |
| git diff --check, célzott Prettier               | Siker; a két SQL külön whitespace- és végrehajtási ellenőrzést kapott |
| Teljes format:check                              | Az egyetlen eltérés a változatlan Phase 1 audit                       |

A Playwright helyi fixture szerverekkel, egy workerrel, 60 mp tesztlimittel
futott. A szintetikus Core-kontextusvesztés Chromium-specifikus. Nincs
ingadozó eredmény. A fejlesztés során javítottuk a tesztlekérdezés típusát,
a natív teszt Node-importját és a halasztott teszttrigger SQL-idézését.
A végleges event_position név nem generál felesleges Tailwind-osztályt.

A [natív suite](../../tests/database/release-store.native.mjs) külön indítható
a worktree gyökeréből Node 22.23.1-gyel:

```sh
node --experimental-strip-types --test --test-reporter=spec tests/database/release-store.native.mjs
```

Előfeltétel a helyi Docker Unix socket és a már meglévő
`public.ecr.aws/supabase/postgres:17.12.0.009` kép. Nincs letöltés,
hálózat, közzétett port, host-könyvtár csatolása vagy külső DB-cím.
Friss initdb klaszter, csak konténeren belüli Unix socket, szintetikus
szerepkörök, Auth-váz és a teljes helyi migrációs lánc. A teszt saját
psql 17 kapcsolatai a tényleges TypeScript tárolót futtatják. A tesztadapter
nem éles driver. A konténer a végén megszűnik.

- A két írás és a commit közé helyezett tesztkapu mellett a második kapcsolat
  várakozását a pg_locks és a pg_blocking_pids bizonyította. Azonos első
  beszúrás, azonos frissítés, egymást követő eltérő frissítés, időben késő
  és azonos időpontú ütközés is lefutott. Másik játék közben commitolhatott.
- Mindkét írás után, de commit előtt megszakított backend nem hagyott részállapotot.
  Külön adatbázishiba a baseline UPDATE, az esemény INSERT és a halasztott
  COMMIT ellenőrzés során is teljes rollbacket eredményezett. A retry működött.
  PGlite alatt a második eseménynél fellépő hiba és a sor csendes elnyomása
  sem hagyott részleges köteget.
- A különböző pozícióba kényszerített duplikált ID-t a natív UNIQUE korlát
  elutasította. PGlite külön ellenőrizte a pozíciókulcsot is. A táblák
  hozzáférését és az izolált helyreállítást mindkét motoron vizsgáltuk.
- A [Backup zárolási szkript](../../tests/database/backup-locks.sh) első,
  kétkapcsolatos Backup/Steam szakasza külön, friss offline klaszteren futott.
  Az ezt követő ütemezőkapcsoló-próba nem volt része ennek a futásnak.

## Fennmaradó kockázatok és Phase 6 előfeltételei

- A helyi zárolás igazolt, nem a hosted kapcsolatkezelő, hálózati hibák,
  terhelési határok vagy minden lehetséges ütemezés. Egy későbbi adapternek
  teljes tranzakcióra rögzített kapcsolatot, véges várakozási időt és
  biztonságos hibakezelést kell biztosítania. Külön vizsgálandó a bizonytalan
  commitkimenet, a napló növekedése, megőrzése és visszaállítási célja.
- A legutóbbi teljes halmaz és a változástörténet marad meg, nem minden
  korábbi pillanatkép vagy nyers válasz. A csendes ID-cserékből nem lehet
  tetszőleges korábbi provider-választ rekonstruálni. A complete jelzés és
  a független hivatkozáslista hitelessége továbbra is adapterfelelősség.
- Javasolt Phase 6: elkülönített, minimális jogosultságú szerveroldali író
  és szintetikus végponttól végpontig tartó próba. Előtte döntés kell az
  identitásról, jogosultságokról, megőrzésről és újrapróbálási keretről.
  Valós Steam-állításhoz külön AppID-, kiadás- és piacazonos bizonyíték kell.
  Az IGDB katalógusdátum erre nem alkalmas. A célkörnyezetek migrációs
  előzményeit és ACL-jeit csak külön jóváhagyás után szabad egyeztetni.
- Nincs CI, fizikai iPhone, élő provider, hosted adatbázis, staging vagy
  production ellenőrzés. Nem változott a Steam-szinkron vagy a kézi Web Push.
  Nem indult scheduler, cron, automatikus megfigyelés vagy értesítésküldés.
  Nincs commit, push, merge vagy deployment.
