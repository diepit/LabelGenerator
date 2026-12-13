/* Đọc workbook SheetJS → bản ghi nhãn. Dùng chung trình duyệt + Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ExcelReader = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function readSheet(XLSX, wb, Rules, opts) {
    let lastError = 'File không có sheet nào.';
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      if (!ws || !ws['!ref']) continue;
      const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
      const cellAt = (r, c) => {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (!cell || cell.v == null) return '';
        if (cell.t === 'n' || cell.t === 'd') return cell.v;
        return typeof cell.v === 'string' ? cell.v : String(cell.v);
      };
      const res = Rules.parseRows(grid, cellAt, opts);
      if (res.ok) { res.sheetName = name; return res; }
      lastError = res.error;
    }
    return { ok: false, error: lastError };
  }

  return { readSheet };
});
