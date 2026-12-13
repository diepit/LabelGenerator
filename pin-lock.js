/*
 * Khoá mã PIN cho phần sửa quy tắc.
 * App chỉ lưu "dấu vân tay" của mã PIN (PBKDF2-SHA256 có muối) trong pin-config.js, không lưu mã PIN.
 * Lưu ý: đây là khoá để người khác không sửa nhầm, không phải bảo mật tuyệt đối:
 * code chạy trên máy người dùng nên người rành kỹ thuật vẫn có thể vượt qua trên máy của họ.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PinLock = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const enc = new TextEncoder();
  const hex = (buf) => Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('');
  const fromHex = (h) => new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)));
  const subtle = () => globalThis.crypto.subtle;

  async function derive(pin, saltHex, iter) {
    const key = await subtle().importKey('raw', enc.encode(String(pin).normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: iter }, key, 256);
    return hex(bits);
  }

  // Tạo cấu hình mới từ mã PIN: { salt, iter, hash }
  async function make(pin, iter) {
    const s = new Uint8Array(16);
    globalThis.crypto.getRandomValues(s);
    const salt = hex(s);
    iter = iter || 200000;
    return { salt, iter, hash: await derive(pin, salt, iter) };
  }

  const isSet = (cfg) => !!(cfg && cfg.hash && cfg.salt && cfg.iter);

  async function verify(pin, cfg) {
    if (!isSet(cfg) || !pin) return false;
    const h = await derive(pin, cfg.salt, cfg.iter);
    let d = h.length ^ cfg.hash.length; // so sánh hết chuỗi, không dừng sớm
    for (let i = 0; i < h.length; i++) d |= h.charCodeAt(i) ^ (cfg.hash.charCodeAt(i) || 0);
    return d === 0;
  }

  return { make, verify, isSet };
});
