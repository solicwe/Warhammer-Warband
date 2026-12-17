// A phone in portrait lays the page out 460 px wide and shrinks it to fit, like zooming out one step: more of every screen
// shows at once (owner, 13 Dec 2026). Landscape and wider screens are left alone; the person can still pinch to zoom.
(function () {
  var m = document.querySelector('meta[name="viewport"]');
  function fit() {
    var w = Math.min(screen.width, screen.height);
    var portrait = window.matchMedia('(orientation: portrait)').matches;
    m.setAttribute('content', portrait && w < 460 ? 'width=460, viewport-fit=cover' : 'width=device-width, initial-scale=1, viewport-fit=cover');
  }
  fit();
  window.addEventListener('orientationchange', fit);
})();
