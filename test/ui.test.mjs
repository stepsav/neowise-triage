import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
function page(fetch) {
  const handlers = {};
  const result = { textContent: "old draft" };
  const message = { value: "Доставка", focus() {}, addEventListener: (name, fn) => { handlers[name] = fn; } };
  const form = { addEventListener: (name, fn) => { handlers[name] = fn; } };
  runInNewContext(script, {
    document: { querySelector: selector => ({ form, "#result": result, "#message": message })[selector] },
    fetch, AbortController, setTimeout, clearTimeout,
  });
  return { result, message, submit: () => handlers.submit({ preventDefault() {} }), input: () => handlers.input() };
}
const response = data => ({ ok: true, status: 200, json: async () => data });
const ready = draft => ({ status: "ready", topic: "delivery", draft });

test("success followed by model failure clears previous draft", async () => {
  let calls = 0;
  const ui = page(async () => response(++calls === 1 ? ready("Original draft") : { status: "manual_review", topic: null, draft: null }));
  await ui.submit();
  assert.match(ui.result.textContent, /Original draft/);
  await ui.submit();
  assert.match(ui.result.textContent, /вручную/);
  assert.doesNotMatch(ui.result.textContent, /Original draft/);
});
test("network failure also clears old draft", async () => {
  const ui = page(async () => { throw new Error("offline"); });
  await ui.submit();
  assert.match(ui.result.textContent, /вручную/);
  assert.doesNotMatch(ui.result.textContent, /old draft/);
});
test("blank input does not call API", async () => {
  let calls = 0;
  const ui = page(async () => { calls++; });
  ui.message.value = " \n ";
  await ui.submit();
  assert.equal(calls, 0);
  assert.match(ui.result.textContent, /Введите/);
});
test("late old response cannot replace newer result even if cancellation is ignored", async () => {
  const pending = [];
  const ui = page(() => new Promise(resolve => pending.push(resolve)));
  const first = ui.submit();
  const second = ui.submit();
  pending[1](response(ready("Fresh result")));
  await second;
  pending[0](response(ready("Stale result")));
  await first;
  assert.match(ui.result.textContent, /Fresh result/);
  assert.doesNotMatch(ui.result.textContent, /Stale result/);
});
test("editing input invalidates an in-flight response", async () => {
  let resolve;
  const ui = page(() => new Promise(r => { resolve = r; }));
  const request = ui.submit();
  ui.message.value = "Other request";
  ui.input();
  resolve(response(ready("Old input result")));
  await request;
  assert.equal(ui.result.textContent, "");
});
