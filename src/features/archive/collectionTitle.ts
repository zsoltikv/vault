const titleCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

export const compareCollectionTitles = titleCollator.compare;
