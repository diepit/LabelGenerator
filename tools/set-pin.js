#!/usr/bin/env node
/*
 * Đặt hoặc đổi mã PIN sửa quy tắc.
 * Chạy: node tools/set-pin.js   (gõ mã PIN 2 lần, chữ không hiện ra màn hình)
 * Ghi pin-config.js với muối + dấu vân tay của mã PIN. Mã PIN không được lưu ở đâu cả.
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const PinLock = require('../pin-lock.js');

function askHidden(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.startsWith(q)) rl.output.write(q); else if (s === '\r\n' || s === '\n') rl.output.write(s); else rl.output.write('*'.repeat(s.length)); };
    rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}

(async () => {
  const a = await askHidden('Mã PIN mới (ít nhất 6 ký tự): ');
  if (a.trim().length < 6) { console.error('Mã PIN quá ngắn, chưa đổi gì.'); process.exit(1); }
  const b = await askHidden('Gõ lại mã PIN: ');
  if (a !== b) { console.error('Hai lần gõ không giống nhau, chưa đổi gì.'); process.exit(1); }
  const cfg = await PinLock.make(a.trim());
  const file = path.join(__dirname, '..', 'pin-config.js');
  fs.writeFileSync(file, `/* Dấu vân tay mã PIN sửa quy tắc. Tạo bằng: node tools/set-pin.js (không chứa mã PIN). */
(function (root, cfg) {
  if (typeof module === 'object' && module.exports) module.exports = cfg;
  else root.PIN_CONFIG = cfg;
})(typeof self !== 'undefined' ? self : this, ${JSON.stringify(cfg)});
`, 'utf8');
  console.log('✓ Đã lưu mã PIN mới vào pin-config.js. Đưa file này lên GitHub để áp dụng cho trang web.');
})();
