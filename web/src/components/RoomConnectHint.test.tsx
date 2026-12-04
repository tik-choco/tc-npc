import { renderToString } from "preact-render-to-string";
import { expect, it } from "vitest";
import { aiTranslate } from "../lib/ai-messages";
import { ROOM_STUCK_MS, RoomConnectHint } from "./AiConnections";

const since = 1_000_000;

it.each([
  ["ja", "ネットワークが端末同士の直接接続を妨げている", "テザリング"],
  ["en", "The network may be blocking direct peer-to-peer connections", "phone tethering"],
  ["zh", "网络可能阻止了设备之间的直接连接", "手机热点"],
] as const)("explains a stuck room connection with next steps in %s", (lang, cause, step) => {
  const t = aiTranslate(lang);
  const html = renderToString(<RoomConnectHint phase="fetching" connectingSince={since} now={since + ROOM_STUCK_MS} t={t} />);
  expect(html).toContain('role="status"');
  expect(html).toContain(cause);
  expect(html).toContain(step);
  expect((html.match(/<li>/g) ?? []).length).toBeGreaterThanOrEqual(1);
});

it("stays quiet before the threshold and once the room is live", () => {
  const t = aiTranslate("en");
  expect(renderToString(<RoomConnectHint phase="fetching" connectingSince={since} now={since + ROOM_STUCK_MS - 1} t={t} />)).toBe("");
  expect(renderToString(<RoomConnectHint phase="fetching" now={since + ROOM_STUCK_MS} t={t} />)).toBe("");
  expect(renderToString(<RoomConnectHint phase="ok" connectingSince={since} now={since + 10 * ROOM_STUCK_MS} t={t} />)).toBe("");
  expect(renderToString(<RoomConnectHint phase="error" connectingSince={since} now={since + 10 * ROOM_STUCK_MS} t={t} />)).toBe("");
});
