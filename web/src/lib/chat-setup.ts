// First-run readiness for the チャット tab. A fresh install has no provider
// to talk to and no character sheet, and without saying so the chat tab just
// sits there (or fails the first send). This derives the two checklist items
// the onboarding panel in ChatView shows, kept pure so the decision is
// testable without a DOM.
import { fromRef, readProviders, taskRef } from "./llm-config";
import { isTaskConfigured } from "./task-connection";
import type { CharacterRef, ConfigDocument } from "./types";

export function chatModelIssue(config: ConfigDocument | null | undefined): "disabled" | "unlisted" | undefined {
  if (!config) return;
  const ref = taskRef(config, "talk") ?? fromRef(config.default_ref);
  const provider = readProviders(config).find(p => p.id === ref?.providerId);
  if (!ref || !provider) return;
  if (provider.enabled === false) return "disabled";
  // The server also serializes an empty list for providers that have never been fetched.
  if (Array.isArray(provider.models) &&
      (provider.models.length > 0 || provider.models_fetched_at) &&
      !provider.models.includes(ref.model)) return "unlisted";
}

export interface ChatSetup {
  /** A talk model resolves: an enabled provider plus a talk ref or default_ref. */
  ai: boolean;
  /** A character sheet is active or at least imported. */
  character: boolean;
}

export interface ChatSetupInput {
  /** `undefined` while loading, `null` when the load failed. */
  config: ConfigDocument | null | undefined;
  /** The active character the socket reported in `hello`. */
  character: CharacterRef | null;
  /** How many characters are imported. `undefined` while loading, `null`
   *  when the request failed. Read over REST because the socket only reports
   *  the character on connect, so a fresh import wouldn't show up until a
   *  reconnect. */
  characterCount: number | null | undefined;
}

/**
 * Returns null while the answer isn't known yet (still loading) or can't be
 * known (config failed to load) — in both cases the chat tab behaves as it
 * always has rather than nagging, or blocking, on a guess.
 */
export function deriveChatSetup({ config, character, characterCount }: ChatSetupInput): ChatSetup | null {
  if (config === undefined || config === null || characterCount === undefined) return null;
  return {
    ai: isTaskConfigured(config, "talk"),
    // A failed character list is unknown, not "none", so it doesn't nag.
    character: character !== null || characterCount === null || characterCount > 0,
  };
}

/** Whether the onboarding panel has anything left to ask for. */
export function needsChatSetup(setup: ChatSetup | null): boolean {
  return setup !== null && !(setup.ai && setup.character);
}

/** Whether sending has to be blocked: there is no model to answer it. */
export function chatBlockedBySetup(setup: ChatSetup | null): boolean {
  return setup !== null && !setup.ai;
}
