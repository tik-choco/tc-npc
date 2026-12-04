import { useId, useRef, useState } from "preact/hooks";
import { Check, ChevronDown } from "lucide-preact";
import { matchesModelQuery, modelKey, sameModel, REASONING_EFFORT_OPTIONS } from "@tik-choco/mistai/preact";
import { NETWORK_VOICE_AUTO_MODEL, providerKind, type LlmProviderV1, type ModelRefV1 } from "@tik-choco/mistai/llm-config";
import type { AiTranslate } from "../lib/ai-messages";
import { AiPopover } from "./AiPopover";

type PickerProps = {
  providers: LlmProviderV1[]; value?: ModelRefV1; inherited?: ModelRefV1; recent: ModelRefV1[];
  label: string; t: AiTranslate; voice?: boolean; clear?: boolean;
};

const modelLabelFor = (ref: ModelRefV1, providers: LlmProviderV1[], t: AiTranslate) => ref.model === NETWORK_VOICE_AUTO_MODEL ?
  t("models-auto", { provider: providers.find(p => p.id === ref.providerId)?.label ?? "" }) : ref.model;

type KeyLike = Pick<KeyboardEvent, "key" | "preventDefault" | "stopPropagation"> & { isComposing?: boolean };

// Keys typed into the search box drive the model list while focus stays in the
// box (ARIA combobox pattern): ArrowDown/ArrowUp move the active option, Enter
// commits it, Escape closes the picker without changing the chosen model.
// Keys pressed while an IME is composing belong to the IME.
export function handleComboboxKey(event: KeyLike, { active, count, setActive, commit, close }: {
  active: number; count: number; setActive(index: number): void; commit(index: number): void; close(): void;
}) {
  if (event.isComposing) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault(); event.stopPropagation();
    if (count > 0) setActive(Math.max(0, Math.min(count - 1, active + (event.key === "ArrowUp" ? -1 : 1))));
  } else if (event.key === "Enter") {
    if (count === 0 || active < 0) return;
    event.preventDefault(); event.stopPropagation(); commit(active);
  } else if (event.key === "Escape") {
    event.preventDefault(); event.stopPropagation(); close();
  }
}

export function ModelPickerPanel({ providers, value, inherited, recent, label, t, voice = false, clear = true, choose, close }: PickerProps & {
  choose(ref?: ModelRefV1): void; close(): void;
}) {
  const enabled = providers.filter(p => p.enabled !== false);
  const assigned = value ?? inherited;
  const unique = (refs: ModelRefV1[]) => [...new Map(refs.map(ref => [modelKey(ref), ref])).values()];
  const recents = unique([...(assigned ? [assigned] : []), ...recent]).filter(ref =>
    enabled.some(p => p.id === ref.providerId)).slice(0, 8);
  const [query, setQuery] = useState(""), [narrow, setNarrow] = useState("");
  const [source, setSource] = useState(() => enabled.some(p => p.id === assigned?.providerId) ? assigned!.providerId :
    recents.length ? "recent" : enabled[0]?.id ?? "");
  const listId = useId();
  const modelsFor = (p: LlmProviderV1) => unique([
    ...(voice && providerKind(p) === "room" ? [{ providerId: p.id, model: NETWORK_VOICE_AUTO_MODEL }] : []),
    ...(assigned?.providerId === p.id ? [assigned] : []),
    ...(p.models ?? []).map(model => ({ providerId: p.id, model })),
  ]);
  const search = query.trim().length > 0;
  const entries = search ? enabled.filter(p => !narrow || p.id === narrow).flatMap(p =>
    modelsFor(p).filter(ref => matchesModelQuery(ref, p, query))) :
    source === "recent" ? recents : enabled.filter(p => p.id === source).flatMap(modelsFor);
  // The active option follows the keyboard until the list itself changes, then
  // starts again from the chosen model (or the first one).
  const listKey = [query, source, narrow].join("\u0000");
  const [cursor, setCursor] = useState<{ key: string; index: number }>();
  const initial = Math.max(0, entries.findIndex(ref => sameModel(assigned, ref)));
  const active = Math.min(cursor?.key === listKey ? cursor.index : initial, entries.length - 1);
  const optionId = (index: number) => `${listId}-option-${index}`;
  function move(event: KeyboardEvent) {
    const root = (event.currentTarget as HTMLElement), target = event.target as HTMLElement;
    if (target.tagName === "INPUT") return;
    const pane = target.closest("[data-pane]")?.getAttribute("data-pane");
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault(); root.querySelector<HTMLElement>(`[data-pane='${event.key === "ArrowLeft" ? "sources" : "models"}'] button`)?.focus(); return;
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const buttons = [...root.querySelectorAll<HTMLButtonElement>(`[data-pane='${pane ?? "models"}'] button`)];
      const index = buttons.indexOf(target as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
        Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowUp" ? -1 : 1)));
      buttons[next]?.focus();
    }
  }
  return <div class="ai-model-picker" role="dialog" aria-label={label} onKeyDown={move}>
    <input type="search" role="combobox" aria-expanded={true} aria-controls={listId} aria-autocomplete="list"
      aria-activedescendant={active >= 0 ? optionId(active) : undefined}
      aria-label={t("models-search")} placeholder={t("models-search")} value={query}
      onInput={event => { setQuery(event.currentTarget.value); setNarrow(""); }}
      onKeyDown={event => handleComboboxKey(event, { active, count: entries.length,
        setActive: index => setCursor({ key: listKey, index }), commit: index => choose(entries[index]), close })} />
    <div class="ai-picker-panes">
      <div class="ai-picker-sources" data-pane="sources" role="listbox" aria-label={t("models-sources")}>
        {clear && <button type="button" role="option" aria-selected={!value} onClick={() => choose()}>{t("serverDefault")}</button>}
        {search ? <button type="button" role="option" aria-selected={!narrow} onClick={() => setNarrow("")}>{t("models-all")}</button> :
          recents.length > 0 && <button type="button" role="option" aria-selected={source === "recent"} onClick={() => setSource("recent")}>{t("models-recent")}</button>}
        {enabled.map(p => <button type="button" role="option" key={p.id} title={p.label} aria-selected={search ? narrow === p.id : source === p.id}
          class={search && !modelsFor(p).some(ref => matchesModelQuery(ref, p, query)) ? "ai-dim" : ""}
          onClick={() => search ? setNarrow(p.id) : setSource(p.id)}>
          <strong>{p.label}</strong><small>{providerKind(p) === "room" ? t("connection-room") : "HTTP"} · {search ? modelsFor(p).filter(ref => matchesModelQuery(ref, p, query)).length : p.models?.length ?? 0}</small>
        </button>)}
      </div>
      <div class="ai-picker-models" data-pane="models" id={listId} role="listbox" aria-label={t("models-list")}>
        {entries.length === 0 && <p class="field-hint">{t("models-empty")}</p>}
        {entries.map((ref, index) => {
          const p = enabled.find(p => p.id === ref.providerId)!;
          const mixed = !search && source === "recent";
          const header = !mixed && (index === 0 || entries[index - 1]?.providerId !== p.id);
          return <div key={modelKey(ref)} role="presentation">
            {header && <div class="ai-model-group" role="presentation">{p.label} <small>{providerKind(p) === "room" ? t("connection-room") : "HTTP"}</small></div>}
            <button type="button" role="option" id={optionId(index)} aria-selected={sameModel(assigned, ref)}
              class={[providerKind(p) === "room" ? "ai-cached" : "", index === active ? "ai-active" : ""].filter(Boolean).join(" ")}
              ref={element => { if (element && index === active) requestAnimationFrame(() => element.scrollIntoView({ block: "nearest" })); }}
              onClick={() => choose(ref)}>
              <span>{modelLabelFor(ref, providers, t)}{mixed && <small>{p.label}</small>}</span>{sameModel(assigned, ref) && <Check size={14} />}
            </button>
          </div>;
        })}
      </div>
    </div>
  </div>;
}

