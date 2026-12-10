# IGDB — Phase 5A éles beállítás és ellenőrzés

Az alábbi lépéseket csak külön éles jóváhagyás után végezd el. A GitHub Pages telepítése nem állít be Supabase-titkokat, nem futtat migrációt, és nem telepíti az Edge Functiont.

Ez az útmutató az első Phase 5A telepítést dokumentálja; meglévő környezetben ne futtasd újra a korábbi migrációkat. Az aktív IGDB-katalógust a My Collection és a Steam-leképezés használja. A Phase 10 frissítése IGDB v7 verzióként élesítve lett; lásd az [éles ellenőrzési eredményeket](PROGRESS.md#phase-10b--production-rollout-and-acceptance).

## 1. Twitch-alkalmazás és Supabase-titkok

1. Kapcsold be a kétlépcsős azonosítást a Twitch-fiókodban. A [Twitch Developer Console](https://dev.twitch.tv/console/apps) **Applications → Register Your Application** oldalán adj egyedi nevet az alkalmazásnak. Az **OAuth Redirect URLs** mezőbe add hozzá a `http://localhost` címet: az IGDB nem használja ezt a visszahívást. Válassz kategóriát (például **Application Integration**) és **Confidential** kliensfajtát, majd hozd létre az alkalmazást.
2. A **Manage** oldalon másold ki a **Client ID** értéket, majd **New Secret** alatt generálj **Client Secret** értéket. Ellenőrizd az [IGDB nem kereskedelmi használati feltételeit és regisztrációs útmutatóját](https://api-docs.igdb.com/#account-creation).
3. A cél Supabase-projekt **Edge Functions → Secrets** oldalán hozz létre két bejegyzést: `IGDB_CLIENT_ID` = Twitch Client ID, `IGDB_CLIENT_SECRET` = Twitch Client Secret. Ne legyenek `VITE_` előtagú változók, GitHub Pages buildváltozók vagy fájlba, chatbe, naplóba másolt értékek. Az Edge automatikusan biztosítja a `SUPABASE_URL`, `SUPABASE_ANON_KEY` és `SUPABASE_SERVICE_ROLE_KEY` értékeket; ezeket ne másold ki. A funkció [form-kódolt Client Credentials POST-tal](https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/#client-credentials-grant-flow) kér app tokent; nincs Twitch-bejelentkezés a böngészőből.

## 2. Éles adatbázis mentése és migrálása

1. A repó gyökeréből jelentkezz be és ellenőrizd a projektet. A helyőrzőbe a Supabase Dashboard **Project Settings** oldalán látható pontos éles projektazonosítót helyettesítsd; adatbázis-jelszót csak interaktív kérésre adj meg.

   ```sh
   npx supabase@2 login
   npx supabase@2 link --project-ref '<production-project-ref>'
   npx supabase@2 migration list --linked
   ```

2. A mentés idejére szüneteltesd a gyűjtemény írásait. Ha elérhető, a Dashboard **Database → Backups** alatt ellenőrizd a visszaállítható mentést. Az [hivatalos CLI mentési és visszaállítási eljárás](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) szerint készíts külön szerepkör-, séma- és adatmentést a repón kívüli, védett helyre (a CLI dump Docker-környezetet igényel):

   ```sh
   umask 077
   vault_backup_dir="$(mktemp -d "$HOME/vault-pre-igdb.XXXXXXXX")"
   npx supabase@2 db dump --linked --role-only -f "$vault_backup_dir/roles.sql"
   npx supabase@2 db dump --linked -f "$vault_backup_dir/schema.sql"
   npx supabase@2 db dump --linked --data-only --use-copy -f "$vault_backup_dir/data.sql"
   npx supabase@2 db dump --linked --schema supabase_migrations -f "$vault_backup_dir/migration-history.sql"
   npx supabase@2 db dump --linked --schema supabase_migrations --data-only --use-copy -f "$vault_backup_dir/migration-history-data.sql"
   ```

   Csak sikeres mentés után folytasd; ellenőrizd helyben, hogy a VAULT táblák, az owner-regisztrációs védelem és a szükséges Auth-adatok visszaállíthatók. A CLI kizárhat kezelt sémarészeket; az Auth-sémában lévő VAULT trigger visszaállításához tartsd meg a privát core migrációt is. Éles visszaállítás helyett külön környezetben próbáld ki a mentést. A mentés nem helyettesíti a szolgáltatásbeállítások és a titkok külön kezelését; ne commitold és ne oszd meg a dumpot.

3. Futtasd az előnézetet:

   ```sh
   npx supabase@2 db push --linked --dry-run
   ```

   Ha még egyik Phase 5A migráció sem futott, csak a [context migráció](../supabase/migrations/202612080001_collection_contexts.sql) és az [IGDB metadata migráció](../supabase/migrations/202612080002_igdb_metadata.sql) jelenhet meg, ebben a sorrendben. Ha az első már alkalmazva van, csak az IGDB migrációt várd. Hiányzó korábbi migrációs bejegyzés vagy több szolgáltatóhoz tartozó régi játék esetén állj meg: ne állítsd át a migrációtörténetet sémaegyezés nélkül, és ne vond össze a játékokat.

4. A lista egyezése és tulajdonosi jóváhagyás után:

   ```sh
   npx supabase@2 db push --linked
   npx supabase@2 migration list --linked
   npx supabase@2 functions deploy igdb --project-ref '<production-project-ref>'
   ```

   A funkció `verify_jwt = false` beállítása csak a régi gateway-ellenőrzést kapcsolja ki. A handler minden olvasás és írás előtt a célprojekt Auth szerverével ellenőrzi a bearer tokent, és ugyanazzal a felhasználóval hívja az owner RPC-t. A szerveroldali szolgáltatási kulcs kizárólag a normalizált katalógusadat írására szolgál.

## 3. Élő ellenőrzés telepítés után

- A `/functions/v1/igdb?op=search&query=Portal` végpont hiányzó vagy lejárt/érvénytelen bearerrel adjon 401-et. Érvényes nem tulajdonosi token adjon 403-at; ehhez ne nyiss meg éles regisztrációt, használd a tesztkörnyezetet.
- Indítsd a VAULT helyi Vite szerverét `http://localhost:5173/vault/` címen normál publikus Supabase-konfigurációval, jelentkezz be tulajdonosként, majd a helyi oldal böngészőkonzoljában:

  ```js
  const igdb = await import("/vault/src/services/igdb.ts");
  const page = await igdb.searchGames("Portal");
  const game = await igdb.gameDetails(page.results[0].id);
  console.table([
    { id: game.id, title: game.title, releasedAt: game.releasedAt },
  ]);
  ```

  Ellenőrizd a kanonikus azonosítót, dátumot, borítót, grafikát és a hiányzó mezők jelölését. Külön jóváhagyott íráspróbán futtasd az `await igdb.refreshGameMetadata(game.id)`, majd az `await igdb.savedGameMetadata(game.id)` hívást. Csak az IGDB katalógussor változhat; nem jöhet létre gyűjteményi rekord, tulajdonlás vagy platformstátusz.

## Korlátok és Steam-leképezés

A keresés 20 találatot ad, legfeljebb 25 oldallal; az idézőjel, pontosvessző, fordított perjel és vezérlőkarakter nem elfogadott. A worker legfeljebb 100 sikeres keresést tárol öt percig, 4 függő kérést kezel, valamint gördülő ablakban legfeljebb 4 IGDB-kérést indít másodpercenként és 40-et percenként. A 429-es válasz rövid szünetet kapcsol be; a korlát példányonkénti, nem globális. Tokenkérés és adatbázisírás legfeljebb 5, IGDB-kérés legfeljebb 6 másodpercig futhat. A kép URL-je kizárólag az [IGDB CDN](https://api-docs.igdb.com/#images) engedélyezett sablonjából és ellenőrzött képazonosítóból épül.

Az [External Game](https://api-docs.igdb.com/#external-game) mezőiből a válasz `{ sourceId, uid }` katalógusjelölteket ad; az ismétlődő párokat kiszűri. A Steam-import az [External Game Source](https://api-docs.igdb.com/#external-game-source) katalógusában ellenőrzi a Steam forrásazonosítót, nem az elavult `category` mezőre, URL-re vagy címre hagyatkozik. Csak az ellenőrzött Steam-forrás és a pozitív numerikus AppID pontos egyezése lehet leképezési jelölt. Hiányzó vagy többértelmű egyezésnél megmarad az önálló Steam-rekord; a kézi vagy a történeti Xbox-rekord nem változik. A közös IGDB-azonosító kizárólag a katalógusadat megosztására szolgál.
