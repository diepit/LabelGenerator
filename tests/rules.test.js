/*
 * Kiểm tra quy tắc bằng DỮ LIỆU GIẢ (không có dữ liệu công ty).
 * Chạy: node tests/rules.test.js
 */
const assert = require('assert');
const XLSX = require('../vendor/xlsx.full.min.js');
const Rules = require('../rules.js');
const H = require('../rules-history.js');
const { readSheet } = require('../excel-reader.js');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); } catch (e) { failed++; console.log('  ✗', name, '\n    ', e.message); }
}

// Bộ quy tắc giả: cùng cấu trúc với mặc định, tên người là tên giả
const FAKE = Rules.normalizeRules(Object.assign(Rules.clone(Rules.DEFAULT_RULES), {
  kiemTra: ['KT Một', 'KT Hai'],
  kho: [
    { code: 'KNVL', nguoiTH: 'TH Một', nguoiKT: 'KT Một', qty: 'tier' },
    { code: 'BTP', nguoiTH: 'TH Một', nguoiKT: 'KT Một', qty: 'tier' },
    { code: 'KTP', nguoiTH: 'TH Hai', nguoiKT: 'KT Một', qty: 'int' },
    { code: 'HH', nguoiTH: '', nguoiKT: 'KT Một', qty: 'int' },
    { code: 'BBC1', nguoiTH: 'TH Ba', nguoiKT: 'KT Hai', qty: 'int' },
    { code: 'BBC2', nguoiTH: 'TH Bốn', nguoiKT: 'KT Một', qty: 'int' },
  ],
  ktKhac: 'KT Một',
}));
const T = (raw, rules) => Rules.transform(raw, { rules: rules || FAKE });
const clone = () => Rules.clone(FAKE);

