/*
 * Quy tắc chuyển dữ liệu PXK (Excel) → dữ liệu nhãn cấp phát.
 * Dùng được cả trên trình duyệt (window.Rules) và Node (require) để chạy test.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Cột mặc định theo file PXK gốc (A=0). */
  const DEFAULT_COLS = {
    loaiCT: 0,   // A  Mã chứng từ (PX)
    ngay: 1,     // B  Ngày
    soPhieu: 2,  // C  Số
    maVT: 5,     // F  Mã vật tư
    tenVT: 6,    // G  Tên vật tư
    dvt: 7,      // H  Đvt
    maLo: 8,     // I  Mã lô
    soLuong: 9,  // J  Số lượng
    kho: 12,     // M  Kho
    hsd: 18,     // S  HSD
    tenSP: 22,   // W  Tên sản phẩm
    ncc: 28,     // AC Nhà cung cấp
    nsx: 30,     // AE Ngày sản xuất
  };

  /** Tìm cột theo tiêu đề (dòng tiêu đề 1 = row1, dòng 2 = row2). */
  const HEADER_SPEC = {
    maVT: [1, 'mã vật tư'],
    tenVT: [1, 'tên vật tư'],
    dvt: [1, 'đvt'],
    maLo: [1, 'mã lô'],
    soLuong: [1, 'số lượng'],
    kho: [1, 'kho'],
    tenSP: [1, 'tên sản phẩm'],
    ncc: [1, 'nhà cung cấp'],
    nsx: [1, 'ngày sản xuất'],
    hsd: [2, 'hsd'],
    ngay: [2, 'ngày'],
    soPhieu: [2, 'số'],
    loaiCT: [2, 'mã'],
  };

  /**
   * Bộ quy tắc sửa được (lưu theo phiên bản trong app).
   * qty: cách làm tròn Số lượng theo kho
   *   'int'  số nguyên
   *   'd1'   luôn 1 số lẻ
   *   'd2'   luôn 2 số lẻ
   *   'tier' theo ngưỡng (bảng tier)
   */
  const DEFAULT_RULES = {
    kiemTra: ['Ngọc Anh'], // danh sách người kiểm tra, thêm được
    kho: [
      { code: 'KNVL', nguoiTH: 'Lan', nguoiKT: 'Ngọc Anh', qty: 'tier' },
      { code: 'BTP', nguoiTH: 'Lan', nguoiKT: 'Ngọc Anh', qty: 'tier' },
      { code: 'KTP', nguoiTH: 'Đào', nguoiKT: 'Ngọc Anh', qty: 'int' },
      { code: 'HH', nguoiTH: '', nguoiKT: 'Ngọc Anh', qty: 'int' },
      { code: 'BBC1', nguoiTH: 'My', nguoiKT: 'Ngọc Anh', qty: 'int' },
      { code: 'BBC2', nguoiTH: 'Yến', nguoiKT: 'Ngọc Anh', qty: 'int' },
    ],
    ktKhac: 'Ngọc Anh', // Người kiểm tra cho kho không có trong bảng
    tier: { low: 100, lowDec: 2, midDec: 1, high: 15000, highDec: 0 },
    lotSep: ' - ',   // Số lô SP = phần trước dấu này
    nameSep: '. ',   // Tên SP = phần sau dấu này
    ngayTH: 'yy',    // dd/mm/yy
    nsxHsd: 'yyyy',  // dd/mm/yyyy
  };
  const QTY_MODES = { int: 'Số nguyên', d1: '1 số lẻ', d2: '2 số lẻ', tier: 'Theo ngưỡng' };
  const DATE_STYLES = { yy: 'dd/mm/yy', yyyy: 'dd/mm/yyyy' };

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const intIn = (v, lo, hi, d) => { const n = Math.round(Number(v)); return isFinite(n) && n >= lo && n <= hi ? n : d; };

  /** Làm sạch bộ quy tắc (thiếu gì lấy mặc định). */
  function normalizeRules(cfg) {
    const D = DEFAULT_RULES;
    const c = cfg && typeof cfg === 'object' ? cfg : {};
    const seen = new Set();
    const seenKT = new Set();
    const kiemTra = (Array.isArray(c.kiemTra) ? c.kiemTra : D.kiemTra)
      .map((x) => String(x == null ? '' : x).trim())
      .filter((x) => x && !seenKT.has(x) && seenKT.add(x));
    // bộ quy tắc cũ (chưa có Người kiểm tra theo kho) → dùng người kiểm tra đầu danh sách
    const ktDefault = typeof c.ktKhac === 'string' ? c.ktKhac.trim() : (kiemTra[0] || '');
    const kho = (Array.isArray(c.kho) ? c.kho : D.kho)
      .map((k) => ({
        code: String((k && k.code) || '').trim().toUpperCase(),
        nguoiTH: String((k && k.nguoiTH) || '').trim(),
        nguoiKT: k && typeof k.nguoiKT === 'string' ? k.nguoiKT.trim() : ktDefault,
        qty: QTY_MODES[k && k.qty] ? k.qty : 'int',
      }))
      .filter((k) => k.code && !seen.has(k.code) && seen.add(k.code));
    const t = Object.assign({}, D.tier, c.tier || {});
    const tier = {
      low: Number(t.low) >= 0 ? Number(t.low) : D.tier.low,
      high: Number(t.high) >= 0 ? Number(t.high) : D.tier.high,
      lowDec: intIn(t.lowDec, 0, 4, D.tier.lowDec),
      midDec: intIn(t.midDec, 0, 4, D.tier.midDec),
      highDec: intIn(t.highDec, 0, 4, D.tier.highDec),
    };
    return {
      kiemTra,
      kho,
      ktKhac: ktDefault,
      tier,
      lotSep: typeof c.lotSep === 'string' && c.lotSep !== '' ? c.lotSep : D.lotSep,
      nameSep: typeof c.nameSep === 'string' && c.nameSep !== '' ? c.nameSep : D.nameSep,
      ngayTH: DATE_STYLES[c.ngayTH] ? c.ngayTH : D.ngayTH,
      nsxHsd: DATE_STYLES[c.nsxHsd] ? c.nsxHsd : D.nsxHsd,
    };
  }

  /** Lỗi khiến bộ quy tắc không lưu được. */
  function validateRules(cfg) {
    const e = [];
    const raw = (cfg && cfg.kho) || [];
    const codes = raw.map((k) => String(k.code || '').trim().toUpperCase());
    if (codes.some((c) => !c)) e.push('Có dòng kho chưa nhập mã kho.');
    const dup = codes.filter((c, i) => c && codes.indexOf(c) !== i);
    if (dup.length) e.push('Mã kho bị trùng: ' + [...new Set(dup)].join(', ') + '.');
    if (!raw.length) e.push('Cần ít nhất 1 kho.');
    const t = (cfg && cfg.tier) || {};
    if (!(Number(t.low) < Number(t.high))) e.push('Ngưỡng nhỏ phải nhỏ hơn ngưỡng lớn.');
    if (!cfg || !cfg.lotSep) e.push('Dấu tách Số lô SP không được trống.');
    if (!cfg || !cfg.nameSep) e.push('Dấu tách Tên SP không được trống.');
    const kt = ((cfg && cfg.kiemTra) || []).map((x) => String(x || '').trim());
    if (kt.some((x) => !x)) e.push('Có ô Người kiểm tra để trống.');
    const dupKT = kt.filter((x, i) => x && kt.indexOf(x) !== i);
    if (dupKT.length) e.push('Người kiểm tra bị trùng: ' + [...new Set(dupKT)].join(', ') + '.');
    const ktSet = new Set(kt);
    const missKT = raw.map((k) => String(k.nguoiKT || '').trim()).concat([String((cfg && cfg.ktKhac) || '').trim()])
      .filter((x) => x && !ktSet.has(x));
    if (missKT.length) e.push('Người kiểm tra không có trong danh sách: ' + [...new Set(missKT)].join(', ') + '.');
    return e;
  }

  const khoMap = (cfg) => { const m = {}; cfg.kho.forEach((k) => { m[k.code] = k; }); return m; };
  const show = (s) => '"' + s + '"';

  /** So sánh 2 bộ quy tắc → danh sách thay đổi đọc được. */
  function diffRules(a, b) {
    a = normalizeRules(a); b = normalizeRules(b);
    const out = [];
    const ma = khoMap(a), mb = khoMap(b);
    const who = (v) => (v ? v : '(trống)');
    for (const x of b.kiemTra) if (!a.kiemTra.includes(x)) out.push(`Thêm người kiểm tra ${x}`);
    for (const x of a.kiemTra) if (!b.kiemTra.includes(x)) out.push(`Bỏ người kiểm tra ${x}`);
    for (const k of b.kho) {
      const o = ma[k.code];
      if (!o) { out.push(`Thêm kho ${k.code}: Người TH ${who(k.nguoiTH)}, Người kiểm tra ${who(k.nguoiKT)}, Số lượng ${QTY_MODES[k.qty].toLowerCase()}`); continue; }
      if (o.nguoiTH !== k.nguoiTH) out.push(`Kho ${k.code}: Người TH ${who(o.nguoiTH)} thành ${who(k.nguoiTH)}`);
      if (o.nguoiKT !== k.nguoiKT) out.push(`Kho ${k.code}: Người kiểm tra ${who(o.nguoiKT)} thành ${who(k.nguoiKT)}`);
      if (o.qty !== k.qty) out.push(`Kho ${k.code}: Số lượng ${QTY_MODES[o.qty].toLowerCase()} thành ${QTY_MODES[k.qty].toLowerCase()}`);
    }
    for (const k of a.kho) if (!mb[k.code]) out.push(`Bỏ kho ${k.code}`);
    if (a.ktKhac !== b.ktKhac) out.push(`Kho khác: Người kiểm tra ${who(a.ktKhac)} thành ${who(b.ktKhac)}`);
    const T = { low: 'Ngưỡng nhỏ', high: 'Ngưỡng lớn', lowDec: 'Số lẻ khi ≤ ngưỡng nhỏ', midDec: 'Số lẻ ở giữa', highDec: 'Số lẻ khi ≥ ngưỡng lớn' };
    for (const k of Object.keys(T)) if (a.tier[k] !== b.tier[k]) out.push(`${T[k]}: ${formatVN(a.tier[k], 0)} thành ${formatVN(b.tier[k], 0)}`);
    if (a.lotSep !== b.lotSep) out.push(`Dấu tách Số lô SP: ${show(a.lotSep)} thành ${show(b.lotSep)}`);
    if (a.nameSep !== b.nameSep) out.push(`Dấu tách Tên SP: ${show(a.nameSep)} thành ${show(b.nameSep)}`);
    if (a.ngayTH !== b.ngayTH) out.push(`Ngày TH: ${DATE_STYLES[a.ngayTH]} thành ${DATE_STYLES[b.ngayTH]}`);
    if (a.nsxHsd !== b.nsxHsd) out.push(`NSX, HSD: ${DATE_STYLES[a.nsxHsd]} thành ${DATE_STYLES[b.nsxHsd]}`);
    return out;
  }

  // giữ để tương thích: Người TH theo bộ quy tắc mặc định
  const NGUOI_TH = {};
  DEFAULT_RULES.kho.forEach((k) => { NGUOI_TH[k.code] = k.nguoiTH; });

  // cache bộ quy tắc đã chuẩn hoá theo object gốc
  const ruleCache = new WeakMap();
  function R(cfg) {
    if (!cfg) cfg = DEFAULT_RULES;
    let r = ruleCache.get(cfg);
    if (!r) { r = normalizeRules(cfg); r.map = khoMap(r); ruleCache.set(cfg, r); }
    return r;
  }

  const norm = (s) => String(s == null ? '' : s).trim().toLowerCase().normalize('NFC');

  function colLetter(i) {
    let s = '';
    i += 1;
    while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }

  /**
   * Xác định dòng tiêu đề và vị trí cột.
   * grid: mảng 2 chiều giá trị (để dò tiêu đề).
   */
  function detectLayout(grid) {
    let headerRow = -1;
    for (let r = 0; r < Math.min(grid.length, 30); r++) {
      if ((grid[r] || []).some((v) => norm(v) === 'mã vật tư')) { headerRow = r; break; }
    }
    if (headerRow < 0) {
      return { ok: false, error: 'Không tìm thấy dòng tiêu đề có cột "Mã vật tư". File có đúng là bảng kê phiếu xuất (PXK) không?' };
    }
    const h1 = grid[headerRow] || [];
    const h2 = grid[headerRow + 1] || [];
    const cols = {};
    const missing = [];
    for (const [key, [level, name]] of Object.entries(HEADER_SPEC)) {
      const row = level === 1 ? h1 : h2;
      const idx = row.findIndex((v) => norm(v) === name);
      if (idx >= 0) cols[key] = idx;
      else { cols[key] = DEFAULT_COLS[key]; missing.push(name); }
    }
    return { ok: true, headerRow, dataStart: headerRow + 2, cols, missing };
  }

  // ---------- định dạng ----------

  const pad2 = (n) => String(n).padStart(2, '0');

  /** Số ngày Excel (1900) → {d,m,y}. */
  function excelSerialToDMY(serial) {
    const ms = Math.round((serial - 25569) * 86400000);
    const d = new Date(ms);
    return { d: d.getUTCDate(), m: d.getUTCMonth() + 1, y: d.getUTCFullYear() };
  }

  /** Chuẩn hoá ngày. style 'yy' → dd/mm/yy, 'yyyy' → dd/mm/yyyy. Chuỗi giữ nguyên. */
  function formatDate(v, style) {
    if (v == null || v === '') return '';
    if (typeof v === 'number' && isFinite(v)) {
      const { d, m, y } = excelSerialToDMY(v);
      return pad2(d) + '/' + pad2(m) + '/' + (style === 'yy' ? pad2(y % 100) : y);
    }
    if (v instanceof Date) {
      const y = v.getFullYear();
      return pad2(v.getDate()) + '/' + pad2(v.getMonth() + 1) + '/' + (style === 'yy' ? pad2(y % 100) : y);
    }
    return String(v).trim();
  }

  /** Đọc số từ ô (số hoặc chuỗi kiểu "1,234.50"). */
  function toNumber(v) {
    if (typeof v === 'number') return v;
    if (v == null) return NaN;
    const s = String(v).trim().replace(/,/g, '');
    return s === '' ? NaN : Number(s);
  }

  const nfCache = {};
  function formatVN(n, decimals) {
    const key = decimals;
    if (!nfCache[key]) {
      nfCache[key] = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }
    return nfCache[key].format(n);
  }

  const decText = (d) => (d === 0 ? 'số nguyên' : d + ' số lẻ');

  /** Số chữ số thập phân theo kho + giá trị. */
  function decimalsFor(kho, n, cfg) {
    const r = R(cfg);
    const k = r.map[kho];
    if (!k) return { d: 0, why: `Kho "${kho}" chưa có quy tắc → tạm để số nguyên`, unknown: true };
    if (k.qty === 'tier') {
      const t = r.tier;
      if (n <= t.low) return { d: t.lowDec, why: `Kho ${kho}: ${formatVN(n, t.lowDec)} ≤ ${formatVN(t.low, 0)} → ${decText(t.lowDec)}` };
      if (n >= t.high) return { d: t.highDec, why: `Kho ${kho}: ${formatVN(n, t.highDec)} ≥ ${formatVN(t.high, 0)} → ${decText(t.highDec)}` };
      return { d: t.midDec, why: `Kho ${kho}: ${formatVN(t.low, 0)} < giá trị < ${formatVN(t.high, 0)} → ${decText(t.midDec)}` };
    }
    const d = k.qty === 'd1' ? 1 : k.qty === 'd2' ? 2 : 0;
    return { d, why: `Kho ${kho} → ${decText(d)}` };
  }

  /** Tách cột W: "010126 - 2. Kem dưỡng mẫu A". */
  function splitTenSP(w, cfg) {
    const r = R(cfg);
    const s = String(w == null ? '' : w).trim();
    if (!s) return { soLo: '', ten: '', empty: true };
    const dash = s.indexOf(r.lotSep);
    const soLo = dash >= 0 ? s.slice(0, dash).trim() : '';
    const dot = s.indexOf(r.nameSep);
    const ten = dot >= 0 ? s.slice(dot + r.nameSep.length).trim() : '';
    return { soLo, ten, noDash: dash < 0, noDot: dot < 0 };
  }

  /**
   * Chuyển 1 dòng thô (đã lấy theo cột) → dữ liệu nhãn.
   * raw: {ngay, soPhieu, maVT, tenVT, dvt, maLo, soLuong, kho, hsd, tenSP, ncc, nsx}
   */
  function transform(raw, opts) {
    const cfg = opts && opts.rules;
    const r = R(cfg);
    const explain = {};
    const str = (v) => (v == null ? '' : String(v).trim());

    const kho = str(raw.kho).toUpperCase();

    // Số lượng
    const n = toNumber(raw.soLuong);
    let soLuong = '';
    const dvt = str(raw.dvt);
    if (isNaN(n)) {
      explain.soLuong = 'Cột J không đọc được số';
    } else {
      const rule = decimalsFor(kho, n, cfg);
      soLuong = formatVN(n, rule.d) + (dvt ? ' ' + dvt : '');
      explain.soLuong = `J = ${n} ; H (Đvt) = "${dvt}" ; ${rule.why}`;
    }

    // Tên SP & Số lô SP
    const sp = splitTenSP(raw.tenSP, cfg);
    explain.tenSP = sp.empty ? 'Cột W trống → để trống' : `W = "${str(raw.tenSP)}" → lấy phần sau dấu ${show(r.nameSep)} đầu tiên`;
    explain.soLoSP = sp.empty ? 'Cột W trống → để trống' : `W → lấy phần trước ${show(r.lotSep)} (thường là 6 số đầu)`;

    // Người TH
    let nguoiTH = '';
    if (r.map[kho]) {
      nguoiTH = r.map[kho].nguoiTH;
      explain.nguoiTH = `Kho (M) = ${kho} → ${nguoiTH ? '"' + nguoiTH + '"' : 'để trống'}`;
    } else {
      explain.nguoiTH = `Kho (M) = "${kho}" chưa có quy tắc → để trống`;
    }

    const ncc = str(raw.ncc);
    const nsx = formatDate(raw.nsx, r.nsxHsd);
    const hsd = formatDate(raw.hsd, r.nsxHsd);
    const ngayTH = formatDate(raw.ngay, r.ngayTH);
    explain.ncc = ncc ? 'Cột AC' : 'Cột AC trống → để trống';
    explain.nsx = nsx ? 'Cột AE' : 'Cột AE trống → để trống';
    explain.hsd = hsd ? 'Cột S' : 'Cột S trống → để trống';
    explain.ngayTH = 'Cột B, định dạng ' + DATE_STYLES[r.ngayTH];
    explain.tenNPL = 'Cột G';
    explain.maNPL = 'Cột F';
    explain.soLoNPL = 'Cột I';
    const nguoiKiemTra = r.map[kho] ? r.map[kho].nguoiKT : r.ktKhac;
    explain.nguoiKiemTra = r.map[kho]
      ? `Kho (M) = ${kho} → ${nguoiKiemTra ? '"' + nguoiKiemTra + '"' : 'để trống'}`
      : `Kho (M) = "${kho}" không có trong bảng → người kiểm tra của kho khác${nguoiKiemTra ? ' "' + nguoiKiemTra + '"' : ' (để trống)'}`;

    const label = {
        tenNPL: str(raw.tenVT),
        maNPL: str(raw.maVT),
        ncc,
        soLoNPL: str(raw.maLo),
        nsx,
        hsd,
        soLuong,
        soLoSP: sp.soLo,
        tenSP: sp.ten,
        ngayTH,
        nguoiTH,
        nguoiKiemTra,
    };
    return { label, explain, warnings: warningsFor(label, raw, undefined, cfg).map((w) => w.m) };
  }

  /**
   * Các loại cảnh báo. Người dùng chọn loại nào được báo (on = bật sẵn).
   * group: 'thieu' = thiếu dữ liệu, 'sai' = dữ liệu sai / cần xem lại.
   */
  const WARN_TYPES = [
    { id: 'noLot', group: 'thieu', on: true, label: 'Thiếu Số lô SP', hint: 'Cột W trống hoặc không có dấu tách Số lô SP' },
    { id: 'noName', group: 'thieu', on: true, label: 'Thiếu Tên SP', hint: 'Cột W trống hoặc không có dấu tách Tên SP' },
    { id: 'noNPL', group: 'thieu', on: false, label: 'Thiếu Mã NPL hoặc Tên NPL', hint: 'Cột F hoặc G trống' },
    { id: 'noLoNPL', group: 'thieu', on: false, label: 'Thiếu Số lô NPL', hint: 'Cột I trống' },
    { id: 'noNguoiTH', group: 'thieu', on: false, label: 'Không có Người TH', hint: 'Kho HH, hoặc kho chưa có quy tắc' },
    { id: 'noNguoiKT', group: 'thieu', on: false, label: 'Không có Người kiểm tra', hint: 'Kho được để trống Người kiểm tra' },
    { id: 'badQty', group: 'sai', on: false, label: 'Số lượng không đọc được', hint: 'Cột J không phải số' },
    { id: 'rounded', group: 'sai', on: false, label: 'Số lượng lẻ bị làm tròn', hint: 'Kho in số nguyên nhưng cột J có số lẻ' },
    { id: 'unknownKho', group: 'sai', on: false, label: 'Kho chưa có quy tắc', hint: 'Cột M không có trong bảng kho của quy tắc' },
    { id: 'badDate', group: 'sai', on: false, label: 'Ngày TH không đọc được', hint: 'Cột B không phải ngày' },
    { id: 'expired', group: 'sai', on: false, label: 'HSD trước Ngày TH', hint: 'Nguyên liệu đã hết hạn tại ngày thực hiện' },
  ];
  const DEFAULT_WARN = WARN_TYPES.filter((t) => t.on).map((t) => t.id);

  /**
   * Tất cả cảnh báo của 1 dòng, dạng [{t: id loại, m: lời báo}].
   * Tính từ nhãn cuối cùng (kể cả phần sửa tay), nên sửa tay xong thì cảnh báo tự hết.
   * enabled: danh sách id loại được báo (mặc định: DEFAULT_WARN); truyền null để lấy tất cả.
   */
  function warningsFor(label, raw, enabled, cfg) {
    raw = raw || {};
    const r = R(cfg);
    const str = (v) => (v == null ? '' : String(v).trim());
    const out = [];
    const add = (t, m) => out.push({ t, m });
    const wEmpty = !str(raw.tenSP);
    if (!str(label.soLoSP)) add('noLot', 'Thiếu Số lô SP' + (wEmpty ? ' (cột W trống)' : ' (cột W không có ' + show(r.lotSep) + ')'));
    if (!str(label.tenSP)) add('noName', 'Thiếu Tên SP' + (wEmpty ? ' (cột W trống)' : ' (cột W không có ' + show(r.nameSep) + ')'));
    if (!str(label.maNPL) || !str(label.tenNPL)) add('noNPL', 'Thiếu ' + (!str(label.maNPL) ? 'Mã NPL (cột F)' : 'Tên NPL (cột G)'));
    if (!str(label.soLoNPL)) add('noLoNPL', 'Thiếu Số lô NPL (cột I trống)');
    const kho = str(raw.kho).toUpperCase();
    const knownKho = !!r.map[kho];
    if (!str(label.nguoiKiemTra)) add('noNguoiKT', 'Không có Người kiểm tra' + (kho ? ` (kho ${kho})` : ' (cột M trống)'));
    if (!str(label.nguoiTH)) add('noNguoiTH', 'Không có Người TH' + (kho ? ` (kho ${kho})` : ' (cột M trống)'));
    if (!knownKho) add('unknownKho', kho ? `Kho "${kho}" chưa có quy tắc` : 'Cột M (Kho) trống');
    const n = toNumber(raw.soLuong);
    if (!str(label.soLuong)) add('badQty', 'Số lượng không đọc được (cột J = "' + str(raw.soLuong) + '")');
    else if (!isNaN(n) && knownKho && decimalsFor(kho, n, cfg).d === 0 && Math.abs(n - Math.round(n)) > 1e-9) {
      add('rounded', `Số lượng ${n} có số lẻ nhưng in thành số nguyên`);
    }
    const dTH = dateKey(raw.ngay);
    if (!str(label.ngayTH) || !isFinite(dTH)) add('badDate', 'Ngày TH không đọc được (cột B)');
    const dHSD = dateKey(raw.hsd);
    if (isFinite(dTH) && isFinite(dHSD) && dHSD < dTH) add('expired', `HSD ${str(label.hsd)} trước Ngày TH ${str(label.ngayTH)}`);
    if (enabled === null) return out;
    const on = new Set(enabled || DEFAULT_WARN);
    return out.filter((w) => on.has(w.t));
  }

  /**
   * Đọc toàn bộ sheet (dạng lưới ô SheetJS) → danh sách bản ghi.
   * cellAt(r, c) trả về giá trị thô của ô (số / chuỗi / '').
   */
  function parseRows(grid, cellAt, opts) {
    const layout = detectLayout(grid);
    if (!layout.ok) return layout;
    const { cols, dataStart } = layout;
    const records = [];
    for (let r = dataStart; r < grid.length; r++) {
      const loai = String(cellAt(r, cols.loaiCT) == null ? '' : cellAt(r, cols.loaiCT)).trim();
      const maVT = String(cellAt(r, cols.maVT) == null ? '' : cellAt(r, cols.maVT)).trim();
      // Bỏ dòng chữ ký / dòng trống: chỉ lấy dòng có mã chứng từ và mã vật tư
      if (!loai || !maVT || /người lập|ký/i.test(loai)) continue;
      const raw = {};
      for (const key of Object.keys(DEFAULT_COLS)) raw[key] = cellAt(r, cols[key]);
      const t = transform(raw, opts);
      records.push({ excelRow: r + 1, raw, ...t });
    }
    return { ok: true, layout, records };
  }

  /** Giá trị ngày để so sánh (số ngày Excel, hoặc chuỗi dd/mm/yy[yy]). */
  function dateKey(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(String(v == null ? '' : v).trim());
    if (!m) return Infinity;
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return Date.UTC(y, Number(m[2]) - 1, Number(m[1])) / 86400000 + 25569;
  }

  /**
   * Sắp xếp để nhãn cùng lô, cùng sản phẩm đứng liền nhau:
   *   1. Số lô SP (lô trống xuống cuối)
   *   2. Tên SP, theo thứ tự xuất hiện đầu tiên trong file (không xếp A-Z)
   *   3. Ngày TH (cũ trước), rồi thứ tự dòng gốc trong file
   */
  function sortByLot(records) {
    const groupFirst = new Map(); // "lô|tên SP" → vị trí xuất hiện đầu tiên
    const items = records.map((rec, i) => {
      const g = rec.label.soLoSP + '\u0001' + rec.label.tenSP;
      if (!groupFirst.has(g)) groupFirst.set(g, i);
      return { rec, i, g, d: dateKey(rec.raw && rec.raw.ngay) };
    });
    return items
      .sort((a, b) => {
        const la = a.rec.label.soLoSP, lb = b.rec.label.soLoSP;
        if (!la && lb) return 1;
        if (la && !lb) return -1;
        if (la !== lb) return la < lb ? -1 : 1;
        if (a.g !== b.g) return groupFirst.get(a.g) - groupFirst.get(b.g);
        if (a.d !== b.d) return a.d - b.d;
        return a.i - b.i;
      })
      .map((x) => x.rec);
  }

  return {
    DEFAULT_COLS, NGUOI_TH, DEFAULT_RULES, QTY_MODES, DATE_STYLES, normalizeRules, validateRules, diffRules, clone, colLetter, detectLayout, formatDate, formatVN,
    decimalsFor, splitTenSP, transform, warningsFor, WARN_TYPES, DEFAULT_WARN, parseRows, sortByLot, toNumber, dateKey,
  };
});
