// The page is laid out wider than the glass and shrunk to fit, like zooming out: more of every screen shows at once (owner, 13 and 27 Dec
// 2026). A phone in portrait gets WIDE px, every other phone and tablet SMALLER of its size. A person can still pinch to zoom.
(function () {
  var WIDE = 520, SMALLER = 0.89;
  var m = document.querySelector('meta[name="viewport"]');
  // An iPhone zooms in on a field that is typed into until its letters are 16 px on the glass, and stays there: in a page shrunk to fit that
  // is every field. A largest scale stops it; there it does not stop a person's pinch. Android would, so only an iPhone gets it.
  var iphone = /iPhone|iPod/.test(navigator.userAgent);
  function fit() {
    var w = Math.min(screen.width, screen.height);
    var phone = window.matchMedia('(orientation: portrait)').matches && w < WIDE;
    var scale = phone ? Math.ceil((w / WIDE) * 1000) / 1000 : SMALLER;
    m.setAttribute('content', (phone ? 'width=' + WIDE : 'width=device-width, initial-scale=' + SMALLER) + ', viewport-fit=cover' + (iphone ? ', maximum-scale=' + scale : ''));
  }
  fit();
  // iOS fires orientationchange before the media query follows: check again when the size settles, or a phone turned sideways kept the portrait scale
  window.addEventListener('orientationchange', function () { fit(); setTimeout(fit, 300); });
  window.addEventListener('resize', fit);
  // iOS Safari with its bar folded away (compact top bar, no bottom toolbar) left 100dvh shorter than what is on screen, so the tab bar floated about 50 px
  // above the bottom edge (owner screenshot, 18 Dec 2026): the page height follows window.innerHeight, which is the visible height
  function height() { document.documentElement.style.setProperty('--app-h', window.innerHeight + 'px'); }
  height();
  window.addEventListener('resize', height);
  window.addEventListener('orientationchange', function () { setTimeout(height, 300); });
  window.addEventListener('pageshow', height);
  // While the page itself is zoomed in (a pinch on a panel), the maps leave the fingers to it (base.css): a screen full of map had no way back.
  var eye = window.visualViewport;
  if (eye) eye.addEventListener('resize', function () { document.documentElement.toggleAttribute('data-zoomed', eye.width < document.documentElement.clientWidth - 8); });
})();
