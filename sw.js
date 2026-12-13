/*
 * Service worker: lưu sẵn các file của app để mở được khi không có mạng
 * và để cài thành app desktop.
 * Phiên bản lấy từ đường dẫn đăng ký (sw.js?v=...), trùng với app-version trong index.html,
 * nên mỗi lần đổi phiên bản thì bộ nhớ đệm cũ được thay bằng bản mới.
 * Không lưu file Excel hay Word của người dùng: chúng không đi qua mạng.
 */
const V = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = 'labelgenerator-' + V;
const q = '?v=' + encodeURIComponent(V);

// file trang yêu cầu kèm ?v=
const VERSIONED = [
  'styles.css', 'app.js', 'rules.js', 'rules-history.js', 'pin-lock.js', 'pin-config.js', 'excel-reader.js', 'label.js', 'worker.js',
  'vendor/xlsx.full.min.js', 'vendor/docx.umd.js', 'vendor/phosphor/phosphor-subset.css',
];
// file trang yêu cầu không kèm ?v=
const PLAIN = [
  './', 'index.html', 'manifest.webmanifest', 'vendor/phosphor/Phosphor.woff2',
  'icons/icon-32.png', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
].concat(['vietnamese', 'latin'].flatMap((s) => [400, 500, 600, 700].map((w) => `vendor/fonts/be-vietnam-pro-${s}-${w}-normal.woff2`)));

self.addEventListener('install', (e) => {
  // cache: 'reload' để không lấy nhầm bản cũ trong bộ nhớ đệm HTTP của trình duyệt
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(VERSIONED.map((f) => f + q).concat(PLAIN).map((u) => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('labelgenerator-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // Trang chính: lấy bản mới trên mạng trước (để nhận bản cập nhật), mất mạng thì dùng bản đã lưu
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); return res; })
        .catch(() => caches.match('./').then((r) => r || caches.match('index.html')))
    );
    return;
  }
  // File còn lại: dùng bản đã lưu (đã gắn phiên bản), không có thì tải
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).catch(() => caches.match(req, { ignoreSearch: true })))
  );
});