console.log('Quy tắc đơn lẻ');
test('Bộ quy tắc mặc định hợp lệ', () => {
  assert.deepStrictEqual(Rules.validateRules(Rules.DEFAULT_RULES), []);
  assert.deepStrictEqual(Rules.validateRules(FAKE), []);
  const D = Rules.normalizeRules(Rules.DEFAULT_RULES);
  assert.deepStrictEqual(D.kho.map((k) => [k.code, k.qty]), FAKE.kho.map((k) => [k.code, k.qty]));
  assert.strictEqual(Rules.transform({ kho: 'KNVL', soLuong: 1 }).label.nguoiTH, D.kho[0].nguoiTH, 'không truyền quy tắc thì dùng mặc định');
});
test('Số lượng theo ngưỡng (KNVL)', () => {
  const f = (n) => T({ kho: 'KNVL', soLuong: n, dvt: 'Gram' }).label.soLuong;
  assert.strictEqual(f(37), '37,00 Gram');
  assert.strictEqual(f(100), '100,00 Gram');
  assert.strictEqual(f(100.5), '100,5 Gram');
  assert.strictEqual(f(687), '687,0 Gram');
  assert.strictEqual(f(14999.96), '15.000,0 Gram');
  assert.strictEqual(f(15000), '15.000 Gram');
  assert.strictEqual(f(50100), '50.100 Gram');
});
test('Số lượng kho số nguyên', () => {
  for (const kho of ['KTP', 'HH', 'BBC1', 'BBC2']) assert.strictEqual(T({ kho, soLuong: 4110, dvt: 'Cái' }).label.soLuong, '4.110 Cái');
});
test('Người TH theo kho', () => {
  const f = (kho) => T({ kho, soLuong: 1 }).label.nguoiTH;
  assert.deepStrictEqual(['KNVL', 'BTP', 'KTP', 'BBC1', 'BBC2', 'HH', 'XYZ'].map(f), ['TH Một', 'TH Một', 'TH Hai', 'TH Ba', 'TH Bốn', '', '']);
});
test('Tách Tên SP / Số lô SP', () => {
  assert.deepStrictEqual(Rules.splitTenSP('010126 - 2. Kem dưỡng mẫu A'), { soLo: '010126', ten: 'Kem dưỡng mẫu A', noDash: false, noDot: false });
  assert.strictEqual(Rules.splitTenSP('020126 - 11. Sữa rửa mặt mẫu B').ten, 'Sữa rửa mặt mẫu B');
  assert.strictEqual(Rules.splitTenSP('XY26-A1 - 1. Trà mẫu C').soLo, 'XY26-A1', 'mã có dấu - bên trong vẫn lấy nguyên');
  assert.strictEqual(Rules.splitTenSP('').empty, true);
});
test('Ngày', () => {
  assert.strictEqual(Rules.formatDate(46296, 'yy'), '01/10/26');
  assert.strictEqual(Rules.formatDate('25/05/2026', 'yyyy'), '25/05/2026');
  assert.strictEqual(Rules.formatDate('', 'yyyy'), '');
});
test('Cảnh báo mặc định: chỉ thiếu Số lô SP / Tên SP', () => {
  const W = (raw) => T(raw).warnings;
  assert.deepStrictEqual(W({ kho: 'KNVL', soLuong: 5, tenSP: '010126 - 2. Mẫu' }), []);
  assert.deepStrictEqual(W({ kho: 'HH', soLuong: 2.5, tenSP: '010126 - 2. Mẫu' }), [], 'loại tắt sẵn thì không báo');
  assert.deepStrictEqual(W({ kho: 'KNVL', soLuong: 1, tenSP: '' }), ['Thiếu Số lô SP (cột W trống)', 'Thiếu Tên SP (cột W trống)']);
  assert.deepStrictEqual(W({ kho: 'KNVL', soLuong: 1, tenSP: '010126 - 2' }), ['Thiếu Tên SP (cột W không có ". ")']);
  assert.deepStrictEqual(Rules.warningsFor({ soLoSP: '010126', tenSP: 'Mẫu' }, { tenSP: '' }), [], 'sửa tay đủ thì hết cảnh báo');
});
test('Chọn loại cảnh báo', () => {
  const types = (raw, on) => Rules.warningsFor(T(raw).label, raw, on, FAKE).map((w) => w.t);
  const ok = { ngay: 46310, maVT: 'A', tenVT: 'B', maLo: 'L', tenSP: '010126 - 2. Mẫu' };
  const w = (extra, on) => types(Object.assign({}, ok, extra), on);
  assert.deepStrictEqual(w({ kho: 'KNVL', soLuong: 5 }, null), [], 'dòng đủ dữ liệu: không có cảnh báo nào');
  assert.deepStrictEqual(w({ kho: 'HH', soLuong: 2.5 }, null), ['noNguoiTH', 'rounded']);
  assert.deepStrictEqual(w({ kho: 'XYZ', soLuong: 'abc' }, null), ['noNguoiTH', 'unknownKho', 'badQty']);
  assert.deepStrictEqual(w({ kho: 'KNVL', soLuong: 5, maLo: '', maVT: '' }, ['noLoNPL']), ['noLoNPL'], 'chỉ trả loại được chọn');
  assert.deepStrictEqual(w({ kho: 'KNVL', soLuong: 5, hsd: 46300 }, ['expired']), ['expired']);
  assert.deepStrictEqual(w({ kho: 'KNVL', soLuong: 5, ngay: 'abc' }, ['badDate']), ['badDate']);
  assert.deepStrictEqual(w({ kho: 'KNVL', soLuong: 5 }, []), [], 'tắt hết thì không báo');
  assert.ok(Rules.WARN_TYPES.every((t) => t.label && t.hint && (t.group === 'thieu' || t.group === 'sai')));
});
test('Quy tắc sửa được', () => {
  const R = clone();
  R.kho.find((k) => k.code === 'BBC2').nguoiTH = 'TH Năm';
  R.kho.push({ code: 'kmoi', nguoiTH: 'TH Sáu', nguoiKT: 'KT Hai', qty: 'd1' });
  R.tier.high = 10000;
  R.ngayTH = 'yyyy';
  const L = (raw) => T(raw, R).label;
  assert.strictEqual(L({ kho: 'BBC2', soLuong: 1 }).nguoiTH, 'TH Năm');
  assert.strictEqual(L({ kho: 'KMOI', soLuong: 3, dvt: 'Cái' }).soLuong, '3,0 Cái');
  assert.strictEqual(L({ kho: 'KMOI', soLuong: 3 }).nguoiTH, 'TH Sáu');
  assert.strictEqual(L({ kho: 'KNVL', soLuong: 12000 }).soLuong, '12.000', 'ngưỡng lớn mới 10.000');
  assert.strictEqual(T({ kho: 'KNVL', soLuong: 12000 }).label.soLuong, '12.000,0', 'quy tắc cũ vẫn 1 số lẻ');
  assert.strictEqual(L({ kho: 'KNVL', soLuong: 1, ngay: 46310 }).ngayTH.length, 10);
  const R2 = Object.assign(clone(), { lotSep: '_', nameSep: ': ' });
  assert.deepStrictEqual(Rules.splitTenSP('010126_x: Mẫu A', R2), { soLo: '010126', ten: 'Mẫu A', noDash: false, noDot: false });
  const d = Rules.diffRules(FAKE, R);
  assert.ok(d.includes('Kho BBC2: Người TH TH Bốn thành TH Năm'));
  assert.ok(d.some((x) => x.startsWith('Thêm kho KMOI')));
  assert.ok(d.some((x) => x.startsWith('Ngưỡng lớn')));
  assert.ok(d.includes('Ngày TH: dd/mm/yy thành dd/mm/yyyy'));
  assert.deepStrictEqual(Rules.diffRules(FAKE, FAKE), []);
  assert.ok(Rules.validateRules({ kho: [{ code: 'A' }, { code: 'a' }], tier: { low: 1, high: 2 }, lotSep: '-', nameSep: '.' }).some((e) => e.includes('trùng')));
  assert.ok(Rules.validateRules(Object.assign(clone(), { tier: { low: 5, high: 5 } })).length);
});
test('Người kiểm tra theo kho', () => {
  const R = clone();
  R.kiemTra.push('KT Ba');
  R.kho.find((k) => k.code === 'BBC1').nguoiKT = 'KT Ba';
  R.kho.find((k) => k.code === 'HH').nguoiKT = '';
  R.ktKhac = 'KT Ba';
  const f = (kho, rules) => T({ kho, soLuong: 1 }, rules).label.nguoiKiemTra;
  assert.strictEqual(f('BBC1'), 'KT Hai');
  assert.strictEqual(f('XYZ'), 'KT Một', 'kho khác');
  assert.strictEqual(f('BBC1', R), 'KT Ba');
  assert.strictEqual(f('KNVL', R), 'KT Một');
  assert.strictEqual(f('HH', R), '');
  assert.strictEqual(f('XYZ', R), 'KT Ba');
  assert.deepStrictEqual(Rules.validateRules(R), []);
  const d = Rules.diffRules(FAKE, R);
  assert.ok(d.includes('Thêm người kiểm tra KT Ba'));
  assert.ok(d.includes('Kho BBC1: Người kiểm tra KT Hai thành KT Ba'));
  assert.ok(d.includes('Kho khác: Người kiểm tra KT Một thành KT Ba'));
  const bad = Rules.clone(R); bad.kiemTra = ['KT Một', 'KT Hai'];
  assert.ok(Rules.validateRules(bad).some((e) => e.includes('không có trong danh sách: KT Ba')), 'bỏ người đang được dùng thì báo lỗi');
  const dup = Rules.clone(R); dup.kiemTra.push('KT Ba');
  assert.ok(Rules.validateRules(dup).some((e) => e.includes('trùng')));
  // bộ quy tắc lưu từ bản trước (chưa có Người kiểm tra) vẫn đọc được
  const old = clone(); delete old.ktKhac; old.kho.forEach((k) => delete k.nguoiKT);
  assert.ok(Rules.normalizeRules(old).kho.every((k) => k.nguoiKT === 'KT Một'), 'dùng người kiểm tra đầu danh sách');
  const W = Rules.warningsFor(T({ kho: 'HH', soLuong: 1 }, R).label, { kho: 'HH' }, ['noNguoiKT'], R);
  assert.deepStrictEqual(W.map((w) => w.t), ['noNguoiKT']);
});
test('Lịch sử quy tắc: lưu, quay về, không mất bản nào', () => {
  let h = H.create('2026-01-01T00:00:00Z');
  assert.strictEqual(h.current, 1);
  let r = H.save(h, FAKE, { by: 'Người sửa A', note: 'dùng bộ quy tắc giả' });
  assert.ok(r.ok); h = r.history;
  const R = clone();
  R.kho.find((k) => k.code === 'KTP').nguoiTH = 'TH Bảy';
  r = H.save(h, R, { by: 'Người sửa A', note: 'đổi người KTP' });
  assert.ok(r.ok); h = r.history;
  assert.strictEqual(h.current, 3);
  assert.deepStrictEqual(h.versions[2].changes, ['Kho KTP: Người TH TH Hai thành TH Bảy']);
  assert.strictEqual(H.save(h, R, { note: 'x' }).unchanged, true, 'không đổi thì không tạo bản mới');
  assert.strictEqual(H.save(h, Object.assign(Rules.clone(R), { lotSep: '' }), { note: 'x' }).ok, false, 'lỗi thì không lưu');
  r = H.rollback(h, 2, { by: 'Người sửa A' }); assert.ok(r.ok); h = r.history;
  assert.strictEqual(h.current, 4);
  assert.strictEqual(h.versions.length, 4, 'quay về tạo bản mới, giữ đủ lịch sử');
  assert.strictEqual(h.versions[3].from, 2);
  assert.deepStrictEqual(H.currentRules(h), FAKE);
  assert.deepStrictEqual(h.versions[3].changes, ['Kho KTP: Người TH TH Bảy thành TH Hai']);
  r = H.rollback(h, 3); assert.ok(r.ok); h = r.history;
  assert.strictEqual(H.currentRules(h).kho.find((k) => k.code === 'KTP').nguoiTH, 'TH Bảy', 'quay đi quay lại được');
  assert.strictEqual(H.rollback(h, 5).ok, false, 'không quay về bản đang dùng');
  assert.deepStrictEqual(H.load(JSON.parse(JSON.stringify(h))), h, 'lưu ra JSON rồi đọc lại giống hệt');
  assert.strictEqual(H.load({ kind: 'khac' }), null);
});

