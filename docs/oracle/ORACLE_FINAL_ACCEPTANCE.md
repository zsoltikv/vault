# ORACLE — végleges elfogadási jelentés

## 2026-12-24 · Folytatott elfogadás — PARTIALLY ACCEPTED

**A. Helyileg kész és tesztelt.** Az eredeti naplók és a folytatás eredményei:

- Izolált PostgreSQL: IGDB pilot és ORACLE delivery 6/6. A 0025 ismételt
  alkalmazása, rollback és újratelepítés, versengő feldolgozás, replay,
  deduplikáció, opt-out, Push-sor és retry helyileg igazolt.
- A közös runtime/principals futás 10/13: mindhárom hiba a principals
  előkészítésében volt (hiányzó séma). Az auth-fixture és a teljes migrációs
  lánc betöltése után külön 3/3 sikeres. A runtime saját 10 próbája átment.
- Célzott Vitest: 368/369 után a 0025-tel kiegészített migrációs listával
  22 fájl, 369/369. Az Edge ellenőrzés kilépési kódja 0.
- Playwright: az előző futás befejeződött (107 siker, 6 hiba, 1 kihagyás).
  Két célmérethiba mellett négy WebKit-indítás az eltűnt ideiglenes mappa
  miatt hiúsult meg. Stabil ideiglenes útvonallal, javított felülettel:
  Chromium 57/57, iPhone WebKit 56/57, egy tervezett kihagyás (csak Chromiumon
  támogatott WebGL kontextusvesztés). Játékkezelés 26/26.
- A Steam személyes státusza az első választó. A kibővített teszt elsőre
  a látható címkét várta az akadálymentes név helyett (2 hiba); a tényleges,
  játékcímet tartalmazó névvel 2/2 siker. Mindkét választó és a nyitóelem
  legalább 44 × 44 CSS px, a nyitott panel nem szélesíti ki a párbeszédablakot.
  Formázás, lint, szigorú típusellenőrzés és build sikeres. Nem CI-eredmény.

**B. Külső szolgáltatóval igazolt.** Az előző izolált IGDB-lekérésben az
1942-es azonosítóhoz hat rekord érkezett és normalizálódott, világméretű
régióval. Külön edition-mezőt és Steam-kiadási egyezést ez nem igazol.
Sem ezt, sem a háromjátékos pilotot nem ismételtük meg.

