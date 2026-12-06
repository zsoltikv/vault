import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { App } from "./App";
vi.mock("../services/client", () => ({ client: null }));

it("presents a preview of the three collection spaces, not a signed-in library", () => {
  const html = renderToStaticMarkup(<App />);
  for (const label of ["Foundation preview", "Movies", "TV Shows", "Games"])
    expect(html).toContain(label);
  expect(html).not.toContain("<form");
});
