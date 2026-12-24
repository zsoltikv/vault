# ORACLE — helyi operátori kézikönyv

**Hatókör:** kizárólag izolált, szintetikus PostgreSQL 17 labor a
[0024 migrációval](../../supabase/migrations/202612240024_oracle_lifecycle.sql).
Nem telepítési útmutató. Nincs automatikus futtatás vagy törlési parancs.
Az archívum nem helyettesíti a teljes privát sémamentést.

Az alábbiak külön végrehajtható psql-részletek, **nem egyben futtatandó
szkript**. A kettőspontos változók értékeit a jóváhagyott helyi esetből
kell megadni. A target run- vagy batch-UUID, a request az adott művelethez
egyszer kiosztott UUID, az evidence a független bizonyíték azonosítója.
Ne generálj bizonyítékot egy hiányzó vizsgálat pótlására. Ne adj át
jelszót, nyers provider-adatot vagy hozzáférési tokent.

## 1. Kapcsolat, jogosultság és felderítés

Csak előre létrehozott külön laborlogin használható, amely tagja a
vault_oracle_operator NOLOGIN szerepnek, nem writer és nem privilegizált.
Ne használd a séma tulajdonosát döntéshozóként. Ellenőrizd a céladatbázist
és a primary folytonosságát az üzemeltetési bizonyítékok alapján is.

```sql
select current_database(), session_user, current_user, pg_is_in_recovery();
begin read only;
select * from vault_oracle.operation_queue
where issue <> 'completed' order by run_id, position, batch_id limit 100;
select vault_oracle.storage_report();
commit;
```

A lekérdezés első 100 találatot mutat; további oldalhoz folytasd a rendezést
és lapozz ugyanabban a konzisztens pillanatképben. A lezárt runokhoz szűrj
issue = 'completed' értékre. Az unassigned önálló régi batch is lehet:
**soha ne párosíts azonos elemszám, közeli időpont vagy hasonló tartalom
alapján**. A missing-slot és unproven-link vizsgálatot igényel.
A partial-plan csak az eredeti teljes bemenettel, UUID-val és limitekkel,
a [registerRun](../../server/oracle/run.ts) útján egészíthető ki.

## 2. Bizonyítékgyűjtés és retention dry-run

```sql
begin read only;
select vault_oracle.retention_plan(:'target'::uuid) as plan \gset
select jsonb_pretty(:'plan'::jsonb);
select :'plan'::jsonb->>'fingerprint' as expected,
       :'plan'::jsonb#>>'{manifest,sha256}' as root \gset
select seq, at, actor, action, target, reason, evidence, prior_state, next_state, result
from vault_oracle.operator_log where target=:'target'::uuid order by seq desc limit 50;
commit;
```

A tervet és a root értéket külön, megbízható esettörténetben rögzítsd.
A fingerprint az engedélyezett állapothoz köt, **nem felhasználóazonosítás**.
Az inspectedAt nem része a fingerprintnek. A plan nem hívja a Phase 11
inspectRun műveletét, mert az bizonyos esetekben állapotot változtat.

- Aktív lease: ne vedd át. Lejárat nem bizonyít rollbacket. Ellenőrizd a
  futtató leállását, a primaryt, a tartós prefixet, az attempts értéket és a
  nyugtákat. Csak azonos runon, kifejezetten kezdeményezett Phase 11
  folytatás jöhet szóba. A korábbi próbát a zárolt egyeztető ellenőrzi.
- Eltérő kapcsolat, sérült csomag, hiányzó nyugta, inconsistent-stream,
  exhausted budget vagy ismeretlen eredmény: állj meg. Ne gyárts új
  run/batch UUID-t. Ne módosíts állapotot vagy számlálót SQL-lel.
- A prefixReceipt kizárólag az előző, tartósan előrelépett pozícióról szól.
  Nem bizonyítja a következő próbát. A nextReceipt önmagában nem igazolja
  a tartalom egyezését. Korábbi vagy cserélt primary esetén külön igazolás kell.

## 3. Döntés és végrehajtás

A terv elolvasása után külön válassz engedélyezett műveletet és indokkódot:

