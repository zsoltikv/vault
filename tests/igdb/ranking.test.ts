import { expect, it } from "vitest";
import { rankGamePage } from "../../src/features/archive/igdbCatalog";

it("moves normalized exact titles first without changing canonical IDs or relative order", () => {
  const games = [
    { id: 11, title: "Game: Café Noir II" },
    { id: 9, title: "CAFÉ  NOIR" },
    { id: 4, title: "Café Noir: Deluxe" },
    { id: 61, title: "Cafe\u0301 Noir" },
    { id: 78, title: "Cafe Noir" },
  ].map((game) => ({ ...game, releasedAt: null, cover: null }));
  expect(rankGamePage(games, "  Café Noir  ").map((game) => game.id)).toEqual([
    9, 61, 11, 4, 78,
  ]);
  expect(games.map((game) => game.id)).toEqual([11, 9, 4, 61, 78]);
});
