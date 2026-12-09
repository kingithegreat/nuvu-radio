import { describe, expect, it } from "vitest";
import { wordSimilarity } from "@/lib/trigram";

describe("demo-mode trigram search (mirrors pg_trgm)", () => {
  it("A5: 'stretlight' matches 'Streetlight Records' strongly", () => {
    expect(wordSimilarity("stretlight", "Streetlight Records")).toBeGreaterThan(0.8);
  });
  it("does not match unrelated names", () => {
    expect(wordSimilarity("stretlight", "Tide Line")).toBeLessThan(0.3);
  });
});