export function RefPicker({ onChange, refresh, ...props }: PickerProps & { onChange(ref?: ModelRefV1): void; refresh(): void }) {
  const { providers, value, inherited, label, t } = props;
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const assigned = value ?? inherited;
  const assignedProvider = providers.find(p => p.id === assigned?.providerId);
  const close = () => setOpen(false);
  return <div class="ai-picker-field">
    <button ref={anchor} type="button" class="ai-picker-trigger" aria-label={label} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { if (!open) refresh(); setOpen(!open); }}>
      <span>{assigned ? `${modelLabelFor(assigned, providers, t)} · ${assignedProvider?.label ?? assigned.providerId}` : t("models-follow")}</span><ChevronDown size={14} />
    </button>
    {value && (!assignedProvider || assignedProvider.enabled === false) && <small class="ai-warning">{t(assignedProvider ? "models-disabled" : "models-missing")}</small>}
    {open && <AiPopover anchor={anchor} close={close} wide>
      <ModelPickerPanel {...props} close={close} choose={ref => { onChange(ref); close(); }} />
    </AiPopover>}
  </div>;
}

export function EffortPicker({ value, onChange, t, label }: { value: string; onChange(value: string): void; t: AiTranslate; label: string }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const level = REASONING_EFFORT_OPTIONS.indexOf(value as typeof REASONING_EFFORT_OPTIONS[number]);
  const bars = (n: number) => <span class="ai-effort-bars" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <i class={i < n ? "filled" : ""} />)}</span>;
  return <div class="ai-effort">
    <button ref={anchor} type="button" class="ai-picker-trigger" aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>
      {bars(Math.max(0, level))}<span>{t("models-reasoning")} · {t(`effort-${REASONING_EFFORT_OPTIONS[Math.max(0, level)]}`)}</span><ChevronDown size={14} />
    </button>
    {open && <AiPopover anchor={anchor} close={() => setOpen(false)}><div role="listbox" aria-label={label} class="ai-effort-menu"
      onKeyDown={event => {
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault(); buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
            (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
        }
      }}>
      {REASONING_EFFORT_OPTIONS.map((effort, i) => <button type="button" role="option" aria-selected={value === effort}
        onClick={() => { onChange(effort); setOpen(false); }}>{bars(i)}{t(`effort-${effort}`)}{value === effort && <Check size={14} />}</button>)}
    </div></AiPopover>}
  </div>;
}
