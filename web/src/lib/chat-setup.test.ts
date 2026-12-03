import { describe, expect, it } from "vitest";
import { chatBlockedBySetup, chatModelIssue, deriveChatSetup, needsChatSetup } from "./chat-setup";
import type { ConfigDocument } from "./types";

const configured = (): ConfigDocument => ({
  providers: [{ id: "http", base_url: "http://example.test/v1", enabled: true }],
  default_ref: { provider_id: "http", model: "default" },
});
const alice = { id: "alice", name: "Alice" };

describe("deriveChatSetup", () => {
  it("asks for both steps on a fresh install", () => {
    const setup = deriveChatSetup({ config: { providers: [] }, character: null, characterCount: 0 });
    expect(setup).toEqual({ ai: false, character: false });
    expect(needsChatSetup(setup)).toBe(true);
    expect(chatBlockedBySetup(setup)).toBe(true);
  });

  it("treats a provider without default_ref, or a disabled one, as not connected", () => {
    const noDefault = configured();
    delete noDefault.default_ref;
    expect(deriveChatSetup({ config: noDefault, character: alice, characterCount: 1 })?.ai).toBe(false);

    const disabled = configured();
    disabled.providers = [{ id: "http", base_url: "http://example.test/v1", enabled: false }];
    expect(deriveChatSetup({ config: disabled, character: alice, characterCount: 1 })?.ai).toBe(false);
  });

  it("shows the normal chat once a provider and a character exist", () => {
    const setup = deriveChatSetup({ config: configured(), character: alice, characterCount: 1 });
    expect(setup).toEqual({ ai: true, character: true });
    expect(needsChatSetup(setup)).toBe(false);
    expect(chatBlockedBySetup(setup)).toBe(false);
  });

  it("counts an import the socket hasn't reported yet", () => {
    expect(deriveChatSetup({ config: configured(), character: null, characterCount: 2 })?.character).toBe(true);
  });

  it("keeps sending open when only the character is missing", () => {
    const setup = deriveChatSetup({ config: configured(), character: null, characterCount: 0 });
    expect(needsChatSetup(setup)).toBe(true);
    expect(chatBlockedBySetup(setup)).toBe(false);
  });

  it("stays out of the way while loading or when config can't be read", () => {
    for (const setup of [
      deriveChatSetup({ config: undefined, character: null, characterCount: 0 }),
      deriveChatSetup({ config: null, character: null, characterCount: 0 }),
      deriveChatSetup({ config: { providers: [] }, character: null, characterCount: undefined }),
    ]) {
      expect(setup).toBeNull();
      expect(needsChatSetup(setup)).toBe(false);
      expect(chatBlockedBySetup(setup)).toBe(false);
    }
  });

  it("doesn't nag about characters when the list failed to load", () => {
    expect(deriveChatSetup({ config: configured(), character: null, characterCount: null })?.character).toBe(true);
  });
});

describe("chatModelIssue", () => {
  const withCatalog = (models: string[], fetchedAt?: string): ConfigDocument => ({
    ...configured(),
    providers: [{ id: "http", models, models_fetched_at: fetchedAt }],
  });

  it("reports a disabled explicit selection even when Chat can use the default", () => {
    const config = configured();
    config.providers = [{ id: "http", base_url: "http://example.test/v1" }, { id: "disabled", enabled: false }];
    config.talk = { model_ref: { provider_id: "disabled", model: "selected" } };
    expect(chatModelIssue(config)).toBe("disabled");
    expect(chatBlockedBySetup(deriveChatSetup({ config, character: alice, characterCount: 1 }))).toBe(false);
  });

  it("reports an inherited selection missing from a saved catalog", () => {
    expect(chatModelIssue(withCatalog(["replacement"]))).toBe("unlisted");
    expect(chatModelIssue(withCatalog([], "2026-01-01T00:00:00Z"))).toBe("unlisted");
  });

  it("stays quiet for valid selections and unknown catalogs", () => {
    for (const config of [withCatalog(["default"]), withCatalog([]), configured(), undefined, { providers: [] }]) {
      expect(chatModelIssue(config)).toBeUndefined();
    }
  });
});