| action        | reason                  | Előfeltétel és hatás                                                                                                                                     |
| ------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| hold          | insufficient-evidence   | További vizsgálat naplózása; nem old fel review-t, nem állít le aktív workert.                                                                           |
| record-commit | checkpoint-proven       | Tartós prefix, nyugta, nulla függő próba, elfogadott állapot. Nem léptet újabb kurzort.                                                                  |
| rollback      | fenced-primary-rollback | **Batch** a target. Első próbás commit-unknown, igazolt rollback és folytonos primary, megszűnt régi futtató. Nincs egyező nyugta vagy azonos/újabb fej. |
| resume-ready  | continuity-verified     | Biztonságosan megszakított állapot, nincs nyitott próba vagy külön igazolt rollback. Csak döntési napló, nem indít futást.                               |
| archive       | preserve-completed      | **Run** a target; eligible = true. Új, ellenőrzött másolat, nem törlés.                                                                                  |

Kizárólag jóváhagyott döntés után, READ COMMITTED, autocommit bekapcsolva,
egyetlen utasításként. Ne foglald külső, később visszagörgetett tranzakcióba:
az elutasítások naplózása is commitot igényel.

```sql
select vault_oracle.operate(:'request'::uuid, :'action', :'target'::uuid,
  :'expected', :'reason', :'evidence'::uuid);
```

A rollback nem azonos a feldolgozás újraindításával. A batch interrupted
vagy elfogyott keret esetén failed lehet. Olvasd vissza a run és a batch
tervét, az auditot és mindkét számlálót. Biztonságos folytatás esetén a
megbízható szerver a meglévő [runSeries](../../server/oracle/run.ts)
műveletet hívhatja meg külön. A writer önmagában nem jogosult review
feloldására. A hold nem technikai leállítókapcsoló.

## 4. Elveszett válasz, hiba vagy konkurens döntés

```sql
select seq,at,actor,action,target,plan_hash,reason,evidence,prior_state,next_state,result
from vault_oracle.operator_log where request_id=:'request'::uuid order by seq;
```

**Először olvasás, nem újraírás.** Alkalmazott műveletnél egyezzen az
azonosító, szereplő, terv, indok, bizonyíték és tényleges állapot. Archívumnál
ellenőrizd a lenyomatot is. Az already-applied a korábbi sikerre utal.
A napló hiánya nem rollback-bizonyíték. Ellenőrizd, megszűnt-e a tranzakció
és ugyanaz-e a primary. Bizonytalanságnál manuális vizsgálat; nincs vak retry.
A busy, stale-plan és request-conflict nem siker. Új vizsgálat, új terv és
külön döntés szükséges. A denied és rejected esetén az identitást és a
bizonyítékot kell ellenőrizni, nem az ACL-t lazítani.

## 5. Integritás és elkülönített visszaállítás

```sql
select vault_oracle.verify_package(:'target'::uuid, :'root');
```

Csak a **másolás előtt** rögzített, megbízható root használható. Hamis
eredmény esetén ne állíts vissza, ne írj felül, ne törölj. A laborban a
[tesztelt átviteli eljárás](../../tests/database/release-lifecycle-scale.mjs)
külön, üres karanténadatbázist használ: megbízható séma és szerepek, majd
kizárólag az archive_catalog és archive_parts együttes adatmentésének
betöltése. Az izolált cél kapacitássorát a laboradmin a betöltött részek
tényleges logikai méretével inicializálja. A dumpot ne futtasd ismeretlen
forrásból. Nincs import az üzleti táblákba.

A karanténban, ugyanazzal a run UUID-val és független root értékkel:

```sql
begin read only;
select vault_oracle.restore_plan(:'target'::uuid, :'root') as restore_plan \gset
select jsonb_pretty(:'restore_plan'::jsonb);
commit;
```

Csak verified = true és state = empty esetén, új, kifejezetten jóváhagyott
restore requesttel:

```sql
select vault_oracle.operate(:'request'::uuid,'restore',:'target'::uuid,
  :'restore_plan'::jsonb->>'fingerprint','isolated-verification',:'evidence'::uuid,:'root');
select vault_oracle.verify_package(:'target'::uuid, :'root', true);
select vault_oracle.storage_report();
```

Egyeztesd a darabszámokat és az auditot. A restored_parts ellenőrzött
rekonstrukció, **nem** végrehajtható run. Katasztrófa-helyreállításhoz a
[teljes privát mentés](../BACKUP_RESTORE.md) szükséges.

## 6. Kapacitás

