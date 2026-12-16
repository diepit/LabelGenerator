/* Giao diện: tải file → kiểm tra → xem trước → Xuất Word / In */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // so khớp không phân biệt hoa/thường và dấu tiếng Việt
  const fold = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  const nextPaint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

  // phiên bản app (khai báo trong index.html) — gắn vào đường dẫn để không dùng file cũ trong bộ nhớ đệm
  const APP_VERSION = (document.querySelector('meta[name=app-version]') || {}).content || '1';
  const SETTINGS_KEY = 'nhan-cap-phat.settings';
  const WARN_KEY = 'nhan-cap-phat.warnTypes';
  const HIST_KEY = 'nhan-cap-phat.rulesHistory';
  const BY_KEY = 'nhan-cap-phat.editor'; // tên người sửa gần nhất
  const ROW_H = 30;          // chiều cao 1 dòng bảng (px) — cố định để vẽ ảo
  const OVERSCAN = 15;       // vẽ dư trên/dưới vùng nhìn thấy
  const state = {
    fileName: '',
    records: [],      // đã sắp theo Số lô SP
    selected: new Set(),
    filtered: [],
    previewLimit: 60,
    settings: loadSettings(),
    warnOn: loadWarnTypes(), // các loại cảnh báo đang bật
    history: loadHistory(),  // lịch sử bộ quy tắc
    current: null,    // bản ghi đang mở chi tiết
    stats: { warn: 0, lots: 0 },
    busy: false,
  };

  const FIELDS = [
    ['tenNPL', 'Tên NPL'], ['maNPL', 'Mã NPL'], ['ncc', 'NCC'], ['soLoNPL', 'Số lô NPL'],
    ['nsx', 'NSX'], ['hsd', 'HSD'], ['soLuong', 'Số lượng'], ['soLoSP', 'Số lô SP'],
    ['tenSP', 'Tên SP'], ['ngayTH', 'Ngày TH'], ['nguoiTH', 'Người TH'], ['nguoiKiemTra', 'Người kiểm tra'],
  ];
  const INPUTS = [
    ['ngay', 'B', 'Ngày'], ['soPhieu', 'C', 'Số phiếu'], ['maVT', 'F', 'Mã vật tư'], ['tenVT', 'G', 'Tên vật tư'],
    ['dvt', 'H', 'Đvt'], ['maLo', 'I', 'Mã lô'], ['soLuong', 'J', 'Số lượng'], ['kho', 'M', 'Kho'],
    ['hsd', 'S', 'HSD'], ['tenSP', 'W', 'Tên sản phẩm'], ['ncc', 'AC', 'Nhà cung cấp'], ['nsx', 'AE', 'Ngày sản xuất'],
  ];

  // ---------- cài đặt ----------
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      // cài đặt cũ (trước khi có cỡ chữ tối đa): lề cũ 2 mm nâng lên lề an toàn mới
      if (saved.fontMax == null && saved.inset === 2) delete saved.inset;
      delete saved.perPage; delete saved.gap;
      return Object.assign({}, Label.DEFAULT_SETTINGS, saved);
    }
    catch (e) { return Object.assign({}, Label.DEFAULT_SETTINGS); }
  }
  function saveSettings() { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); }
  function loadHistory() {
    try {
      const h = RulesHistory.load(JSON.parse(localStorage.getItem(HIST_KEY) || 'null'));
      if (h) return h;
    } catch (e) { /* tạo mới */ }
    return RulesHistory.create();
  }
  function saveHistory() { localStorage.setItem(HIST_KEY, JSON.stringify(state.history)); }
  const curRules = () => RulesHistory.currentRules(state.history);
  const ruleOpts = () => ({ rules: curRules() });
  function loadWarnTypes() {
    try {
      const v = JSON.parse(localStorage.getItem(WARN_KEY) || 'null');
      if (Array.isArray(v)) return new Set(v);
    } catch (e) { /* dùng mặc định */ }
    return new Set(Rules.DEFAULT_WARN);
  }

  // nhãn cuối cùng = kết quả quy tắc + phần sửa tay
  function labelOf(rec) {
    return Object.assign({}, rec.label, rec.edits || {});
  }
  const isEdited = (r) => !!(r.edits && Object.keys(r.edits).length);

  // chuỗi tìm kiếm đã bỏ dấu — tính sẵn 1 lần, tính lại khi sửa tay
  function indexRecord(r) {
    const L = labelOf(r);
    r._lot = fold(L.soLoSP);
    r._sp = fold(L.tenSP);
    r._hay = fold([L.soLoSP, L.tenSP, L.maNPL, L.tenNPL, L.soLoNPL, L.ncc, r.raw.soPhieu, r.excelRow].join(' '));
    r._kho = String(r.raw.kho).trim() || '(trống)';
    r._allWarn = Rules.warningsFor(L, r.raw, null, curRules());
    pickWarnings(r);
  }
  // chỉ giữ các loại cảnh báo đang bật
  function pickWarnings(r) {
    r.warnings = r._allWarn.filter((w) => state.warnOn.has(w.t)).map((w) => w.m);
  }

  const countWarn = () => state.records.filter((r) => r.warnings.length).length;

  function toast(msg, ms, kind) {
    const t = $('#toast');
    const icon = kind === 'error' ? 'ph-warning-circle' : 'ph-check-circle';
    t.innerHTML = `<i class="ph ${icon}"></i><span>${esc(msg)}</span>`;
    t.classList.toggle('is-error', kind === 'error');
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, ms || 3500);
  }

  // ---------- loader ----------
  const loader = {
    show(title, detail) {
      $('#loader-title').textContent = title;
      $('#loader-detail').textContent = detail || '';
      $('#loader-bar').classList.add('indeterminate');
      $('#loader-fill').style.width = '';
      $('#loader').hidden = false;
      document.body.classList.add('is-busy');
      state.busy = true;
    },
    progress(pct, detail) {
      if (detail != null) $('#loader-detail').textContent = detail;
      if (pct == null) { $('#loader-bar').classList.add('indeterminate'); $('#loader-fill').style.width = ''; return; }
      $('#loader-bar').classList.remove('indeterminate');
      $('#loader-fill').style.width = Math.max(0, Math.min(100, pct)) + '%';
    },
    hide() {
      $('#loader').hidden = true;
      document.body.classList.remove('is-busy');
      state.busy = false;
    },
  };

  // ---------- chạy nền (Web Worker), tự chạy trên trang nếu không có Worker ----------
  let worker;             // undefined = chưa thử, false = không dùng được
  let taskSeq = 0;
  const tasks = new Map();
  function getWorker() {
    if (worker !== undefined) return worker;
    try {
      worker = new Worker('worker.js?v=' + encodeURIComponent(APP_VERSION));
      worker.onmessage = (e) => {
        const m = e.data, t = tasks.get(m.id);
        if (!t) return;
        if (m.type === 'progress') t.onProgress && t.onProgress(m.pct, m.detail);
        else { tasks.delete(m.id); m.type === 'done' ? t.resolve(m.result) : t.reject(new Error(m.error)); }
      };
      worker.onerror = (e) => {
        // Worker không chạy được (vd. mở bằng file://) → chạy lại các việc đang chờ ngay trên trang
        e.preventDefault();
        worker = false;
        for (const [id, t] of tasks) { tasks.delete(id); runLocal(t.type, t.payload, t.onProgress).then(t.resolve, t.reject); }
      };
    } catch (e) { worker = false; }
    return worker;
  }
  function runTask(type, payload, onProgress) {
    const w = getWorker();
    if (!w) return runLocal(type, payload, onProgress);
    return new Promise((resolve, reject) => {
      const id = ++taskSeq;
      tasks.set(id, { type, payload, onProgress, resolve, reject });
      w.postMessage(Object.assign({ id, type }, payload));
    });
  }
  async function runLocal(type, payload, onProgress) {
    await nextPaint();
    if (type === 'parse') {
      const wb = XLSX.read(payload.buf, { type: 'array' });
      return ExcelReader.readSheet(XLSX, wb, Rules, payload.opts);
    }
    if (type === 'docx') {
      onProgress && onProgress(null, 'Đang tạo file Word…');
      await nextPaint();
      const doc = Label.buildDocx(docx, payload.labels, payload.settings);
      return docx.Packer.toBlob(doc);
    }
    throw new Error('Việc không xác định: ' + type);
  }

  // ---------- đọc file ----------
  async function handleFile(file) {
    if (!file || state.busy) return;
    loader.show('Đang mở file', file.name);
    try {
      const buf = await file.arrayBuffer();
      const res = await runTask('parse', { buf, opts: ruleOpts() }, (pct, d) => loader.progress(pct, d));
      if (!res.ok) { showFileError(res.error); return; }
      loader.progress(null, 'Đang sắp xếp theo Số lô SP và dựng bảng…');
      await nextPaint();
      state.fileName = file.name.replace(/\.[^.]+$/, '');
      state.records = Rules.sortByLot(res.records);
      state.records.forEach((r, i) => { r.id = i; indexRecord(r); });
      state.selected = new Set(state.records.map((r) => r.id));
      state.previewLimit = 60;
      state.stats = {
        warn: countWarn(),
        lots: new Set(state.records.map((r) => r.label.soLoSP).filter(Boolean)).size,
      };
      $('#file-name').textContent = file.name;
      $('#file-meta').textContent = `Sheet "${res.sheetName}", ${res.records.length.toLocaleString('vi-VN')} dòng dữ liệu` +
        (res.layout.missing.length ? `. Không thấy tiêu đề: ${res.layout.missing.join(', ')} (dùng vị trí cột mặc định)` : '');
      $('#file-info').textContent = '';
      $('#f-kho').value = '';
      buildKhoFilter();
      buildSpFilters();
      $('#work').hidden = false;
      $('#drop').hidden = true;
      $('#btn-docx').disabled = false;
      $('#btn-print').disabled = false;
      applyFilter();
    } catch (e) {
      console.error(e);
      showFileError('Không đọc được file: ' + e.message);
    } finally {
      loader.hide();
      $('#file').value = '';
    }
  }

  function showFileError(msg) {
    if ($('#drop').hidden) toast(msg, 6000, 'error');
    else $('#file-info').innerHTML = `<span class="err">${esc(msg)}</span>`;
  }

  // Kho: một hàng nút bấm, mỗi nút có số dòng; giá trị đang chọn nằm ở #f-kho (ẩn)
  function buildKhoFilter() {
    const counts = {};
    state.records.forEach((r) => { counts[r._kho] = (counts[r._kho] || 0) + 1; });
    state.khoCounts = counts;
    if (!counts[$('#f-kho').value]) $('#f-kho').value = '';
    renderKhoSeg();
  }
  function renderKhoSeg() {
    const cur = $('#f-kho').value, counts = state.khoCounts || {};
    const btn = (v, label, n) => `<button type="button" data-kho="${esc(v)}" aria-pressed="${cur === v}">${esc(label)}<small>${n.toLocaleString('vi-VN')}</small></button>`;
    $('#kho-seg').innerHTML = btn('', 'Tất cả', state.records.length) +
      Object.keys(counts).sort().map((k) => btn(k, k || '(trống)', counts[k])).join('');
  }

  // Danh sách gợi ý cho ô Số lô SP / Tên SP
  function buildSpFilters() {
    const lots = new Map(), names = new Map();
    state.records.forEach((r) => {
      const { soLoSP, tenSP } = r.label;
      if (soLoSP) {
        const x = lots.get(soLoSP) || { n: 0, names: new Set() };
        x.n++; if (tenSP) x.names.add(tenSP); lots.set(soLoSP, x);
      }
      if (tenSP) names.set(tenSP, (names.get(tenSP) || 0) + 1);
    });
    $('#dl-lot').innerHTML = [...lots.keys()].sort().map((k) => {
      const x = lots.get(k);
      return `<option value="${esc(k)}">${esc([...x.names].join(' / '))} (${x.n} nhãn)</option>`;
    }).join('');
    $('#dl-sp').innerHTML = [...names.keys()].sort((a, b) => a.localeCompare(b, 'vi')).map((k) =>
      `<option value="${esc(k)}">${names.get(k)} nhãn</option>`).join('');
    $('#f-lot').value = ''; $('#f-sp').value = '';
  }

  // ---------- lọc ----------
  function applyFilter() {
    const q = fold($('#q').value.trim());
    const fLot = fold($('#f-lot').value.trim());
    const fSp = fold($('#f-sp').value.trim());
    const kho = $('#f-kho').value;
    const onlyWarn = $('#f-warn').checked;
    state.filtered = state.records.filter((r) =>
      (!kho || r._kho === kho) &&
      (!onlyWarn || r.warnings.length) &&
      (!fLot || r._lot.includes(fLot)) &&
      (!fSp || r._sp.includes(fSp)) &&
      (!q || r._hay.includes(q)));
    $('.table-wrap').scrollTop = 0;
    renderKhoSeg();
    renderFilterResult();
    renderGrid();
    renderSummary();
    if (!$('#tab-preview').hidden) renderPreview();
  }

  // Dòng kết quả dưới bộ lọc: đang hiện bao nhiêu dòng, lọc theo gì; nhãn nút chọn đổi theo
  function renderFilterResult() {
    const total = state.records.length, shown = state.filtered.length;
    const parts = [];
    const v = (id) => $(id).value.trim();
    if (v('#f-lot')) parts.push(`lô “${esc(v('#f-lot'))}”`);
    if (v('#f-sp')) parts.push(`tên SP “${esc(v('#f-sp'))}”`);
    if (v('#q')) parts.push(`“${esc(v('#q'))}”`);
    if ($('#f-kho').value) parts.push(`kho ${esc($('#f-kho').value)}`);
    if ($('#f-warn').checked) parts.push('có cảnh báo');
    const on = parts.length > 0;
    const n = (x) => x.toLocaleString('vi-VN');
    $('#filter-result').innerHTML = !on
      ? `<b>${n(total)}</b> dòng, chưa lọc`
      : shown
        ? `Đang hiện <b class="on">${n(shown)}</b> / ${n(total)} dòng, lọc theo ${parts.join(', ')}`
        : `Không có dòng nào khớp ${parts.join(', ')}`;
    $('#btn-clear-filter').hidden = !on;
    $('#sel-all span').textContent = on ? `Chọn in ${n(shown)} dòng này` : 'Chọn in tất cả';
    $('#sel-none span').textContent = on ? `Bỏ chọn ${n(shown)} dòng này` : 'Bỏ chọn tất cả';
    $('#sel-all').disabled = $('#sel-none').disabled = !shown;
  }

  function clearFilters() {
    ['#f-lot', '#f-sp', '#q', '#f-kho'].forEach((id) => { $(id).value = ''; });
    $('#f-warn').checked = false;
    applyFilter();
  }

  function renderSummary() {
    const total = state.records.length;
    const edited = state.records.filter(isEdited).length;
    const sel = state.selected.size;
    const warnOn = $('#f-warn').checked;
    $('#summary').innerHTML =
      `<div class="stat"><b>${total.toLocaleString('vi-VN')}</b><span>dòng trong file</span></div>` +
      `<div class="stat"><b>${state.stats.lots}</b><span>số lô SP</span></div>` +
      `<button type="button" class="stat${state.stats.warn ? ' is-warn' : ''}${warnOn ? ' is-on' : ''}" id="stat-warn" title="${esc('Bấm để lọc. Đang báo: ' + (warnTypesText() || 'không loại nào'))}"><b>${state.stats.warn}</b><span>dòng có cảnh báo</span></button>` +
      `<div class="stat"><b>${edited}</b><span>dòng đã sửa tay</span></div>` +
      `<div class="stat is-print"><b>${sel.toLocaleString('vi-VN')}</b><span>nhãn sẽ in, mỗi nhãn 1 trang</span></div>`;
    $('#count-preview').textContent = sel.toLocaleString('vi-VN');
  }

  // ---------- bảng ảo: chỉ vẽ các dòng đang nhìn thấy ----------
  function rowHTML(r, prev) {
    const L = labelOf(r);
    const newLot = !prev || L.soLoSP !== prev.soLoSP;
    const newSp = !newLot && L.tenSP !== prev.tenSP;
    const ed = r.edits || {};
    const td = (k, cls) => `<td class="${cls || ''}${ed[k] != null ? ' edited' : ''}" title="${esc(L[k])}${r.explain[k] ? '\n(' + esc(r.explain[k]) + ')' : ''}">${esc(L[k])}</td>`;
    return `<tr data-id="${r.id}" class="${newLot ? 'lot-start' : ''}${newSp ? 'sp-start' : ''}${r.warnings.length ? ' has-warn' : ''}">` +
      `<td class="c-sel"><input type="checkbox" ${state.selected.has(r.id) ? 'checked' : ''}></td>` +
      `<td class="num muted">${r.excelRow}</td>` +
      td('soLoSP', 'mono') + td('tenSP') + td('maNPL', 'mono') + td('tenNPL') + td('soLoNPL', 'mono') +
      td('soLuong', 'num') + td('ncc') + td('nsx') + td('hsd') + td('ngayTH') + td('nguoiTH') +
      `<td>${esc(r.raw.kho)}</td>` +
      `<td title="${esc(r.warnings.join('\n'))}">${r.warnings.length ? `<span class="chip-warn"><i class="ph ph-warning"></i>${r.warnings.length}</span>` : ''}</td></tr>`;
  }

  let gridFrame = 0;
  function scheduleGrid() {
    if (gridFrame) return;
    gridFrame = requestAnimationFrame(() => { gridFrame = 0; renderGrid(); });
  }

  function renderGrid() {
    const wrap = $('.table-wrap');
    const tb = $('#grid tbody');
    const list = state.filtered;
    if (!list.length) {
      tb.innerHTML = '<tr><td colspan="15" class="empty"><div class="empty-state"><i class="ph ph-funnel"></i><b>Không có dòng nào khớp bộ lọc</b><span>Xoá bớt điều kiện lọc ở trên để xem lại các dòng.</span></div></td></tr>';
      $('#chk-head').checked = false;
      return;
    }
    const viewH = wrap.clientHeight || 600;
    const start = Math.max(0, Math.floor(wrap.scrollTop / ROW_H) - OVERSCAN);
    const end = Math.min(list.length, Math.ceil((wrap.scrollTop + viewH) / ROW_H) + OVERSCAN);
    let html = start > 0 ? `<tr class="vpad" style="height:${start * ROW_H}px"><td colspan="15"></td></tr>` : '';
    for (let i = start; i < end; i++) {
      const prev = i > 0 ? labelOf(list[i - 1]) : null;
      html += rowHTML(list[i], prev);
    }
    if (end < list.length) html += `<tr class="vpad" style="height:${(list.length - end) * ROW_H}px"><td colspan="15"></td></tr>`;
    tb.innerHTML = html;
    $('#chk-head').checked = list.every((r) => state.selected.has(r.id));
  }

  // ---------- chi tiết ----------
  function openDetail(id) {
    const r = state.records[id];
    if (!r) return;
    state.current = r;
    $('#detail-title').textContent = `Dòng Excel ${r.excelRow} · phiếu ${r.raw.soPhieu}`;
    $('#detail-input').innerHTML = INPUTS.map(([k, col, name]) => {
      let v = r.raw[k];
      if (k === 'ngay' && typeof v === 'number') v = v + '  (= ' + Rules.formatDate(v, 'yy') + ')';
      return `<tr><th><span class="col">${col}</span> ${esc(name)}</th><td>${esc(v)}</td></tr>`;
    }).join('');
    renderDetailOutput();
    $('#detail').showModal();
  }

  function renderDetailOutput() {
    const r = state.current;
    const L = labelOf(r);
    const ed = r.edits || {};
    $('#detail-output').innerHTML = FIELDS.map(([k, name]) =>
      `<tr><th>${esc(name)}</th><td><input data-k="${k}" value="${esc(L[k])}" class="${ed[k] != null ? 'edited' : ''}">` +
      `<div class="why">${esc(r.explain[k] || '')}</div></td></tr>`).join('');
    $('#detail-warns').innerHTML = r.warnings.map((w) => `<li><i class="ph ph-warning"></i><span>${esc(w)}</span></li>`).join('');
    renderDetailLabel();
  }

  function renderDetailLabel() {
    const L = labelOf(state.current);
    const layout = Label.computeLayout(L, state.settings);
    $('#detail-label').innerHTML = Label.renderLabelHTML(L, state.settings, layout) +
      (layout.overflow ? '<p class="err">Chữ quá dài, nhãn có thể bị cắt. Hãy rút gọn nội dung.</p>' : `<p class="muted">Cỡ chữ ${layout.z.body}pt</p>`);
  }

  // ---------- xem trước ----------
  function selectedRecords() {
    return state.records.filter((r) => state.selected.has(r.id));
  }

  function renderPreview() {
    const recs = selectedRecords();
    const shown = recs.slice(0, state.previewLimit);
    let overflow = 0;
    $('#preview').innerHTML = shown.map((r) => {
      const L = labelOf(r);
      const layout = Label.computeLayout(L, state.settings);
      if (layout.overflow) overflow++;
      return `<figure data-id="${r.id}">${Label.renderLabelHTML(L, state.settings, layout)}<figcaption>Dòng ${r.excelRow}, ${L.soLoSP ? 'lô ' + esc(L.soLoSP) : 'chưa có lô'}</figcaption></figure>`;
    }).join('');
    if (!recs.length) {
      $('#preview').innerHTML = '';
      $('#preview-hint').innerHTML = '<span class="empty-state"><i class="ph ph-eye"></i><b>Chưa chọn nhãn nào</b><span>Tick các dòng ở tab Kiểm tra dữ liệu để xem trước nhãn.</span></span>';
      $('#btn-more').hidden = true;
      return;
    }
    $('#preview-hint').innerHTML = `Đang hiện ${shown.length.toLocaleString('vi-VN')} / ${recs.length.toLocaleString('vi-VN')} nhãn đã chọn (đúng thứ tự in). Bấm vào nhãn để xem chi tiết.` +
      (overflow ? ` <span class="err">${overflow} nhãn chữ quá dài.</span>` : '');
    $('#btn-more').hidden = recs.length <= state.previewLimit;
  }

  // ---------- Word ----------
  async function exportDocx() {
    const recs = selectedRecords();
    if (!recs.length) return toast('Chưa chọn nhãn nào.', 3500, 'error');
    if (state.busy) return;
    loader.show('Đang xuất Word', `${recs.length.toLocaleString('vi-VN')} nhãn`);
    loader.progress(0);
    try {
      const blob = await runTask('docx', { labels: recs.map(labelOf), settings: state.settings }, (pct, d) => loader.progress(pct, d));
      loader.progress(100, 'Đang tải file về…');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Nhan cap phat - ${state.fileName || 'PXK'}.docx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast(`Đã xuất ${recs.length.toLocaleString('vi-VN')} nhãn ra Word.`);
    } catch (e) {
      console.error(e); toast('Lỗi khi tạo file Word: ' + e.message, 6000, 'error');
    } finally {
      loader.hide();
    }
  }

  // ---------- In ----------
  async function printLabels() {
    const recs = selectedRecords();
    if (!recs.length) return toast('Chưa chọn nhãn nào.', 3500, 'error');
    if (state.busy) return;
    const s = state.settings;
    loader.show('Đang chuẩn bị bản in', `${recs.length.toLocaleString('vi-VN')} nhãn`);
    loader.progress(0);
    await nextPaint();
    try {
      // Mỗi nhãn một trang, trang đúng bằng khổ nhãn
      $('#print-page-style').textContent = `@page { size: ${s.labelW}mm ${s.labelH}mm; margin: 0; }`;
      const parts = [];
      let lastPaint = performance.now();
      for (let i = 0; i < recs.length; i++) {
        // thấp hơn khổ giấy 0,5 mm (phần cắt nằm trong lề dưới) để làm tròn không đẩy sang trang trắng
        parts.push(`<div class="print-page" style="width:${s.labelW}mm;height:${s.labelH - 0.5}mm">${Label.renderLabelHTML(labelOf(recs[i]), s)}</div>`);
        if (performance.now() - lastPaint > 60) {
          loader.progress(Math.round(((i + 1) / recs.length) * 90), `Đang dựng nhãn ${(i + 1).toLocaleString('vi-VN')} / ${recs.length.toLocaleString('vi-VN')}`);
          await nextPaint();
          lastPaint = performance.now();
        }
      }
      loader.progress(95, 'Đang mở hộp thoại in… (trình duyệt cần thêm vài giây với nhiều nhãn)');
      await nextPaint();
      $('#print-area').innerHTML = parts.join('');
      await nextPaint();
    } finally {
      loader.hide();
    }
    await nextPaint();
    if (localStorage.getItem(PRINT_HELP_KEY) === 'off') window.print();
    else openPrintHelp();
  }

  // Trang căn chỉnh: thước mm từ mép trên trang, để đo máy in lệch bao nhiêu
  async function printCalibration() {
    const s = state.settings;
    $('#settings').close();
    $('#print-page-style').textContent = `@page { size: ${s.labelW}mm ${s.labelH}mm; margin: 0; }`;
    let marks = '';
    for (let y = 0; y <= s.labelH - 4; y += 2) {
      const major = y % 10 === 0;
      marks += `<div class="cal-tick${major ? ' major' : ''}" style="top:${y}mm"></div>` +
        (major ? `<div class="cal-num" style="top:${y}mm">${y}</div><div class="cal-num r" style="top:${y}mm">${y}</div>` : '');
    }
    $('#print-area').innerHTML = `<div class="print-page cal-page" style="width:${s.labelW}mm;height:${s.labelH - 0.5}mm">${marks}` +
      `<div class="cal-text">TRANG CĂN CHỈNH<br>Số nằm sát mép trên tem = số mm máy in lệch lên</div></div>`;
    await nextPaint();
    openPrintHelp();
  }

  // Hộp nhắc cài đặt hộp thoại in: trang web không tự tắt được dòng ngày giờ / đường link / số trang
  const PRINT_HELP_KEY = 'nhan-cap-phat.printHelp';
  function openPrintHelp(onlyShow) {
    const s = state.settings;
    $('#ph-size').textContent = `${s.labelW} × ${s.labelH} mm`;
    $('#ph-off').checked = localStorage.getItem(PRINT_HELP_KEY) === 'off';
    $('#ph-go').hidden = !!onlyShow;
    $('#print-help').returnValue = '';
    $('#print-help').showModal();
  }

  // ---------- cài đặt ----------
  function openSettings() {
    const f = $('#settings-form');
    for (const [k, v] of Object.entries(state.settings)) if (f.elements[k]) f.elements[k].value = v;
    $('#settings').showModal();
  }
  function readSettingsForm() {
    const f = $('#settings-form');
    const s = Object.assign({}, state.settings);
    for (const k of ['labelW', 'labelH', 'inset']) s[k] = Math.max(0, Number(f.elements[k].value) || Label.DEFAULT_SETTINGS[k]);
    s.offsetY = Math.min(25, Math.max(-25, Math.round((Number(f.elements.offsetY.value) || 0) * 2) / 2));
    s.fontMax = Math.min(120, Math.max(50, Math.round(Number(f.elements.fontMax.value) || Label.DEFAULT_SETTINGS.fontMax)));
    s.title = f.elements.title.value.trim() || Label.DEFAULT_SETTINGS.title;
    s.company = f.elements.company.value.trim() || Label.DEFAULT_SETTINGS.company;
    return s;
  }

  // ---------- loại cảnh báo ----------
  const warnTypesText = () => Rules.WARN_TYPES.filter((t) => state.warnOn.has(t.id)).map((t) => t.label).join(', ');
  function renderWarnTypesBtn() {
    $('#warn-types-count').textContent = `${state.warnOn.size}/${Rules.WARN_TYPES.length}`;
    $('#f-warn-label').title = 'Đang báo: ' + (warnTypesText() || 'không loại nào');
  }
  function openWarnTypes() {
    const counts = {};
    state.records.forEach((r) => new Set(r._allWarn.map((w) => w.t)).forEach((t) => { counts[t] = (counts[t] || 0) + 1; }));
    const has = state.records.length > 0;
    const group = (g, title) => `<div class="warn-group"><h3>${title}</h3>` +
      Rules.WARN_TYPES.filter((t) => t.group === g).map((t) =>
        `<label class="warn-row"><input type="checkbox" name="${t.id}"${state.warnOn.has(t.id) ? ' checked' : ''}>` +
        `<b>${esc(t.label)}</b><small>${esc(t.hint)}</small>` +
        (has ? `<span class="count${counts[t.id] ? ' has' : ''}" title="Số dòng trong file đang mở">${(counts[t.id] || 0).toLocaleString('vi-VN')} dòng</span>` : '') +
        `</label>`).join('') + `</div>`;
    $('#warn-list').innerHTML = group('thieu', 'Thiếu dữ liệu') + group('sai', 'Dữ liệu sai hoặc cần xem lại');
    $('#warn-dlg').showModal();
  }
  function applyWarnTypes(ids) {
    state.warnOn = new Set(ids);
    localStorage.setItem(WARN_KEY, JSON.stringify([...state.warnOn]));
    state.records.forEach(pickWarnings);
    state.stats.warn = countWarn();
    renderWarnTypesBtn();
    if (state.records.length) applyFilter();
  }

  // ---------- quy tắc xử lý: xem, sửa, lịch sử ----------
  const fmtTime = (iso) => {
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  const nf0 = (n) => Number(n).toLocaleString('vi-VN');
  const decTxt = (d) => (d === 0 ? 'số nguyên' : d + ' số lẻ');
  const sepTxt = (s) => `<code>${esc(s.replace(/ /g, '␣'))}</code>`;

  function renderRulesView() {
    const h = state.history, ver = RulesHistory.get(h, h.current), R = ver.rules, t = R.tier;
    $('#rules-ver').textContent = `Đang dùng phiên bản ${ver.v}`;
    $('#rules-ver-meta').textContent = [fmtTime(ver.at), ver.by, ver.note].filter(Boolean).join(', ');
    $('#rules-hist-count').textContent = h.versions.length;
    const tierKho = R.kho.filter((k) => k.qty === 'tier').map((k) => k.code);
    const byMode = (m) => R.kho.filter((k) => k.qty === m).map((k) => k.code).join(', ');
    const parts = [];
    if (byMode('int')) parts.push(`Kho ${byMode('int')}: số nguyên.`);
    if (byMode('d1')) parts.push(`Kho ${byMode('d1')}: 1 số lẻ.`);
    if (byMode('d2')) parts.push(`Kho ${byMode('d2')}: 2 số lẻ.`);
    if (tierKho.length) parts.push(`Kho ${tierKho.join(', ')}: tới ${nf0(t.low)} có ${decTxt(t.lowDec)}, trên ${nf0(t.low)} tới dưới ${nf0(t.high)} có ${decTxt(t.midDec)}, từ ${nf0(t.high)} có ${decTxt(t.highDec)}.`);
    parts.push('Kho khác: số nguyên.');
    $('#rv-qty').textContent = parts.join(' ');
    $('#rv-ten').innerHTML = `Phần sau dấu ${sepTxt(R.nameSep)} đầu tiên.`;
    $('#rv-lot').innerHTML = `Phần trước dấu ${sepTxt(R.lotSep)}, thường là 6 số đầu. Mã có dấu gạch bên trong (vd. <code>XY26-A1</code>) lấy nguyên.`;
    $('#rv-ngay').textContent = `Định dạng ${Rules.DATE_STYLES[R.ngayTH]}.`;
    $('#rv-nsx').textContent = $('#rv-hsd').textContent = `Định dạng ${Rules.DATE_STYLES[R.nsxHsd]}.`;
    const v = (x) => (x ? esc(x) : '<span class="empty-v">để trống</span>');
    $('#rv-kho').innerHTML = R.kho.map((k) => `<tr><td>${esc(k.code)}</td><td>${v(k.nguoiTH)}</td><td>${v(k.nguoiKT)}</td><td>${Rules.QTY_MODES[k.qty]}</td></tr>`).join('');
    $('#rv-khac').innerHTML = `Người TH để trống, Người kiểm tra: ${v(R.ktKhac)}, Số lượng số nguyên.`;
    $('#rv-kt').textContent = R.kiemTra.join(', ') || 'Chưa có ai.';
  }

  // áp bộ quy tắc đang dùng cho file đang mở (giữ phần sửa tay và lựa chọn)
  async function reapplyRules() {
    if (!state.records.length) return 0;
    loader.show('Đang áp quy tắc mới', `${state.records.length.toLocaleString('vi-VN')} dòng`);
    await nextPaint();
    try {
      const opts = ruleOpts();
      let changed = 0;
      const sel = new Set(state.records.filter((r) => state.selected.has(r.id)));
      state.records.forEach((r) => {
        const t = Rules.transform(r.raw, opts);
        if (Object.keys(t.label).some((k) => t.label[k] !== r.label[k])) changed++;
        r.label = t.label; r.explain = t.explain;
      });
      state.records = Rules.sortByLot(state.records);
      state.records.forEach((r, i) => { r.id = i; indexRecord(r); });
      state.selected = new Set(state.records.filter((r) => sel.has(r)).map((r) => r.id));
      state.stats = { warn: countWarn(), lots: new Set(state.records.map((r) => r.label.soLoSP).filter(Boolean)).size };
      // giữ nguyên bộ lọc đang dùng
      const keep = ['#f-kho', '#f-lot', '#f-sp'].map((id) => [id, $(id).value]);
      buildSpFilters(); buildKhoFilter();
      keep.forEach(([id, v]) => { $(id).value = v; });
      if (!state.khoCounts[$('#f-kho').value]) $('#f-kho').value = '';
      applyFilter();
      return changed;
    } finally { loader.hide(); }
  }

  // --- hộp sửa quy tắc ---
  const qtyOptions = (v) => Object.entries(Rules.QTY_MODES).map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('');
  // danh sách người kiểm tra đang có trong hộp sửa
  const formKT = () => [...$('#re-kt').querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean);
  const ktOptions = (v) => {
    const list = formKT();
    if (v && !list.includes(v)) list.push(v); // giữ giá trị cũ để báo lỗi rõ ràng
    return `<option value=""${!v ? ' selected' : ''}>(để trống)</option>` +
      list.map((x) => `<option value="${esc(x)}"${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('');
  };
  // cập nhật các ô chọn Người kiểm tra khi danh sách đổi (giữ lựa chọn; đổi tên thì theo tên mới)
  function refreshKTSelects(renamed) {
    document.querySelectorAll('#re-kho [data-f=nguoiKT], #re-khac').forEach((sel) => {
      let v = sel.value;
      if (renamed && v === renamed[0]) v = renamed[1];
      sel.innerHTML = ktOptions(v);
    });
  }
  const ktItemHTML = (name) => `<div class="kt-item"><input value="${esc(name)}" data-old="${esc(name)}" aria-label="Tên người kiểm tra" placeholder="Tên người kiểm tra">` +
    `<button class="btn ghost icon" type="button" data-del-kt aria-label="Xoá người kiểm tra"><i class="ph ph-x"></i></button></div>`;
  function khoRowHTML(k) {
    return `<tr><td><input data-f="code" value="${esc(k.code)}" placeholder="vd. KNVL" aria-label="Mã kho" spellcheck="false"></td>` +
      `<td><input data-f="nguoiTH" value="${esc(k.nguoiTH)}" placeholder="để trống" aria-label="Người TH"></td>` +
      `<td><select data-f="nguoiKT" aria-label="Người kiểm tra">${ktOptions(k.nguoiKT)}</select></td>` +
      `<td><select data-f="qty" aria-label="Số lượng">${qtyOptions(k.qty)}</select></td>` +
      `<td><button class="btn ghost icon" type="button" data-del aria-label="Xoá kho"><i class="ph ph-x"></i></button></td></tr>`;
  }
  function fillRulesForm(R) {
    const f = $('#rules-form');
    $('#re-kt').innerHTML = R.kiemTra.map(ktItemHTML).join('');
    $('#re-kho').innerHTML = R.kho.map(khoRowHTML).join('');
    $('#re-khac').innerHTML = ktOptions(R.ktKhac);
    for (const k of ['low', 'high', 'lowDec', 'midDec', 'highDec']) f.elements[k].value = R.tier[k];
    for (const k of ['lotSep', 'nameSep', 'ngayTH', 'nsxHsd']) f.elements[k].value = R[k];
    rulesFormChanged();
  }
  function readRulesForm() {
    const f = $('#rules-form');
    return {
      kiemTra: [...$('#re-kt').querySelectorAll('input')].map((i) => i.value),
      kho: [...$('#re-kho').rows].map((tr) => ({
        code: tr.querySelector('[data-f=code]').value, nguoiTH: tr.querySelector('[data-f=nguoiTH]').value,
        nguoiKT: tr.querySelector('[data-f=nguoiKT]').value, qty: tr.querySelector('[data-f=qty]').value,
      })),
      ktKhac: $('#re-khac').value,
      tier: { low: f.elements.low.value, high: f.elements.high.value, lowDec: f.elements.lowDec.value, midDec: f.elements.midDec.value, highDec: f.elements.highDec.value },
      lotSep: f.elements.lotSep.value, nameSep: f.elements.nameSep.value, ngayTH: f.elements.ngayTH.value, nsxHsd: f.elements.nsxHsd.value,
    };
  }
  let diffTimer;
  function rulesFormChanged() {
    const draft = readRulesForm();
    const sp = Rules.splitTenSP($('#re-try').value, draft.lotSep && draft.nameSep ? draft : null);
    $('#re-try-out').innerHTML = `Số lô SP: <b>${esc(sp.soLo) || '(trống)'}</b>. Tên SP: <b>${esc(sp.ten) || '(trống)'}</b>.`;
    clearTimeout(diffTimer);
    diffTimer = setTimeout(() => {
      const errs = Rules.validateRules(draft);
      $('#re-err').textContent = errs.join(' ');
      if (errs.length) { $('#re-diff').innerHTML = ''; return; }
      const changes = Rules.diffRules(curRules(), draft);
      let impact = '';
      if (changes.length && state.records.length) {
        const opts = { rules: Rules.normalizeRules(draft) };
        const n = state.records.filter((r) => { const L = Rules.transform(r.raw, opts).label; return Object.keys(L).some((k) => L[k] !== r.label[k]); }).length;
        impact = `<p class="impact">Với file đang mở: ${n.toLocaleString('vi-VN')} / ${state.records.length.toLocaleString('vi-VN')} nhãn sẽ thay đổi.</p>`;
      }
      $('#re-diff').innerHTML = changes.length
        ? `<b>Thay đổi so với phiên bản ${state.history.current}:</b><ul>${changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>${impact}`
        : '<span class="muted">Chưa có thay đổi nào.</span>';
    }, 200);
  }
  function openRulesEdit() {
    fillRulesForm(curRules());
    const f = $('#rules-form');
    f.elements.by.value = localStorage.getItem(BY_KEY) || '';
    f.elements.note.value = '';
    $('#rules-dlg-sub').textContent = `Đang sửa từ phiên bản ${state.history.current}. Lưu thành phiên bản mới, bản cũ vẫn giữ trong Lịch sử.`;
    $('#re-err').textContent = '';
    $('#rules-dlg').showModal();
  }
  async function commitHistory(res, okMsg) {
    state.history = res.history;
    saveHistory();
    renderRulesView();
    const changed = await reapplyRules();
    toast(okMsg + (state.records.length ? ` ${changed.toLocaleString('vi-VN')} nhãn thay đổi.` : ''), 4500);
  }
  async function saveRulesEdit() {
    const f = $('#rules-form');
    const by = f.elements.by.value.trim(), note = f.elements.note.value.trim();
    if (!note) { $('#re-err').textContent = 'Nhập lý do sửa để sau này tra lại được.'; f.elements.note.focus(); return; }
    const res = RulesHistory.save(state.history, readRulesForm(), { by, note });
    if (!res.ok) { $('#re-err').textContent = res.errors.join(' '); return; }
    if (by) localStorage.setItem(BY_KEY, by);
    $('#rules-dlg').close();
    await commitHistory(res, `Đã lưu phiên bản ${res.history.current}.`);
  }

  // --- lịch sử ---
  function renderHistory() {
    const h = state.history;
    $('#hist-list').innerHTML = h.versions.slice().reverse().map((x) => {
      const on = x.v === h.current;
      const meta = [fmtTime(x.at), x.by && 'người sửa: ' + x.by].filter(Boolean).map(esc).join(', ');
      const changes = x.changes.length ? `<ul>${x.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '';
      return `<li><div class="h-title">Phiên bản ${x.v}${on ? ' <span class="tag on">Đang dùng</span>' : ''}${x.from ? ` <span class="tag">quay về từ bản ${x.from}</span>` : ''}</div>` +
        `<div class="h-meta">${meta}${x.note ? '. ' + esc(x.note) : ''}</div>${changes}` +
        (on ? '' : `<div class="h-act"><button class="btn small" type="button" data-rollback="${x.v}"><i class="ph ph-arrow-counter-clockwise"></i>Quay về bản này</button></div>`) +
        `</li>`;
    }).join('');
  }
  async function doRollback(v) {
    const diff = Rules.diffRules(curRules(), RulesHistory.get(state.history, v).rules);
    const msg = `Quay về phiên bản ${v}?\n\nSẽ tạo phiên bản mới với nội dung của bản ${v}:\n- ` + (diff.join('\n- ') || 'không khác bản đang dùng') +
      '\n\nBản đang dùng vẫn được giữ trong lịch sử.';
    if (!window.confirm(msg)) return;
    const res = RulesHistory.rollback(state.history, v, { by: localStorage.getItem(BY_KEY) || '' });
    if (!res.ok) return toast(res.errors.join(' '), 4000, 'error');
    $('#hist-dlg').close();
    await commitHistory(res, `Đã quay về nội dung phiên bản ${v} (lưu thành phiên bản ${res.history.current}).`);
  }
  function exportHistory() {
    const blob = new Blob([JSON.stringify(state.history, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `quy-tac-nhan-cap-phat-v${state.history.current}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function importHistory(file) {
    if (!file) return;
    let h = null;
    try { h = RulesHistory.load(JSON.parse(await file.text())); } catch (e) { h = null; }
    if (!h) return toast('File không phải lịch sử quy tắc của app này.', 4000, 'error');
    if (!window.confirm(`Thay lịch sử trên máy này bằng file đã chọn?\nFile có ${h.versions.length} phiên bản, đang dùng phiên bản ${h.current}.\n\nNên tải lịch sử hiện tại về trước để giữ lại.`)) return;
    $('#hist-dlg').close();
    await commitHistory({ history: h }, `Đã nhập lịch sử, đang dùng phiên bản ${h.current}.`);
  }

  function refreshAll() {
    renderGrid(); renderSummary();
    if (!$('#tab-preview').hidden) renderPreview();
  }

  // ---------- sự kiện ----------
  // ---------- khoá mã PIN cho phần sửa quy tắc ----------
  // pin-config.js chưa có mã thì không khoá. Mở khoá giữ tới khi bấm Khoá lại hoặc đóng trang.
  const UNLOCK_KEY = 'nhan-cap-phat.unlocked';
  const pinCfg = () => window.PIN_CONFIG;
  const pinOn = () => !!(window.PinLock && PinLock.isSet(pinCfg()));
  const isUnlocked = () => !pinOn() || sessionStorage.getItem(UNLOCK_KEY) === pinCfg().hash.slice(0, 16);
  let pinAfter = null, pinFails = 0, pinWaitUntil = 0;

  function renderLock() {
    const on = pinOn(), open = isUnlocked();
    const b = $('#btn-lock');
    b.hidden = !on || !open;
    b.classList.toggle('is-open', open);
    b.innerHTML = '<i class="ph ph-lock-simple-open"></i>Đang mở khoá, bấm để khoá lại';
    $('#rules-edit-ico').hidden = !on || open;
    $('#btn-rules-edit').title = on && !open ? 'Cần mã PIN để sửa' : '';
    document.querySelectorAll('[data-rollback], #hist-import').forEach((x) => { x.title = on && !open ? 'Cần mã PIN' : ''; });
  }
  // Chạy fn nếu đã mở khoá, chưa thì hỏi mã PIN trước
  function requireOwner(fn) {
    if (isUnlocked()) return fn();
    pinAfter = fn;
    $('#pin-input').value = '';
    $('#pin-err').textContent = '';
    $('#pin-dlg').showModal();
  }
  async function submitPin(e) {
    e.preventDefault();
    const left = Math.ceil((pinWaitUntil - Date.now()) / 1000);
    if (left > 0) { $('#pin-err').textContent = `Sai quá nhiều lần, thử lại sau ${left} giây.`; return; }
    $('#pin-ok').disabled = true;
    const ok = await PinLock.verify($('#pin-input').value, pinCfg());
    $('#pin-ok').disabled = false;
    if (!ok) {
      pinFails++;
      if (pinFails >= 5) { pinWaitUntil = Date.now() + 30000; pinFails = 0; }
      $('#pin-err').textContent = pinWaitUntil > Date.now() ? 'Sai quá nhiều lần, thử lại sau 30 giây.' : 'Mã PIN chưa đúng.';
      $('#pin-input').select();
      return;
    }
    pinFails = 0;
    sessionStorage.setItem(UNLOCK_KEY, pinCfg().hash.slice(0, 16));
    $('#pin-dlg').close();
    renderLock();
    const fn = pinAfter; pinAfter = null;
    if (fn) fn();
  }

  // ---------- giao diện sáng/tối ----------
  // Chưa chọn thì theo cài đặt của máy; bấm nút để đổi và nhớ lựa chọn.
  function setupTheme() {
    const KEY = 'nhan-cap-phat.theme';
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : mq.matches;
    const paint = () => {
      const dark = isDark();
      const b = $('#btn-theme');
      b.querySelector('.ph').className = 'ph ' + (dark ? 'ph-sun' : 'ph-moon');
      b.title = dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
      b.setAttribute('aria-pressed', String(dark));
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = dark ? '#181c1e' : '#0e6b5c';
    };
    $('#btn-theme').addEventListener('click', () => {
      const next = isDark() ? 'light' : 'dark';
      root.dataset.theme = next;
      try { localStorage.setItem(KEY, next); } catch (e) { /* bộ nhớ bị chặn thì chỉ đổi trong lần mở này */ }
      paint();
    });
    mq.addEventListener('change', paint);
    paint();
  }

  // ---------- cài app desktop (PWA) ----------
  function setupInstall() {
    const btn = $('#btn-install');
    const installed = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    let deferred = null;

    // lưu sẵn file app để mở được khi không có mạng (cần chạy qua http/https)
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js?v=' + encodeURIComponent(APP_VERSION)).catch(() => { /* không cài được thì web vẫn chạy bình thường */ });
    }
    // mở file Excel bằng app đã cài (chuột phải file → Mở bằng LabelGenerator)
    if ('launchQueue' in window) {
      window.launchQueue.setConsumer(async (p) => { if (p.files && p.files.length) handleFile(await p.files[0].getFile()); });
    }

    btn.hidden = installed() || location.protocol === 'file:';
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; btn.hidden = false; });
    window.addEventListener('appinstalled', () => { deferred = null; btn.hidden = true; toast('Đã cài app. Mở LabelGenerator từ Desktop hoặc menu Start.', 5000); });
    btn.addEventListener('click', async () => {
      if (deferred) {
        deferred.prompt();
        const { outcome } = await deferred.userChoice;
        deferred = null;
        if (outcome === 'accepted') btn.hidden = true;
        return;
      }
      $('#install-why').textContent = /firefox/i.test(navigator.userAgent)
        ? 'Firefox chưa hỗ trợ cài app. Hãy mở trang này bằng Chrome hoặc Edge.'
        : 'Trình duyệt chưa hiện hộp cài tự động (có thể app đã được cài, hoặc trang vừa mở). Làm theo hướng dẫn dưới đây.';
      $('#install-dlg').showModal();
    });
  }

  function bind() {
    const drop = $('#drop');
    $('#btn-pick').addEventListener('click', (e) => { e.stopPropagation(); $('#file').click(); });
    $('#btn-change').addEventListener('click', () => $('#file').click());
    $('#summary').addEventListener('click', (e) => {
      if (!e.target.closest('#stat-warn')) return;
      $('#f-warn').checked = !$('#f-warn').checked;
      applyFilter();
    });
    $('#file').addEventListener('change', (e) => handleFile(e.target.files[0]));
    ['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
    document.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handleFile(e.dataTransfer.files[0]); });
    drop.addEventListener('click', (e) => { if (!e.target.closest('button, .drop-flow, .file-info')) $('#file').click(); });

    let qTimer;
    ['#q', '#f-lot', '#f-sp'].forEach((id) => $(id).addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(applyFilter, 150); }));
    $('#kho-seg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-kho]');
      if (!b) return;
      $('#f-kho').value = b.dataset.kho;
      applyFilter();
    });
    $('#btn-clear-filter').addEventListener('click', clearFilters);
    // Esc trong ô tìm: xoá ô đó
    ['#q', '#f-lot', '#f-sp'].forEach((id) => $(id).addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.target.value = ''; applyFilter(); }
    }));
    $('#f-warn').addEventListener('change', applyFilter);

    const setFiltered = (on) => {
      state.filtered.forEach((r) => (on ? state.selected.add(r.id) : state.selected.delete(r.id)));
      renderGrid(); renderSummary();
      if (!$('#tab-preview').hidden) renderPreview();
    };
    $('#sel-all').addEventListener('click', () => setFiltered(true));
    $('#sel-none').addEventListener('click', () => setFiltered(false));
    $('#chk-head').addEventListener('change', (e) => setFiltered(e.target.checked));

    $('.table-wrap').addEventListener('scroll', scheduleGrid, { passive: true });
    window.addEventListener('resize', scheduleGrid);

    $('#grid tbody').addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (!tr) return;
      const id = Number(tr.dataset.id);
      if (e.target.matches('input[type=checkbox]')) {
        e.target.checked ? state.selected.add(id) : state.selected.delete(id);
        renderSummary();
        $('#chk-head').checked = state.filtered.every((r) => state.selected.has(r.id));
        return;
      }
      if (e.target.closest('.c-sel')) return;
      openDetail(id);
    });

    document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
      document.querySelectorAll('.tabpane').forEach((p) => { p.hidden = p.id !== 'tab-' + b.dataset.tab; });
      if (b.dataset.tab === 'preview') renderPreview();
      if (b.dataset.tab === 'check') renderGrid();
    }));
    $('#btn-more').addEventListener('click', () => { state.previewLimit += 120; renderPreview(); });
    $('#preview').addEventListener('click', (e) => { const f = e.target.closest('figure[data-id]'); if (f) openDetail(Number(f.dataset.id)); });

    $('#detail-output').addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      const r = state.current;
      const orig = r.label[k];
      r.edits = r.edits || {};
      if (e.target.value === orig) delete r.edits[k]; else r.edits[k] = e.target.value;
      e.target.classList.toggle('edited', r.edits[k] != null);
      renderDetailLabel();
    });
    $('#detail-reset').addEventListener('click', () => { state.current.edits = {}; renderDetailOutput(); });
    $('#detail').addEventListener('close', () => {
      if (state.current) { indexRecord(state.current); state.stats.warn = countWarn(); }
      refreshAll();
    });

    // quy tắc xử lý
    renderRulesView();
    $('#btn-rules-edit').addEventListener('click', () => requireOwner(openRulesEdit));
    $('#btn-lock').addEventListener('click', () => { sessionStorage.removeItem(UNLOCK_KEY); renderLock(); toast('Đã khoá phần sửa quy tắc.'); });
    $('#pin-form').addEventListener('submit', (e) => { if (e.submitter && e.submitter.value === 'close') { pinAfter = null; return; } submitPin(e); });
    $('#pin-dlg').addEventListener('cancel', () => { pinAfter = null; }); // Esc
    $('#btn-rules-hist').addEventListener('click', () => { renderHistory(); renderLock(); $('#hist-dlg').showModal(); });
    $('#re-add-kho').addEventListener('click', () => {
      $('#re-kho').insertAdjacentHTML('beforeend', khoRowHTML({ code: '', nguoiTH: '', qty: 'int' }));
      $('#re-kho').lastElementChild.querySelector('input').focus();
      rulesFormChanged();
    });
    $('#re-kho').addEventListener('click', (e) => { const b = e.target.closest('[data-del]'); if (b) { b.closest('tr').remove(); rulesFormChanged(); } });
    $('#re-add-kt').addEventListener('click', () => {
      $('#re-kt').insertAdjacentHTML('beforeend', ktItemHTML(''));
      $('#re-kt').lastElementChild.querySelector('input').focus();
    });
    $('#re-kt').addEventListener('click', (e) => {
      const b = e.target.closest('[data-del-kt]');
      if (!b) return;
      b.closest('.kt-item').remove();
      refreshKTSelects(); rulesFormChanged();
    });
    // đổi tên xong (rời ô) thì các kho đang chọn người đó theo tên mới
    $('#re-kt').addEventListener('change', (e) => {
      const i = e.target.closest('input');
      if (!i) return;
      const nv = i.value.trim(), old = i.dataset.old;
      refreshKTSelects(old && nv ? [old, nv] : null);
      i.dataset.old = nv;
      rulesFormChanged();
    });
    $('#rules-form').addEventListener('input', rulesFormChanged);
    $('#rules-form').addEventListener('change', rulesFormChanged);
    $('#rules-form').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
    $('#re-default').addEventListener('click', () => fillRulesForm(Rules.normalizeRules(Rules.DEFAULT_RULES)));
    $('#re-save').addEventListener('click', saveRulesEdit);
    $('#hist-list').addEventListener('click', (e) => { const b = e.target.closest('[data-rollback]'); if (b) requireOwner(() => doRollback(Number(b.dataset.rollback))); });
    $('#hist-export').addEventListener('click', exportHistory);
    $('#hist-import').addEventListener('click', () => requireOwner(() => $('#hist-file').click()));
    $('#hist-file').addEventListener('change', (e) => { importHistory(e.target.files[0]); e.target.value = ''; });

    $('#btn-warn-types').addEventListener('click', openWarnTypes);
    const setWarnBoxes = (fn) => $('#warn-list').querySelectorAll('input').forEach((i) => { i.checked = fn(i.name); });
    $('#warn-default').addEventListener('click', () => setWarnBoxes((id) => Rules.DEFAULT_WARN.includes(id)));
    $('#warn-all').addEventListener('click', () => setWarnBoxes(() => true));
    $('#warn-dlg').addEventListener('close', () => {
      if ($('#warn-dlg').returnValue !== 'ok') return;
      const ids = [...$('#warn-list').querySelectorAll('input:checked')].map((i) => i.name);
      applyWarnTypes(ids);
      toast(ids.length ? `Đang báo ${ids.length} loại cảnh báo.` : 'Đã tắt mọi cảnh báo.');
    });
    renderWarnTypesBtn();

    $('#btn-settings').addEventListener('click', openSettings);
    $('#settings-default').addEventListener('click', () => {
      const f = $('#settings-form');
      for (const [k, v] of Object.entries(Label.DEFAULT_SETTINGS)) if (f.elements[k]) f.elements[k].value = v;
    });
    $('#settings').addEventListener('close', () => {
      if ($('#settings').returnValue !== 'ok') return;
      state.settings = readSettingsForm();
      saveSettings();
      if (state.records.length) { state.records.forEach(indexRecord); refreshAll(); }
      toast('Đã lưu cài đặt.');
    });

    $('#btn-docx').addEventListener('click', exportDocx);
    $('#btn-print').addEventListener('click', printLabels);
    window.addEventListener('afterprint', () => { $('#print-area').innerHTML = ''; });
    $('#print-help').addEventListener('close', () => {
      if ($('#ph-off').checked) localStorage.setItem(PRINT_HELP_KEY, 'off'); else localStorage.removeItem(PRINT_HELP_KEY);
      if ($('#print-help').returnValue === 'print') window.print();
      else if ($('#print-area').innerHTML && $('#print-help').returnValue !== 'print') $('#print-area').innerHTML = '';
    });
    $('#btn-print-help').addEventListener('click', () => { $('#settings').close(); openPrintHelp(true); });
    $('#btn-calibrate').addEventListener('click', printCalibration);

    // khởi động Worker sớm để lần mở file đầu không phải chờ tải thư viện
    getWorker();
  }

  bind();
  setupInstall();
  setupTheme();
  renderLock();
})();
