/*
 * Lịch sử bộ quy tắc: mỗi lần lưu là 1 phiên bản mới, không bao giờ ghi đè.
 * Quay về (rollback) cũng tạo phiên bản mới, chép nội dung của bản cũ,
 * nên lịch sử luôn đầy đủ và có thể quay đi quay lại.
 *
 * Dạng dữ liệu:
 *   { app: 'nhan-cap-phat', kind: 'rules-history', current: 3,
 *     versions: [{ v, at, by, note, from, rules, changes }] }
 *   from: số phiên bản được quay về (chỉ có khi rollback)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'));
  else root.RulesHistory = factory(root.Rules);
})(typeof self !== 'undefined' ? self : this, function (Rules) {
  'use strict';

  const KIND = 'rules-history';

  function create(now) {
    return {
      app: 'nhan-cap-phat', kind: KIND, current: 1,
      versions: [{ v: 1, at: now || new Date().toISOString(), by: '', note: 'Quy tắc ban đầu', rules: Rules.clone(Rules.DEFAULT_RULES), changes: [] }],
    };
  }

  /** Kiểm tra và làm sạch dữ liệu lịch sử (từ localStorage hoặc file nhập). */
  function load(data) {
    if (!data || data.kind !== KIND || !Array.isArray(data.versions) || !data.versions.length) return null;
    const versions = data.versions
      .filter((x) => x && Number.isInteger(x.v) && x.rules)
      .map((x) => {
        const o = { v: x.v, at: String(x.at || ''), by: String(x.by || ''), note: String(x.note || '') };
        if (Number.isInteger(x.from)) o.from = x.from;
        o.rules = Rules.normalizeRules(x.rules);
        o.changes = Array.isArray(x.changes) ? x.changes.map(String) : [];
        return o;
      })
      .sort((a, b) => a.v - b.v);
    if (!versions.length) return null;
    const current = versions.some((x) => x.v === data.current) ? data.current : versions[versions.length - 1].v;
    return { app: 'nhan-cap-phat', kind: KIND, current, versions };
  }

  const get = (h, v) => h.versions.find((x) => x.v === v);
  const currentRules = (h) => get(h, h.current).rules;
  const nextV = (h) => h.versions[h.versions.length - 1].v + 1;

  /**
   * Lưu bộ quy tắc mới thành phiên bản mới.
   * Trả về { ok, history, errors, unchanged }.
   */
  function save(h, rules, meta) {
    const errors = Rules.validateRules(rules);
    if (errors.length) return { ok: false, errors };
    const clean = Rules.normalizeRules(rules);
    const changes = Rules.diffRules(currentRules(h), clean);
    if (!changes.length) return { ok: false, unchanged: true, errors: ['Không có gì thay đổi so với phiên bản đang dùng.'] };
    const v = nextV(h);
    const ver = { v, at: (meta && meta.at) || new Date().toISOString(), by: (meta && meta.by) || '', note: (meta && meta.note) || '', rules: clean, changes };
    return { ok: true, history: Object.assign({}, h, { current: v, versions: h.versions.concat([ver]) }) };
  }

  /** Quay về phiên bản `target`: tạo phiên bản mới có nội dung giống bản đó. */
  function rollback(h, target, meta) {
    const old = get(h, target);
    if (!old) return { ok: false, errors: ['Không tìm thấy phiên bản ' + target + '.'] };
    if (target === h.current) return { ok: false, errors: ['Phiên bản ' + target + ' đang được dùng.'] };
    const changes = Rules.diffRules(currentRules(h), old.rules);
    const v = nextV(h);
    const ver = {
      v, at: (meta && meta.at) || new Date().toISOString(), by: (meta && meta.by) || '',
      note: (meta && meta.note) || 'Quay về phiên bản ' + target, from: target, rules: Rules.clone(old.rules), changes,
    };
    return { ok: true, history: Object.assign({}, h, { current: v, versions: h.versions.concat([ver]) }) };
  }

  return { create, load, get, currentRules, save, rollback };
});