A jelentés fizikai relációméretei már tartalmazzák az indexeket. A
manifest_bytes és copy_bytes logikai keretek. Betelés esetén állítsd le
az új felvételt; nincs automatikus felszabadítás. A set-limit a globális
manifestkeret, a set-copy-limit a másolati keret módosítása. A target az
érintett run vagy batch, a bytes bájtban megadott, vizsgált új keret.
A külön döntés előtt ellenőrizd az adatbázis, WAL, ideiglenes fájlok és
mentések tényleges helyigényét.

```sql
select vault_oracle.retention_plan(:'target'::uuid, :'bytes'::bigint) as proposal \gset
select jsonb_pretty(:'proposal'::jsonb);
```

Jóváhagyás után, kizárólag a fenti két action egyikével:

```sql
select vault_oracle.operate(:'request'::uuid,:'action',:'target'::uuid,
  :'proposal'::jsonb->>'fingerprint','capacity-reviewed',:'evidence'::uuid,
  null,:'bytes'::bigint);
select vault_oracle.storage_report();
```

A kvóta emelése nem növeli a fizikai szabad helyet. A review-t, a retry- és
execution-keretet nem szabad kapacitáskezelésként módosítani.

## 7. Phase 13 — környezeti kapu és leállás

Kizárólag helyi labor. A [preflight](../../server/oracle/preflight.ts)
nem csatlakozik magától, nem kap URL-t és nem migrál. A tesztelt hívás:
`deploymentPreflight(db.sql, {mode: "direct", poolSize: 1, primaryPin, snapshot})`.
A db.sql a külön laboradmin psql-olvasója, nem a writer. Az SQL-sablon
nem önálló psql-fájl. A tiszta, eldobható labor ellenőrzése és a
jogosultsági hibainjektálás **külön teszt**, nem meglévő adatbázis javítása:

```sh
node --experimental-strip-types --test --test-reporter=spec tests/database/release-principals.native.mjs
```

1. **Fagyaszd be az írást.** A régi writer, az operátori műveletek és
   minden versengő útvonal legyen leállítva. Kizárólag igazolt, nyugalmi
   forráson rögzíts külső referenciát a captureEvidence segítségével.
   A pin az induló példányt azonosítja, a snapshot a 12 tábla tartalmát.
   Ne fogadj el önmagával összehasonlított célt. A JSON-kimenet maszkolt,
   nem bizonyítéktár. A laborban csak memóriában tartjuk a referenciát.
2. **DB-kiesés:** ne indíts új run-t, ne nullázz számlálót. Zárd le a
   runtime-ot, tedd félre a hibás kapcsolatot. A helyreállás után új
   kapcsolaton ellenőrizd az identitást, az írási módot és a folytonosságot.
   **Pooler-kiesés:** ürítsd a klienseket, ne válts észrevétlenül másik
   végpontra. A transaction és statement mód jelenleg BLOCKED; újraindult
   pooler sem igazolható a direkt labor tesztjével.
3. **Elveszett COMMIT-válasz:** előbb azonosítsd a forrást. Vesd össze a
   run, pozíció, digest, prefix, attempts, executions, retries, lease és
   history értékeit a nyugtával, snapshot-hashsel, fejjel és eseményekkel.
   Csendes revíziónál nem kell esemény. Hiányzó nyugta nem rollback.
   Döntésnél ugyanazt a requestet és a naplót keresd (4. pont).
   Eltérésnél review; nincs újraküldés, új UUID vagy közvetlen SQL-javítás.
4. **Restart, primaryváltás vagy restore:** előbb bizonyítsd a régi író
   kizárását. Új célon állítsd helyre a külön loginokat és tagságokat is;
   a séma-dump nem ment klaszterszerepeket. Ellenőrizd a migrációkat, ACL,
   RLS, audit, archív gyökér és kvóták egyezését. Az új pin külön jóváhagyást
   igényel; az összevetéshez továbbra is az utolsó igazolt forrás snapshotja
   kell. Régi mentés, hiányzó későbbi commit, nem teljes külső bizonyíték
   vagy elérhető régi író esetén kötelező megállni. A review ilyenkor
   környezeti tiltás, nem írás a gyanús adatbázisba.
5. **Resume:** BLOCKED esetén tilos. WARN esetén vizsgáld ki az alacsony
   tartalékot és minden review-t vagy lejárt lease-t. PASS sem indít
   feldolgozást. Csak igazolt célon, friss runtime-mal, az eredeti run
   azonosítójával, érvényes kerettel, aktív holder nélkül és egyeztetett
   próbával jöhet szóba kézi folytatás. A 2–3. pont döntési szabályai
   változatlanok. Nem igazolt folytonosságot a lease lejárata nem old fel.

