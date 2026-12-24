// Shared by the authenticated catalog and the manual and scheduled ORACLE readers.
export function igdbPost(
  fetcher: typeof fetch,
  clientId: string,
  token: string,
  path: "games" | "release_dates" | "external_games",
  body: string,
) {
  return fetcher("https://api.igdb.com/v4/" + path, {
    method: "POST",
    headers: {
      "Client-ID": clientId,
      Authorization: "Bearer " + token,
      Accept: "application/json",
      "Content-Type": "text/plain",
    },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  });
}
