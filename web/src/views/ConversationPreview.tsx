import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { AffectCard } from "../components/StatusPanel";
import { useI18n } from "../hooks/useI18n";
import type { AffectSnapshot } from "../hooks/useNpcSocket";

const sampleAffect: AffectSnapshot = {
  ts: 0,
  familiarity: 0.35,
  closing: false,
  inviteCaution: false,
  partner: null,
  partnerKnown: false,
  partnerSwitched: false,
  partnerAway: false,
  drives: [{ key: "dopamine", base: 0.4, level: 0.65 }],
};

export function ConversationPreview({ onExit, aiSetupHref }: {
  onExit: () => void;
  aiSetupHref: string | null;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(() => t("chat.starter.introduce"));
  const [messages, setMessages] = useState<string[]>([]);
  const transcript = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [messages.length]);

  return (
    <div class="chat-view">
      <div class="chat-main">
        <div class="chat-toolbar">
          <div>
            <div class="chat-toolbar-name">{t("chat.preview.title")}</div>
            <div>{t("chat.preview.description")}</div>
          </div>
          <div class="chat-toolbar-actions">
            <button type="button" class="btn btn-ghost btn-small" onClick={onExit}>
              {t("chat.preview.exit")}
            </button>
          </div>
        </div>
        <div class="chat-transcript-wrap">
          <div class="chat-transcript" role="log" ref={transcript}>
            {messages.map((message, index) => (
              <div key={index}>
                <div class="chat-turn chat-turn--user chat-turn--head">
                  <div class="chat-turn-body">
                    <div class="chat-turn-name">{t("chat.speaker.you")}</div>
                    <div class="chat-turn-bubble">{message}</div>
                  </div>
                </div>
                <div class="chat-turn chat-turn--assistant chat-turn--head">
                  <div class="chat-turn-body">
                    <div class="chat-turn-name">{t("chat.preview.character")}</div>
                    <div class="chat-turn-bubble">
                      {t(index === 0 ? "chat.preview.reply.first" : "chat.preview.reply.next")}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
        {messages.length > 0 && (
          <div class="chat-composer-notice">
            {aiSetupHref ? (
              <a class="btn btn-primary btn-small" href={aiSetupHref}>
                {t("chat.setup.ai.action")}
              </a>
            ) : (
              <button type="button" class="btn btn-primary btn-small" onClick={onExit}>
                {t("chat.preview.continue")}
              </button>
            )}
          </div>
        )}
        <form
          class="chat-composer-shell"
          onSubmit={(event) => {
            event.preventDefault();
            const message = draft.trim();
            if (!message) return;
            setMessages((previous) => [...previous, message]);
            setDraft("");
          }}
        >
          <textarea
            rows={1}
            aria-label={t("chat.placeholder")}
            placeholder={t("chat.placeholder")}
            value={draft}
            onInput={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <button class="btn btn-primary btn-small" type="submit" disabled={!draft.trim()}>
            {t("common.send")}
          </button>
        </form>
      </div>
      <aside class="chat-sidebar" aria-live="polite">
        <AffectCard
          preview
          affect={messages.length > 0 ? sampleAffect : null}
          t={t}
        />
      </aside>
    </div>
  );
}
