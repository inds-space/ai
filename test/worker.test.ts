import { describe, expect, it } from "vitest";
import { modelMatchesPrivacy } from "../src/ai";
import { splitDiscordContent } from "../src/discord";

describe("privacy and Discord output guards", () => {
  it("keeps privacy lists exact and preserves long answers", () => {
    expect(modelMatchesPrivacy(1, true)).toBe(true);
    expect(modelMatchesPrivacy(0, true)).toBe(false);
    const answer = "x".repeat(8001);
    const chunks = splitDiscordContent(answer);
    expect(chunks.every((chunk) => chunk.length <= 3900)).toBe(true);
    expect(chunks.join("")).toBe(answer);
  });
});
