import { expect, it } from "vitest";
import sitemapSlugs from "@/data/neetcode-sitemap-slugs.json";
import { NEETCODE_150 } from "@/lib/neetcode";

it("links every NeetCode 150 problem to a page in the neetcode.io sitemap", () => {
  const known = new Set(sitemapSlugs);
  const missing = NEETCODE_150.map((p) => p.neetcode_slug).filter((slug) => !known.has(slug));
  expect(missing).toEqual([]);
});
