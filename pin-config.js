/* Dấu vân tay mã PIN sửa quy tắc. Tạo bằng: node tools/set-pin.js (không chứa mã PIN). */
(function (root, cfg) {
  if (typeof module === 'object' && module.exports) module.exports = cfg;
  else root.PIN_CONFIG = cfg;
})(typeof self !== 'undefined' ? self : this, {"salt":"f3220e70d01fcbc8da14dd335c584632","iter":200000,"hash":"f0a45cc6e7bccd3521fa332619f83e2c9e09ca185fff6b5409d3e3e426f62bd5"});
