import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.mjs";

let server, base;
before(async () => {
  server = createApp();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
});
async function post(body) {
  const response = await fetch(`${base}/api/triage`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body,
  });
  return { code: response.status, body: await response.json() };
}
for (const body of ["{", "", "null", "[]", "{}", '{"text":null}', '{"text":3}', '{"text":[]}', '{"text":false}', '{"text":""}', '{"text":"  \\n\\t"}']) {
  test(`reject invalid input: ${body}`, async () => {
    assert.deepEqual(await post(body), { code: 400, body: { status: "invalid_input" } });
  });
}
for (const [text, topic] of [["Доставка", "delivery"], ["Стоимость", "pricing"], ["Привет", "other"]]) {
  test(`valid model result: ${topic}`, async () => {
    assert.deepEqual(await post(JSON.stringify({ text })), {
      code: 200, body: { status: "ready", topic, draft: "Спасибо за обращение. Уточним детали заявки." },
    });
  });
}
for (const marker of ["timeout", "error", "bad-json", "bad-topic", "empty-draft"]) {
  test(`manual review on ${marker}, server remains usable`, async () => {
    const start = performance.now();
    assert.deepEqual(await post(JSON.stringify({ text: `[${marker}]` })), {
      code: 200, body: { status: "manual_review", topic: null, draft: null },
    });
    if (marker === "timeout") {
      // Allows scheduler/HTTP overhead, but catches waiting for the 1200 ms mock.
      assert.ok(performance.now() - start < 1000);
    }
    assert.equal((await post('{"text":"Привет"}')).body.status, "ready");
  });
}
