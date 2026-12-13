import { useLayoutEffect, type RefObject } from "react";

export function useCollectionEntrance(
  results: RefObject<HTMLElement | null>,
  revision: string,
) {
  useLayoutEffect(() => {
    const list = results.current;
    if (!list) return;
    // Alternate CSS animation names to supersede the previous entrance without
    // replacing any nodes. Appending a batch leaves the current name untouched.
    list.dataset.entrance =
      list.dataset.entrance === "alternate" ? "initial" : "alternate";
  }, [results, revision]);
}
