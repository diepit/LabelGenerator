/*
 * Bố cục nhãn cấp phát: tính cỡ chữ cho vừa nhãn, vẽ HTML (xem trước + In) và tạo DOCX.
 * Cả HTML và Word dùng cùng một "layout" (cỡ chữ, chiều cao từng dòng) nên kết quả giống nhau.
 */
(function (root) {
  'use strict';

  const FONT = 'Times New Roman';
  const MM_PER_PT = 25.4 / 72;
  const TWIP_PER_MM = 1440 / 25.4;
  const tw = (mm) => Math.round(mm * TWIP_PER_MM);

  const DEFAULT_SETTINGS = {
    labelW: 72,       // mm
    labelH: 72,       // mm
    gap: 3,           // mm, khoảng hở giữa 2 nhãn trên cuộn
    perPage: 4,       // số nhãn trên 1 trang Word
    inset: 2,         // mm, lề từ mép nhãn tới khung
    company: 'CÔNG TY CỔ PHẦN MỸ PHẨM THIÊN NHIÊN SONG AN',
    title: 'NHÃN CẤP PHÁT',
    nguoiKiemTra: 'Ngọc Anh',
  };

  // Cỡ chữ gốc (pt) ở tỉ lệ 1
  const BASE = { company: 10, title: 11, body: 10, ncc: 9 };
  const LINE = 1.15;            // chiều cao dòng = 1,15 × cỡ chữ
  const PAD_X = 1;              // mm, lề trái/phải trong ô
  const PAD_Y = 0.3;            // mm, lề trên/dưới trong ô
  const BORDER = 0.35;          // mm (≈1pt)
  const LEFT_RATIO = 0.58;      // cột trái chiếm 58%
  const SAFETY = 0.92;          // chừa 8% cho chênh lệch giữa trình duyệt và Word

  // Các cặp dòng trong thân nhãn (trái | phải), theo mẫu
  const ROWS = [
    [{ k: 'tenNPL', t: 'Tên NPL' }, { k: 'maNPL', t: 'Mã NPL' }],
    [{ k: 'ncc', t: 'NCC', small: true }, { k: 'soLoNPL', t: 'Số lô NPL' }],
    [{ k: 'nsx', t: 'NSX' }, { k: 'hsd', t: 'HSD' }],
    [{ k: 'soLuong', t: 'Số lượng' }, { k: 'soLoSP', t: 'Số lô SP' }],
    [{ k: 'tenSP', t: 'Tên SP' }, { k: 'ngayTH', t: 'Ngày TH' }],
    [{ k: 'nguoiTH', t: 'Người TH', plain: true }, { k: 'nguoiKiemTra', t: 'Người kiểm tra', plain: true, breakAfterLabel: true }],
  ];

  // ---------- đo chữ ----------
  // Đo bằng canvas (trình duyệt) hoặc OffscreenCanvas (Worker). Mỗi từ chỉ đo 1 lần.
  let ctx = null;
  const measureCache = new Map();
  function getCtx() {
    if (!ctx) {
      ctx = typeof document !== 'undefined'
        ? document.createElement('canvas').getContext('2d')
        : new OffscreenCanvas(8, 8).getContext('2d');
    }
    return ctx;
  }
  function measure(text, sizePt, bold) {
    const key = (bold ? 'b' : 'n') + sizePt + '|' + text;
    let w = measureCache.get(key);
    if (w === undefined) {
      const c = getCtx();
      c.font = (bold ? 'bold ' : '') + sizePt + 'pt "' + FONT + '"';
      w = c.measureText(text).width * 0.75 * MM_PER_PT; // px → pt → mm
      measureCache.set(key, w);
    }
    return w;
  }

  /** Đếm số dòng khi ngắt chữ trong ô rộng widthMm. segments: [{text,bold}] */
  function countLines(segments, sizePt, widthMm) {
    const tokens = [];
    for (const seg of segments) {
      if (seg.newline) { tokens.push({ nl: true }); continue; }
      const parts = seg.text.split(/(\s+)/).filter((p) => p !== '');
      for (const p of parts) tokens.push({ text: p, bold: seg.bold, space: /^\s+$/.test(p) });
    }
    let lines = 1, x = 0;
    for (const t of tokens) {
      if (t.nl) { lines++; x = 0; continue; }
      const w = measure(t.text, sizePt, t.bold);
      if (t.space) { x += w; continue; }
      if (x > 0 && x + w > widthMm) { lines++; x = 0; }
      if (w > widthMm) { // từ dài hơn ô: Word bẻ theo ký tự
        lines += Math.floor(w / widthMm);
        x = w % widthMm;
      } else x += w;
    }
    return lines;
  }

  const r05 = (v) => Math.max(5, Math.round(v * 2) / 2); // làm tròn 0,5pt (Word dùng nửa pt)

  function sizesFor(scale) {
    return { company: r05(BASE.company * scale), title: r05(BASE.title * scale), body: r05(BASE.body * scale), ncc: r05(BASE.ncc * scale) };
  }

  function segmentsFor(f, label) {
    const value = label[f.k] || '';
    const segs = [{ text: f.t + ': ', bold: false }];
    if (f.breakAfterLabel) segs.push({ newline: true });
    if (value) segs.push({ text: value, bold: !f.plain });
    return segs;
  }

  /**
   * Tính bố cục cho 1 nhãn: cỡ chữ + chiều cao các dòng (mm).
   */
  const layoutCache = new Map();
  const FIELD_KEYS = ROWS.flat().map((f) => f.k);
  function computeLayout(label, settings) {
    const s = Object.assign({}, DEFAULT_SETTINGS, settings);
    const key = [s.labelW, s.labelH, s.inset, s.company, s.title].concat(FIELD_KEYS.map((k) => label[k] || '')).join('\u0001');
    let hit = layoutCache.get(key);
    if (!hit) {
      hit = computeLayoutRaw(label, s);
      if (layoutCache.size > 20000) layoutCache.clear();
      layoutCache.set(key, hit);
    }
    return hit;
  }

  function computeLayoutRaw(label, s) {
    const boxW = s.labelW - 2 * s.inset;
    const boxH = s.labelH - 2 * s.inset;
    const leftW = boxW * LEFT_RATIO, rightW = boxW - leftW;
    const avail = boxH - 4 * BORDER; // khung ngoài + 2 đường kẻ ngang

    let chosen = null;
    for (let scale = 1.2; scale >= 0.5 - 1e-9; scale -= 0.05) {
      const z = sizesFor(scale);
      const lh = (pt) => pt * LINE * MM_PER_PT;
      const companyH = countLines([{ text: s.company, bold: true }], z.company, boxW - 2 * PAD_X) * lh(z.company) + 2 * PAD_Y;
      const titleH = countLines([{ text: s.title, bold: true }], z.title, boxW - 2 * PAD_X) * lh(z.title) + 2 * PAD_Y;
      const body = ROWS.map(([L, R]) => {
        const lz = L.small ? z.ncc : z.body, rz = R.small ? z.ncc : z.body;
        const lH = countLines(segmentsFor(L, label), lz, leftW - 2 * PAD_X) * lh(lz);
        const rH = countLines(segmentsFor(R, label), rz, rightW - 2 * PAD_X) * lh(rz);
        return Math.max(lH, rH) + 2 * PAD_Y;
      });
      const total = companyH + titleH + body.reduce((a, b) => a + b, 0);
      chosen = { scale, z, companyH, titleH, body, total };
      if (total <= avail * SAFETY) break;
    }
    const overflow = chosen.total > avail * SAFETY;
    // chia đều phần dư cho 6 dòng thân để khung luôn đầy 72mm
    // (chừa lại 2mm để Word có chỗ nếu ngắt dòng khác trình duyệt một chút)
    const extra = Math.max(0, avail - chosen.total - 2) / ROWS.length;
    const bodyH = chosen.body.map((h) => h + extra);
    return { s, boxW, boxH, leftW, rightW, z: chosen.z, scale: chosen.scale, companyH: chosen.companyH, titleH: chosen.titleH, bodyH, overflow };
  }

  // ---------- HTML ----------
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function cellHTML(f, label, sizePt) {
    const value = label[f.k] || '';
    return `<td style="font-size:${sizePt}pt;line-height:${(sizePt * LINE).toFixed(2)}pt">` +
      `${esc(f.t)}:${f.breakAfterLabel ? '<br>' : ' '}` +
      (value ? (f.plain ? esc(value) : `<b>${esc(value)}</b>`) : '') + '</td>';
  }

  function renderLabelHTML(label, settings, layout) {
    const L = layout || computeLayout(label, settings);
    const { s, z } = L;
    let rows = '';
    ROWS.forEach(([a, b], i) => {
      rows += `<tr style="height:${L.bodyH[i].toFixed(2)}mm">` +
        cellHTML(a, label, a.small ? z.ncc : z.body) + cellHTML(b, label, b.small ? z.ncc : z.body) + '</tr>';
    });
    return `<div class="nhan${L.overflow ? ' nhan-tran' : ''}" style="width:${s.labelW}mm;height:${s.labelH}mm;padding:${s.inset}mm">` +
      `<table class="nhan-khung" style="width:${L.boxW}mm;height:${L.boxH}mm">` +
      `<colgroup><col style="width:${L.leftW.toFixed(2)}mm"><col style="width:${L.rightW.toFixed(2)}mm"></colgroup>` +
      `<tr class="nhan-dau" style="height:${L.companyH.toFixed(2)}mm"><th colspan="2" style="font-size:${z.company}pt;line-height:${(z.company * LINE).toFixed(2)}pt">${esc(s.company)}</th></tr>` +
      `<tr class="nhan-dau" style="height:${L.titleH.toFixed(2)}mm"><th colspan="2" style="font-size:${z.title}pt;line-height:${(z.title * LINE).toFixed(2)}pt">${esc(s.title)}</th></tr>` +
      rows + '</table></div>';
  }

  // ---------- DOCX ----------
  function buildDocx(docx, labels, settings, onProgress) {
    const s = Object.assign({}, DEFAULT_SETTINGS, settings);
    const {
      Document, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, BorderStyle,
      AlignmentType, VerticalAlign, HeightRule, TableLayoutType, LineRuleType,
    } = docx;

    const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    const LINE_B = { style: BorderStyle.SINGLE, size: 8, color: '000000' };
    const noBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
    const spacing = (pt) => ({ before: 0, after: 0, line: Math.round(pt * LINE * 20), lineRule: LineRuleType.EXACT });
    const run = (text, pt, bold) => new TextRun({ text, size: Math.round(pt * 2), bold: !!bold, font: FONT });
    const cellMargins = { top: tw(PAD_Y), bottom: tw(PAD_Y), left: tw(PAD_X), right: tw(PAD_X), marginUnitType: WidthType.DXA };

    function fieldParagraphs(f, label, pt) {
      const value = label[f.k] || '';
      if (f.breakAfterLabel) {
        return [
          new Paragraph({ spacing: spacing(pt), children: [run(f.t + ':', pt)] }),
          new Paragraph({ spacing: spacing(pt), children: value ? [run(value, pt, !f.plain)] : [] }),
        ];
      }
      const kids = [run(f.t + ': ', pt)];
      if (value) kids.push(run(value, pt, !f.plain));
      return [new Paragraph({ spacing: spacing(pt), children: kids })];
    }

    function labelTable(label) {
      const L = computeLayout(label, s);
      const z = L.z;
      const leftTw = tw(L.leftW), rightTw = tw(L.boxW) - tw(L.leftW);
      const headRow = (text, pt, h) => new TableRow({
        height: { value: tw(h), rule: HeightRule.ATLEAST },
        children: [new TableCell({
          columnSpan: 2, verticalAlign: VerticalAlign.CENTER, margins: cellMargins,
          borders: { bottom: LINE_B },
          children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: spacing(pt), children: [run(text, pt, true)] })],
        })],
      });
      const rows = [headRow(s.company, z.company, L.companyH), headRow(s.title, z.title, L.titleH)];
      ROWS.forEach(([a, b], i) => {
        rows.push(new TableRow({
          height: { value: tw(L.bodyH[i]), rule: HeightRule.ATLEAST },
          children: [a, b].map((f, j) => new TableCell({
            width: { size: j ? rightTw : leftTw, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER, margins: cellMargins,
            children: fieldParagraphs(f, label, f.small ? z.ncc : z.body),
          })),
        }));
      });
      return new Table({
        rows, layout: TableLayoutType.FIXED,
        width: { size: tw(L.boxW), type: WidthType.DXA },
        columnWidths: [leftTw, rightTw],
        borders: { top: LINE_B, bottom: LINE_B, left: LINE_B, right: LINE_B, insideHorizontal: NONE, insideVertical: NONE },
      });
    }

    // Mỗi trang: 1 bảng ngoài, mỗi nhãn là 1 dòng cao đúng labelH, xen giữa là dòng hở cao đúng gap.
    // Chiều cao trang = số nhãn × (labelH + gap) → bước nhãn luôn đều, khớp cuộn giấy.
    const tail = Math.max(s.gap, 1.5); // chỗ cho đoạn văn bắt buộc cuối trang
    const sections = [];
    for (let i = 0; i < labels.length; i += s.perPage) {
      const chunk = labels.slice(i, i + s.perPage);
      const rows = [];
      if (onProgress) onProgress(i, labels.length);
      chunk.forEach((label, j) => {
        if (j > 0 && s.gap > 0) {
          rows.push(new TableRow({
            height: { value: tw(s.gap), rule: HeightRule.EXACT },
            children: [new TableCell({ children: [new Paragraph({ spacing: spacing(1), children: [] })] })],
          }));
        }
        rows.push(new TableRow({
          height: { value: tw(s.labelH), rule: HeightRule.EXACT },
          cantSplit: true,
          children: [new TableCell({
            margins: { top: tw(s.inset), bottom: 0, left: tw(s.inset), right: tw(s.inset), marginUnitType: WidthType.DXA },
            children: [labelTable(label), new Paragraph({ spacing: spacing(1), children: [] })],
          })],
        }));
      });
      const pageH = chunk.length * s.labelH + (chunk.length - 1) * s.gap + tail;
      sections.push({
        properties: {
          page: {
            size: { width: tw(s.labelW), height: tw(pageH) },
            margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0, gutter: 0 },
          },
        },
        children: [new Table({
          rows, layout: TableLayoutType.FIXED,
          width: { size: tw(s.labelW), type: WidthType.DXA },
          columnWidths: [tw(s.labelW)],
          borders: noBorders,
          margins: { top: 0, bottom: 0, left: 0, right: 0, marginUnitType: WidthType.DXA },
        }), new Paragraph({ spacing: spacing(1), children: [] })],
      });
    }

    return new Document({
      creator: 'Tạo nhãn cấp phát',
      title: 'Nhãn cấp phát',
      styles: {
        default: {
          document: {
            run: { font: FONT, size: 2 },
            paragraph: { spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT } },
          },
        },
      },
      sections,
    });
  }

  /** Chiều cao trang (mm) khi in từ trình duyệt — giống file Word. */
  function pageHeightMm(count, settings) {
    const s = Object.assign({}, DEFAULT_SETTINGS, settings);
    return count * s.labelH + (count - 1) * s.gap + Math.max(s.gap, 1.5);
  }

  root.Label = { DEFAULT_SETTINGS, ROWS, computeLayout, renderLabelHTML, buildDocx, pageHeightMm };
})(typeof self !== 'undefined' ? self : this);
