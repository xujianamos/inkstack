import { describe, expect, it } from "vitest";
import {
  GRADIENT_PALETTE,
  buildGradientCover,
  gradientCss,
  isGradientCover,
  isValidCoverValue,
  parseGradientCover,
  randomGradientColors,
} from "./cover";

describe("gradient cover helpers", () => {
  it("builds and parses gradient cover strings case-insensitively", () => {
    expect(buildGradientCover({ from: "#FF7E5F", to: "#FEB47B" })).toBe(
      "gradient:#ff7e5f,#feb47b",
    );
    expect(parseGradientCover("gradient:#FF7E5F,#FEB47B")).toEqual({
      from: "#ff7e5f",
      to: "#feb47b",
    });
    expect(parseGradientCover("  gradient:#112233,#aabbcc ")).toEqual({
      from: "#112233",
      to: "#aabbcc",
    });
  });

  it("rejects malformed gradient values", () => {
    expect(parseGradientCover(null)).toBeNull();
    expect(parseGradientCover("")).toBeNull();
    expect(parseGradientCover("#ff7e5f,#feb47b")).toBeNull();
    expect(parseGradientCover("gradient:#fff,#000")).toBeNull();
    expect(parseGradientCover("gradient:#ff7e5f,#feb47b,#000000")).toBeNull();
    expect(parseGradientCover("gradient:red,blue")).toBeNull();
    expect(isGradientCover("gradient:#ff7e5f,#feb47b")).toBe(true);
    expect(isGradientCover("https://cdn.example.com/a.png")).toBe(false);
  });

  it("produces a css linear-gradient only for gradient covers", () => {
    expect(gradientCss("gradient:#112233,#aabbcc")).toBe(
      "linear-gradient(135deg, #112233, #aabbcc)",
    );
    expect(gradientCss("https://cdn.example.com/a.png")).toBeNull();
    expect(gradientCss("")).toBeNull();
  });

  it("picks palette entries with an injectable rng and clamps bounds", () => {
    expect(randomGradientColors(() => 0)).toEqual(GRADIENT_PALETTE[0]);
    expect(randomGradientColors(() => 0.999999)).toEqual(
      GRADIENT_PALETTE[GRADIENT_PALETTE.length - 1],
    );
    expect(randomGradientColors(() => 1)).toEqual(
      GRADIENT_PALETTE[GRADIENT_PALETTE.length - 1],
    );
    expect(randomGradientColors(() => -1)).toEqual(GRADIENT_PALETTE[0]);
  });

  it("validates cover values allowing images, relative paths and gradients only", () => {
    expect(isValidCoverValue("")).toBe(true);
    expect(isValidCoverValue("  ")).toBe(true);
    expect(isValidCoverValue("/images/cover.svg")).toBe(true);
    expect(isValidCoverValue("https://cdn.example.com/a.png")).toBe(true);
    expect(isValidCoverValue("gradient:#ff7e5f,#feb47b")).toBe(true);

    expect(isValidCoverValue("ftp://cdn.example.com/a.png")).toBe(false);
    expect(isValidCoverValue("javascript:alert(1)")).toBe(false);
    expect(isValidCoverValue("gradient:red,blue")).toBe(false);
    expect(isValidCoverValue("cdn.example.com/a.png")).toBe(false);
  });
});
