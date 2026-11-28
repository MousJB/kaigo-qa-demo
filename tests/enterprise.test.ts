import test from "node:test";
import assert from "node:assert/strict";
import { citationsValid, findTeam, maskPII, takeQuota } from "../lib/enterprise.ts";

test("masks Japanese personal data, full-width included", () => {
  assert.equal(maskPII("利用者の電話は090-1234-5678です").text, "利用者の電話は[PHONE]です");
  assert.equal(maskPII("０３－１２３４－５６７８ と a.b@example.jp").text, "[PHONE] と [EMAIL]");
  assert.deepEqual(maskPII("〒150-0043 0120-000-000"), { text: "[POSTAL] [PHONE]", count: 2 });
});

test("keeps care vocabulary and numbers", () => {
  const text = "経管栄養は1日3回、300mlです";
  assert.deepEqual(maskPII(text), { text, count: 0 });
});

test("team keys", () => {
  const config = JSON.stringify({ k1: { team: "a", dailyRequests: 2 } });
  assert.equal(findTeam("k1", config)?.team, "a");
  assert.equal(findTeam("nope", config), null);
  assert.equal(findTeam("toString", config), null);
  assert.equal(findTeam("k1", "{broken"), null);
  assert.equal(findTeam(null, config), null);
});

test("daily quota resets at midnight JST", () => {
  const team = { team: "quota-test", dailyRequests: 2 };
  const evening = Date.parse("2026-11-28T14:00:00Z"); // 23:00 JST
  assert.equal(takeQuota(team, evening), true);
  assert.equal(takeQuota(team, evening), true);
  assert.equal(takeQuota(team, evening), false);
  assert.equal(takeQuota(team, evening + 2 * 3600_000), true);
});

test("citation guard", () => {
  assert.equal(citationsValid("吸引は医行為です。[1]", 3), true);
  assert.equal(citationsValid("吸引は医行為です。［２］".replace("［", "[").replace("］", "]"), 3), true);
  assert.equal(citationsValid("一般的にはそうです。", 3), false);
  assert.equal(citationsValid("あります。[1][7]", 3), false);
});
