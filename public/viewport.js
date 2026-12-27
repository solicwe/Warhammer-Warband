// A phone in portrait lays the page out 460 px wide and shrinks it to fit, like zooming out one step: more of every screen
// shows at once (owner, 13 Dec 2026). Landscape and wider screens are left alone; the person can still pinch to zoom.
(function () {
  var m = document.querySelector('meta[name="viewport"]');
  // An iPhone zooms in on a field that is typed into until its letters are 16 px on the glass, and stays there: in a page shrunk to fit that
  // is every field. A largest scale stops it; there it does not stop a person's pinch. Android would, so only an iPhone gets it.
  var iphone = /iPhone|iPod/.test(navigator.userAgent);
  function fit() {
    var w = Math.min(screen.width, screen.height);
    var portrait = window.matchMedia('(orientation: portrait)').matches;
    m.setAttribute('content', portrait && w < 460 ? 'width=460, viewport-fit=cover' + (iphone ? ', maximum-scale=' + Math.ceil((w / 460) * 1000) / 1000 : '')
      : 'width=device-width, initial-scale=1, viewport-fit=cover');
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