// ---------- file PXK giả ----------
/**
 * Dựng bảng kê PXK giả đúng bố cục file thật: 2 dòng tiêu đề, dữ liệu, dòng chữ ký.
 * extraCols: chèn thêm n cột trống sau cột D (giống file có chèn thêm cột).
 */
function fakePXK(rows, extraCols) {
  const W = 31; // tới cột AE
  const blank = () => new Array(W).fill('');
  const h1 = blank(), h2 = blank();
  Object.assign(h1, { 5: 'Mã vật tư', 6: 'Tên vật tư', 7: 'Đvt', 8: 'Mã lô', 9: 'Số lượng', 12: 'Kho', 22: 'Tên sản phẩm', 28: 'Nhà cung cấp', 30: 'Ngày sản xuất' });
  Object.assign(h2, { 0: 'Mã', 1: 'Ngày', 2: 'Số', 18: 'HSD' });
  const C = { loaiCT: 0, ngay: 1, soPhieu: 2, maVT: 5, tenVT: 6, dvt: 7, maLo: 8, soLuong: 9, kho: 12, hsd: 18, tenSP: 22, ncc: 28, nsx: 30 };
  const data = rows.map((r) => { const a = blank(); for (const [k, v] of Object.entries(r)) a[C[k]] = v; return a; });
  const sign = blank(); sign[0] = 'Người lập biểu';
  let aoa = [['BẢNG KÊ CHỨNG TỪ PHIẾU XUẤT (dữ liệu giả)'], [], h1, h2, ...data, [], sign];
  if (extraCols) aoa = aoa.map((row) => row.slice(0, 4).concat(new Array(extraCols).fill(''), row.slice(4)));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Bang ke');
  return XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
}