Az üres labor PASS riportjának és a szándékosan hibás állapotok elutasításának
külön ellenőrzése az integrációs gyökérből:

```sh
node --experimental-strip-types --test --test-reporter=spec --test-name-pattern='environment: read-only preflight' tests/database/release-runtime.native.mjs
```

A vizsgáló egyedi, szintetikus klasztert hoz létre és a végén leállítja.
Nem használható külső URL-lel. Az inspection-unavailable ugyanúgy megállási
feltétel, mint a continuity-review. A runtime konfigurációjában connectionMode
csak direct lehet, a primaryPin egy előzetesen jóváhagyott inkarnációt jelöl.
A runtime unblocked értéke csak azt jelzi, hogy még nem lépett működésbe
a helyi tiltás; nem helyettesíti a fenti független ellenőrzéseket.

### Phase 13 elfogadási határa

A [zárójelentés](PHASE_13_DEPLOYMENT_ENVIRONMENT_VALIDATION.md) csak a
helyi direkt útvonalat fogadja el. A két direkt backend váltogatása és az
50 000 tételes direkt mérés nem valódi transaction pooler próba.
A pooleres útvonal maradjon BLOCKED. Külön engedélyezett, izolált laborban
a [Phase 9](PHASE_9_POOLER_DEPLOYMENT_ARCHITECTURE.md) szerint igazold a
tényleges tranzakciókiosztást, mindkét TLS-szakaszt, a loginok és állapotok
elkülönítését, a kimerülés, restart és elveszett COMMIT-válasz kezelését.
Rögzítsd a pooler verzióját, módját és a mért eredményeket titkok nélkül.
Ez önmagában nem engedélyezi a Phase 14 pilotot.

## 8. Kiadási értesítések

A 0025 az 1–7. pontban tárgyalt helyi 0024 labor kiegészítése. Offline ellenőrzés:
`node --experimental-transform-types --test tests/database/oracle-delivery.native.mjs`.
Nem igényel titkot, Supabase-stacket vagy hálózati hozzáférést a szolgáltatókhoz.

- Alaphelyzetben nincs időzítés. A vault-push Edge környezetében szükséges a
  meglévő VAPID és Push konfiguráció, az IGDB_CLIENT_ID és IGDB_CLIENT_SECRET
  szerveroldali átadása (az igdb funkció saját .env fájlja itt nem érvényes),
  külön VAULT_RELEASE_SECRET és VAULT_PUSH_RETRY_SECRET. A VAULT_RELEASE_ENABLED
  csak engedélyezett bevezetéskor lehet true. VAULT_STEAM_STORE_VERIFIED csak
  az áruházi használat és a célpiac igazolása után lehet true.
- Külön jóváhagyás után: pg_cron, pg_net, Vault és extensions.hmac ellenőrzése,
  vault_release_url (projekt eredete), vault_release_secret és vault_push_retry_secret
  egyeztetése. Az [operátori SQL](../../supabase/operations/enable_oracle_delivery.sql)
  session-szintű vault.approve_release_schedule=yes nélkül elutasít. Nem migráció.
  Ne duplázd a már működő általános retry tickeket. A két aláírás nem felcserélhető.
- Percenként legfeljebb három esedékes játék, sorosan, 30 s után nincs új felvétel.
  Célintervallum 6 óra, nem SLA. Egy játék 50 s foglalást kap. Hiba után
  10–320 perc visszalépés, 429-nél közös várakozás. A release_clock,
  release_watch és release_log sorok mutatják az állapotot. A push_test_deliveries
  release_id mezője köti a küldést a naplóhoz. Csak aggregált állapotot exportálj.
  A Push 5 perces TTL és három kísérlet korlátja marad. Bizonytalan küldést
  nem ismétlünk; szolgáltatói elfogadás nem kézbesítési igazolás.
- [Leállítás](../../supabase/operations/disable_oracle_delivery.sql), Edge kapcsoló
  kikapcsolása, folyamatban lévő küldések kivárása, majd szükség esetén
  [adatmegőrző rollback](../../supabase/operations/rollback_oracle_delivery.sql).
  Újraengedélyezéshez ismételt feliratkozási döntés kell. Visszaállításkor
  korábbi függő küldést ne játssz újra.
