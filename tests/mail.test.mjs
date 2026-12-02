import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadMail() {
  const source = readFileSync(new URL("../src/lib/mail.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    process,
    fetch,
    require: (id) => {
      if (id === "server-only") return {};
      throw new Error(`Unexpected import: ${id}`);
    },
  });
  return exports;
}

const { codeEmail, inviteEmail } = loadMail();

test("codeEmail produces a complete HTML document, plain-text fallback, and escapes untrusted characters", () => {
  const msg = codeEmail('482910"><script>alert(1)</script>');
  assert.match(msg.subject, /482910/);
  assert.match(msg.text, /482910/);
  assert.match(msg.html, /^<!DOCTYPE html>/);
  assert.match(msg.html, /Cod unic de acces/);
  assert.ok(!msg.html.includes("<script>"), "HTML must escape angle brackets");
  assert.ok(msg.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("inviteEmail renders branded CTA link, connection steps, and escapes HTML in origin", () => {
  const origin = 'https://redi.example.org/?a=1&b="x"';
  const msg = inviteEmail(origin);
  assert.match(msg.subject, /RediGSI/);
  assert.ok(msg.text.includes(origin));
  assert.match(msg.html, /^<!DOCTYPE html>/);
  assert.match(msg.html, /Deschide spațiul de lucru/);
  assert.ok(msg.html.includes("https://redi.example.org/?a=1&amp;b=&quot;x&quot;"));
  assert.ok(!msg.html.includes('href="https://redi.example.org/?a=1&b="x""'));
});