const base = { loaiCT: 'PX', ncc: 'Nhà cung cấp mẫu' };
const ROWS = [
  { ...base, ngay: 46296, soPhieu: 'PX-0001', maVT: 'NL001', tenVT: 'Nguyên liệu mẫu 1', dvt: 'Gram', maLo: 'LOT-A1', soLuong: 687, kho: 'KNVL', hsd: 47000, nsx: 45917, tenSP: '010126 - 2. Kem dưỡng mẫu A' },
  { ...base, ngay: 46296, soPhieu: 'PX-0002', maVT: 'BB002', tenVT: 'Bao bì mẫu 2', dvt: 'Cái', maLo: 'LOT-B2', soLuong: 4110, kho: 'KTP', tenSP: '020126 - 1. Sữa rửa mặt mẫu B' },
  { ...base, ngay: 46297, soPhieu: 'PX-0003', maVT: 'NL003', tenVT: 'Nguyên liệu mẫu 3', dvt: 'Gram', maLo: 'LOT-C3', soLuong: 12.5, kho: 'KNVL', tenSP: '' },
  { ...base, ngay: 46297, soPhieu: 'PX-0004', maVT: 'NL004', tenVT: 'Nguyên liệu mẫu 4', dvt: 'Gram', maLo: 'LOT-D4', soLuong: 250, kho: 'BTP', tenSP: '010126 - 3. Toner mẫu D' },
  { ...base, ngay: 46298, soPhieu: 'PX-0005', maVT: 'BB005', tenVT: 'Bao bì mẫu 5', dvt: 'Cái', maLo: 'LOT-E5', soLuong: 30, kho: 'BBC1', tenSP: 'XY26-A1 - 1. Trà mẫu C' },
  { ...base, ngay: 46300, soPhieu: 'PX-0006', maVT: 'BB006', tenVT: 'Bao bì mẫu 6', dvt: 'Cái', maLo: 'LOT-F6', soLuong: 500, kho: 'BBC2', tenSP: '010126 - 2. Kem dưỡng mẫu A' },
  { ...base, ngay: 46301, soPhieu: 'PX-0007', maVT: 'HH007', tenVT: 'Hàng hoá mẫu 7', dvt: 'Cái', maLo: 'LOT-G7', soLuong: 2.5, kho: 'HH', tenSP: '030126 - 1. Mẫu E' },
];

