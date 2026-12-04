import { describe, expect, it } from "vitest";
import { needsTriage } from "../src/advisory-intent";

const names = ["checkout-api", "auth-service", "lodash", "socket.io"];

describe("needsTriage", () => {
  it.each([
    "Tell me about CVE-2021-23337",
    "what is ghsa-35jh-r3h4-6jhm?",
    "lodash before 4.17.21 is vulnerable",
    "Versions 2 and earlier are affected",
    "Security advisory for express 4.17.1",
    "Please patch to v5.0",
    "Upgrade to 4.17.21 or later",
    "A vulnerability in version 3 of the parser",
    "Which services are affected?",
    "which of our services are vulnerable",
    "What services does this leave at risk?",
    "What is vulnerable?",
    "Are we affected?",
    "Are any of our services impacted by this?",
    "Is checkout-api vulnerable?",
    "Is our login page exposed?",
    "Is socket.io affected",
    "List the affected services"
  ])("redirects %j", (text) => {
    expect(needsTriage(text, names)).toBe(true);
  });

  it.each([
    "hello",
    "What is CVSS?",
    "What is a security advisory?",
    "How do I patch a server?",
    "What makes software vulnerable?",
    "What does affected mean?",
    "What's in the inventory?",
    "What does auth-service depend on?",
    "Which version of flask does notification-hub run?",
    "Which services use lodash, and which version?",
    "How do I upgrade Node?",
    "Is socketXio affected"
  ])("leaves %j to the model", (text) => {
    expect(needsTriage(text, names)).toBe(false);
  });
});
