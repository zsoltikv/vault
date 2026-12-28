import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { App } from "./App";
vi.mock("../services/client", () => ({ client: null }));

it("renders the public Origin without exposing the private workspace", () => {
  const html = renderToStaticMarkup(<App />);
  for (const label of [
    "Foundation preview",
    "Everything leaves a <em>trace.</em>",
    "film",
    "television",
    "games",
  ])
    expect(html).toContain(label);
  expect(html).not.toContain("<form");
  expect(html).not.toContain("Collection statistics");
  expect(html).not.toContain("Backup &amp; Restore");
});
