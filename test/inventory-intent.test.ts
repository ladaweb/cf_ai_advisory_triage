import { describe, expect, it } from "vitest";
import { isInventoryQuestion } from "../src/inventory-intent";

const names = ["auth-service", "checkout-api", "lodash", "flask"];

describe("isInventoryQuestion", () => {
  it.each([
    "What's in the inventory?",
    "Which services are affected?",
    "What do we run?",
    "What does auth-service depend on?",
    "Is LODASH patched?",
    "Check checkout-api's packages",
    "Do we use flask."
  ])("matches %j", (text) => {
    expect(isInventoryQuestion(text, names)).toBe(true);
  });

  it.each([
    "hello",
    "What is CVSS?",
    "How do flasks work?",
    "Is oauth-service a standard?",
    "Explain lodash-es"
  ])("does not match %j", (text) => {
    expect(isInventoryQuestion(text, names)).toBe(false);
  });

  it("ignores empty names and treats names literally", () => {
    expect(isInventoryQuestion("hello", [""])).toBe(false);
    expect(isInventoryQuestion("socketXio", ["socket.io"])).toBe(false);
  });
});
