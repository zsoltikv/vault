# ORACLE — production elfogadás · 2026-12-24

**PARTIALLY ACCEPTED** — a backend és az ütemezett IGDB-megfigyelés működik.
A fizikai eszközös kézbesítés és egy természetes dátumváltozás nem igazolt.

## Kiadás

- [PR #10](https://github.com/zsoltikv/vault/pull/10): az integráció
  df2c7befe62a21a3ea5d57dcc30e0bbec0395f02, a main kiadási commitja
  9df9a8bf66dad18c72b6035dd6ca8713d1e689a9. A két fa azonos.
  A korábbi feature munkafa 63 módosított vagy új fájljának hash-e változatlan.
- [PR CI](https://github.com/zsoltikv/vault/actions/runs/51680164825):
  414/414 Vitest, 113 sikeres Playwright, 1 tervezett WebKit-kihagyás.
- [Main CI és Pages](https://github.com/zsoltikv/vault/actions/runs/51681475635):
  format, lint, 414/414 teszt, build, 113 sikeres E2E, 1 tervezett kihagyás,
  sikeres deploy. A [nyilvános worker](https://zsoltikv.github.io/vault/sw.js)
  verziója d0a4282604df53e376e6, a generált fejléc után bájtra egyezik a
  kiadással. Friss Chromium és iPhone WebKit munkamenet: HTTP 200, nulla
  oldalhiba, aktív worker, nincs várakozó verzió.

## Hosted Supabase

- A Pages és a kapcsolt production projekt egyezett. A 18 előzmény verziója
  pontosan egyezett az 0017-ig tartó helyi lánccal; történeti 0015 nélkül.
  Visszagörgetett teljes próba után az 0018–0025 és a migrációs napló együtt,
  egy tranzakcióban került be. Visszaolvasva 26 sor, utolsó 202612240025.
  Nem minden migráció ismételhető: az előzményellenőrzés tiltja az újrafuttatást.
- 12 ORACLE és 3 privát release-tábla RLS-sel, közvetlen böngészős hozzáférés
  nélkül; 13 ORACLE policy, nincs érvénytelen ORACLE index. Mindkét új
  release-index érvényes. A beállítás owner-ellenőrzött, a feldolgozó és
  küldő RPC-k a kliensszerepeknek nem végrehajthatók. A két ORACLE szerep
  nem login, nem superuser, nincs RLS-megkerülés.
- Mentés: a négy lecserélt függvény definíciója és ACL-je, valamint a korábbi
  Edge-források elkülönített, korlátozott helyi mentésben. Teljes adatbázis-
  mentés vagy visszaállítási pont nem igazolt, PITR nincs. Hiba esetén
  [leállítás](../../supabase/operations/disable_oracle_delivery.sql), a küldések
  kivárása, majd [adatmegőrző rollback](../../supabase/operations/rollback_oracle_delivery.sql).
  A 0025 visszaállítása és ismétlése izolált PostgreSQL-en tesztelt.
- IGDB v10 és vault-push v3 aktív. A visszatöltött TypeScript-források
  megegyeztek a kiadással. A két külön aláíró titok beállítása után a
  hitelesített release és retry hívás 200, az aláíratlan hívások 401.
  Az első stdin-alapú konfiguráció nem írt titkot; a megismételt beállítás
  és mindkét aláírás ellenőrzése sikerült.

## Éles megfigyelés és kézbesítés

- Két percenként futó, postgres tulajdonú feladat: vault-release-check és
  vault-release-retry. Nincs másik Push-ütemező. A mintavételkor mindkettőnél 12 sikeres, 0 hibás futás.
  Munka nélkül nem hívják az Edge-et. Sorzár, tick-ellenőrzés, 50 másodperces
  foglalás, generáció és eszközönkénti egyedi index védi a feldolgozást.
- Az első kézi próba a várakozási ablakban nem vett fel munkát. Utána egy
  aláírt kézi és egy cron által indított valós IGDB-próba egy-egy napra pontos,
  világméretű konzolos alapállapotot mentett. Mindkét próbafigyelés kikapcsolva.
  Két verified naplóbejegyzés, nulla változás, nulla release-küldés.
  Az adminisztratív próba nem helyettesít egy bejelentkezett tulajdonosi UI-próbát.
- A Steam Store appdetails kikapcsolva, hívás nélkül. Az IGDB régió és dátum
  nem bizonyít Steam-kiadást. A platform- és régióütközés, opt-in/out, replay,
  párhuzamosság, retry, 410/429, payload és játékoldali navigáció részletes
  [helyi bizonyítékai](ORACLE_FINAL_ACCEPTANCE.md) nem élő változások.
- Hosted tranzakciós próba: ismételt tesztkérés, egyszeri foglalás és
  tesztpayload elkülönítése sikeres, visszagörgetve, hálózati küldés nélkül.
  Két nem lejárt feliratkozás van. A kijelölt saját teszteszköz megerősítése
  hiányzik, ezért nem küldtünk próbát. A tényleges elérhetőség, megjelenítés
  és kattintás nem igazolt. A teszt a Settings nézetet nyitja; játékoldali
  éles navigációt csak valódi release-értesítés igazolhat.