console.log('Đọc file PXK giả');
const parsed = readSheet(XLSX, fakePXK(ROWS), Rules, { rules: FAKE });
const parsedShift = readSheet(XLSX, fakePXK(ROWS, 3), Rules, { rules: FAKE });

test('Đọc đủ dòng dữ liệu, bỏ dòng trống và dòng chữ ký', () => {
  assert.ok(parsed.ok, parsed.error);
  assert.strictEqual(parsed.records.length, ROWS.length);
  assert.deepStrictEqual(parsed.layout.missing, []);
});
test('Nhãn đầy đủ của 1 dòng', () => {
  assert.deepStrictEqual(parsed.records[0].label, {
    tenNPL: 'Nguyên liệu mẫu 1', maNPL: 'NL001', ncc: 'Nhà cung cấp mẫu', soLoNPL: 'LOT-A1',
    nsx: Rules.formatDate(45917, 'yyyy'), hsd: Rules.formatDate(47000, 'yyyy'), soLuong: '687,0 Gram', soLoSP: '010126',
    tenSP: 'Kem dưỡng mẫu A', ngayTH: '01/10/26', nguoiTH: 'TH Một', nguoiKiemTra: 'KT Một',
  });
  assert.strictEqual(parsed.records[1].label.soLuong, '4.110 Cái');
  assert.strictEqual(parsed.records[4].label.soLoSP, 'XY26-A1');
});
test('File có chèn thêm cột vẫn đọc đúng theo tiêu đề', () => {
  assert.ok(parsedShift.ok, parsedShift.error);
  parsed.records.forEach((r, i) => assert.deepStrictEqual(parsedShift.records[i].label, r.label, 'dòng ' + r.excelRow));
});
test('Đếm cảnh báo theo loại', () => {
  const c = {};
  parsed.records.forEach((r) => new Set(Rules.warningsFor(r.label, r.raw, null, FAKE).map((w) => w.t)).forEach((t) => { c[t] = (c[t] || 0) + 1; }));
  assert.deepStrictEqual(c, { noLot: 1, noName: 1, noNguoiTH: 1, rounded: 1 });
});
test('Sắp xếp: lô, rồi Tên SP theo thứ tự xuất hiện, rồi ngày; lô trống cuối', () => {
  const s = Rules.sortByLot(parsed.records).map((r) => r.raw.soPhieu);
  assert.deepStrictEqual(s, ['PX-0001', 'PX-0006', 'PX-0004', 'PX-0002', 'PX-0007', 'PX-0005', 'PX-0003']);
});

// Mã PIN: kiểm tra bất đồng bộ (Web Crypto), chạy sau các kiểm tra trên
(async () => {
  const PinLock = require('../pin-lock.js');
  try {
    const cfg = await PinLock.make('ma-thu-246810', 1000);
    assert.ok(PinLock.isSet(cfg) && !JSON.stringify(cfg).includes('ma-thu-246810'), 'không lưu mã PIN');
    assert.strictEqual(await PinLock.verify('ma-thu-246810', cfg), true);
    assert.strictEqual(await PinLock.verify('ma-thu-246811', cfg), false);
    assert.strictEqual(await PinLock.verify('', cfg), false);
    assert.strictEqual(await PinLock.verify('ma-thu-246810', null), false);
    const cfg2 = await PinLock.make('ma-thu-246810', 1000);
    assert.notStrictEqual(cfg2.hash, cfg.hash, 'mỗi lần đặt có muối khác');
    console.log('  ✓ Mã PIN: đúng mở, sai không mở, không lưu mã');
  } catch (e) { failed++; console.log('  ✗ Mã PIN: ' + e.message); }
  console.log(failed ? `\n${failed} kiểm tra lỗi` : '\nTất cả kiểm tra đạt');
  process.exit(failed ? 1 : 0);
})();