**C. Hosted, csak olvasás.** A kapcsolt projektben a legutolsó migráció
202612210017, 0025-ből nulla sor, a vault_oracle.events tábla hiányzik.
A cron.job elérhető, a vault-release-check névre vagy a vault-push?release
útvonalra nulla találat. A frissen letöltött vault-push és a nyilvános
[service worker](https://zsoltikv.github.io/vault/sw.js) tesztüzenetet kezel,
release útvonalat nem. Nem történt telepítés, ütemezés vagy küldés.

**D. Blokkolt.** A Steam Store appdetails tiltva marad; nem hívtuk meg.
Nincs igazolt használati engedély és megbízhatóság, pozitív élő dátumváltozás,
hosted release-feldolgozás vagy valódi eszközös Push-kézbesítés.

**E. Külön jóváhagyás szükséges.** A hiányzó migrációk (0018–0025),
a függvény és a kliens kiadása, az élő kézbesítési próba és a scheduler
aktiválása külön döntés. A jóváhagyás nem pótolja a Store használati jogát.

## Helyi megvalósítás és bizonyítékhatárok

- [Megfigyelés](../../supabase/functions/vault-push/releases.ts): tulajdonosi,
  játékonkénti opt-in, kiválasztott platform, teljes IGDB-hivatkozáslista,
  régiónév (Európa, ennek hiányában világméretű), pontos nap, ellenőrzött
  kiadási státusz. Az összehasonlítást a meglévő ORACLE végzi.
- Steam: csak aktív, egyértelmű könyvtári sor, kétirányú AppID–IGDB kapcsolat,
  egyező kiadásnév, Windows és ugyanarra az AppID-ra lekért HU Steam Store
  jövőbeli megjelenési nap együttes egyezése. Ez nem igazol csomagot,
  vásárlást vagy másik AppID-t. A Store-ellenőrzés külön kapcsoló nélkül tiltott.
  A [Steamworks lista](https://partner.steamgames.com/doc/webapi/IStoreService)
  módosítási időpontja nem megjelenési dátum. Az appdetails áruházi végpont
  nem dokumentált Steamworks-szerződés: használati engedélye, stabilitása és
  valódi válaszformája ellenőrzendő. Az [IGDB-séma](https://api-docs.igdb.com/#release-date)
  önmagában nem igazol Steam-kiadást.
- [0025](../../supabase/migrations/202612240025_oracle_delivery.sql): atomikus
  állapot, nyugta, ellenőrzött delayed/advanced esemény, napló és eszközönkénti
  sorba állítás. Csak az aláírt útvonalon ellenőrzött változások jogosultak,
  nincs történeti eseményekből tömeges küldés. Hiány, eltérés vagy hiba esetén
  az utolsó megbízható állapot marad és új ellenőrzés esedékes.
- [Helyi láncteszt](../../tests/database/oracle-delivery.native.mjs): valódi
  PostgreSQL 17, két versengő kapcsolat, ismételt migráció és visszaállítás,
  megszakítás, replay, két irány, hibás platform, régió, kiadás, hiányos adatok,
  opt-out, lejárat, 410, 429 és újrapróbálás. A szolgáltatók, a titkosítás,
  a hálózati küldés és a PWA kliens helyettesítettek. A valódi worker kódja
  kezeli a tesztüzenetet és a két célútvonalat. Külön Playwright-próbák:
  Chromium és iPhone WebKit, részletek, opt-in, Push-beállítás és offline mód.
- Nem élő bizonyíték: Steam Store, Steam-kiadásazonosság, pozitív provider-változás,
  hosted Edge, cron, VAPID-kézbesítés, fizikai telefon és transaction pooler.
  A korábbi háromjátékos élő pilotot nem ismételtük meg.

[Üzemeltetési korlátok és visszaállítás](ORACLE_OPERATIONS_RUNBOOK.md#8-kiadási-értesítések).

## Korábbi állapot az összekötés előtt

2026-12-24 · **Részlegesen kész.** A jelenlegi scope lezárva, nem élesítési
engedély. Az IGDB-adatfeldolgozás helyi útvonala elfogadva; Steam-specifikus
automatikus megjelenési értesítés nem engedélyezett.

### Korábbi bizonyítékok

- **Szintetikus adat, valódi PostgreSQL 17 (1/1).** A [célzott próba](../../tests/database/igdb-pilot.native.mjs)
  új, hálózat nélküli, eldobható klaszterben futott. Az eseménymentes baseline
  után a 42-es kiadási rekord (platform 6, régió 8) pontosan egy delayed
  eseményt adott. A tárolt prior 2027-03-10, current_record 2027-03-17,
  mindkettő nap pontosságú. Az eseményazonosító és a teljes két rekord egyezett.
  A lezárt batch replaye és az azonos megfigyelés új batchben nem módosította
  a visszaolvasott állapotot. Frissebb, változatlan megfigyelésnél a nyugták
  száma kettőről háromra nőtt, az eredeti egyetlen esemény változatlan maradt.
- **Valódi IGDB, korábbi [Phase 14](PHASE_14_CONTROLLED_PROVIDER_PILOT.md).**
  OAuth és 12 IGDB-kérés sikeres, 3 játék, 6 megfigyelés, normalizálás,
  mentés, visszaolvasás és replay igazolt. Nulla esemény: élő pozitív
  dátumváltozás nem igazolt. A pilotot nem ismételtük meg.
- **Steam-specifikus bizonyíték: 2 helyi [teszt](../../tests/database/steam-sync.test.ts:533),
  szimulált szolgáltatói adatokkal.** Az [azonosítás](../../supabase/functions/steam/mapping.ts:112)
  ellenőrzi a Steam forrást és a pontos AppID/UID-t. Hiányzó vagy többértelmű
  találat nem kap IGDB-azonosítót, a korlátozott dátumlekérés nem állítja le
  a Steam-importot. A tesztben az 1-es és 2-es AppID is az 51-es IGDB-játékra
  mutat. Az egyedi találat tehát nem bizonyít edition-egyezést. A dátumsor
  platformja és régiója nem kötődik igazoltan az adott Steam-kiadáshoz és
  célpiachoz. PC-platform vagy legkorábbi dátum önmagában nem elég.
  Valódi Steam-kiadási dátum nem igazolt; bizonytalan adatból ne induljon küldés.

### Korábbi értesítési lánc — nincs végponttól végpontig igazolva

1. ORACLE → adatbázis: a fenti esemény tartósan visszaolvasható volt a laborban.
2. VAULT-fogyasztó → release-szabály: nincs bekötött ORACLE-eseményfogyasztó
   és kiadási értesítési szabály. Nincs bizonyított eseményenkénti Push-deduplikáció.
3. [Sor és foglalás](../../tests/database/web-push.test.ts) → [küldő](../../tests/pwa/push-handler.test.ts):
   két helyi teszt igazolja a tesztküldés foglalásainak deduplikációját,
   visszavonását és a tárolt foglalás használatát helyettesített küldővel.
4. [Küldő](../../supabase/functions/vault-push/index.ts:58) → [worker](../../pwa/worker.js:115):
   csak vault-test. Két [workerpróba](../../tests/pwa/worker.test.ts:86)
   szimulált megjelenítést és Settings-navigációt igazol. A [PWA böngészőteszt](../../tests/e2e/pwa.spec.ts)
   telepítési erőforrásokat, offline működést és frissítést vizsgál, nem kézbesítést.
   Nem történt valódi küldés vagy telepített eszközös release-próba.

Összesen 7/7 célzott helyi próba sikeres. A [Phase 13](PHASE_13_DEPLOYMENT_ENVIRONMENT_VALIDATION.md)
valódi transaction pooler korlátozása változatlan. A hiányzó bizonyítékokat
nem helyettesítik a komponenspróbák. Phase 15 nem indult.
