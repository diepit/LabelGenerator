/* Chạy nền: đọc Excel và tạo file Word, để trang không bị đứng. */
/* global XLSX, Rules, ExcelReader, Label, docx */
const V = self.location.search; // cùng phiên bản với trang
importScripts(...['vendor/xlsx.full.min.js', 'rules.js', 'rules-history.js', 'excel-reader.js', 'vendor/docx.umd.js', 'label.js'].map((f) => f + V));

self.onmessage = async (e) => {
  const msg = e.data;
  const progress = (pct, detail) => self.postMessage({ id: msg.id, type: 'progress', pct, detail });
  try {
    if (msg.type === 'parse') {
      progress(null, 'Đang đọc file Excel…');
      const wb = XLSX.read(msg.buf, { type: 'array' });
      progress(null, 'Đang áp quy tắc cho từng dòng…');
      const res = ExcelReader.readSheet(XLSX, wb, Rules, msg.opts);
      self.postMessage({ id: msg.id, type: 'done', result: res });
    } else if (msg.type === 'docx') {
      const total = msg.labels.length;
      const doc = Label.buildDocx(docx, msg.labels, msg.settings, (i) => {
        if (i % 40 === 0) progress(Math.round((i / total) * 80), `Đang dựng nhãn ${i.toLocaleString('vi-VN')} / ${total.toLocaleString('vi-VN')}`);
      });
      progress(85, 'Đang đóng gói file Word…');
      const blob = await docx.Packer.toBlob(doc);
      self.postMessage({ id: msg.id, type: 'done', result: blob });
    }
  } catch (err) {
    self.postMessage({ id: msg.id, type: 'error', error: err && err.message ? err.message : String(err) });
  }
};
