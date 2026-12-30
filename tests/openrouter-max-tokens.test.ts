import { afterEach, describe, expect, it } from "vitest";
import { maxTokens } from "../lib/clients/openrouter";

describe("OPENROUTER_MAX_TOKENS", () => {
  afterEach(() => { delete process.env.OPENROUTER_MAX_TOKENS; });
  it("defaults to 4096, so OpenRouter does not reserve the model's whole completion budget", () => {
    delete process.env.OPENROUTER_MAX_TOKENS;
    expect(maxTokens()).toBe(4096);
    process.env.OPENROUTER_MAX_TOKENS = " ";
    expect(maxTokens()).toBe(4096);
  });
  it("accepts an integer in range", () => {
    process.env.OPENROUTER_MAX_TOKENS = "1024";
    expect(maxTokens()).toBe(1024);
  });
  it("refuses a value that is not an integer from 256 to 128000", () => {
    for (const v of ["abc", "0", "100", "1e9", "2048.5", "-1"]) {
      process.env.OPENROUTER_MAX_TOKENS = v;
      expect(() => maxTokens()).toThrow(/OPENROUTER_MAX_TOKENS/);
    }
  });
});
