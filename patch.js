/* index.html 에 PWA 조각을 끼움(빌드와 서비스 워커가 같은 함수를 씀). 이미 끼웠으면 그대로 */
(function (g) {
  const MARK = '<!--dugout-pwa-->';
  g.dgPatch = function (h) {
    if (h.includes(MARK)) return h;
    const a = '</title>';
    if (!h.includes(a)) throw new Error('title 을 못 찾음');
    return h.replace(a, a + MARK +
      '<link rel="manifest" href="manifest.webmanifest"><meta name="theme-color" content="#ff6600">' +
      '<link rel="icon" href="icons/icon-192.png"><link rel="apple-touch-icon" href="icons/apple-180.png">' +
      '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">' +
      '<meta name="apple-mobile-web-app-title" content="DUGOUT">' +
      '<script src="shell.js"></script><style>#pcApp{display:none!important}</style>')
      .replace('width=device-width,initial-scale=1', 'width=device-width,initial-scale=1,viewport-fit=cover');
  };
  if (typeof module !== 'undefined') module.exports = g.dgPatch;
})(typeof self !== 'undefined' ? self : globalThis);
