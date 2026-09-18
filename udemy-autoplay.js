#!/usr/bin/env osascript -l JavaScript
//
// Drives the ALREADY-OPEN Safari window's 1st tab: resumes/plays the Udemy
// video whenever it's paused, and clicks "Next lecture" whenever it ends.
// Uses Safari's real AppleScript "do JavaScript" bridge (not Playwright —
// Playwright cannot attach to a real, already-running Safari window).
//
// One-time setup:
//   1. Safari > Settings > Advanced > check "Show Develop menu in menu bar"
//   2. Develop menu > check "Allow JavaScript from Apple Events"
//   3. Make sure Udemy's video player (tab 1) is the tab you want driven.
//
// Run:
//   osascript -l JavaScript /Users/lsr/dev/udemy-autoplay/udemy-autoplay.js
// (macOS will prompt once to let Terminal/osascript control Safari — allow it.)
// Stop with Ctrl+C.

ObjC.import('stdlib');

function run() {
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;

  const safari = Application('Safari');
  if (!safari.running()) {
    console.log('Safari is not running. Open it first, then re-run this script.');
    return;
  }

  const win = safari.windows[0];
  const tab = win.tabs[0]; // "1st tab" as requested

  console.log('Watching tab: ' + tab.url());
  console.log('Press Ctrl+C to stop.\n');

  const pollJs = `
    (function () {
      var v = document.querySelector('video');
      if (!v) return 'no-video';

      // Handle Udemy's occasional "Continue watching?" style prompts.
      var continueSelectors = [
        'button[aria-label*="Continue" i]',
        '[data-purpose*="continue" i]'
      ];
      for (var c = 0; c < continueSelectors.length; c++) {
        var cbtn = document.querySelector(continueSelectors[c]);
        if (cbtn && cbtn.offsetParent !== null) { cbtn.click(); return 'dismissed-prompt'; }
      }

      var atEnd = v.ended || (v.duration && v.currentTime >= v.duration - 0.4);
      if (atEnd) {
        // Udemy's next-lecture control is an <svg><use href="#icon-next">
        // with no <button>/<a> wrapper (a plain div with a React onClick),
        // so find it by icon and dispatch a real click event that bubbles.
        var nextIcon = document.querySelector('use[*|href="#icon-next"]');
        if (nextIcon) {
          var target = nextIcon.closest('svg') || nextIcon;
          var evt = new MouseEvent('click', { bubbles: true, cancelable: true, view: window });
          target.dispatchEvent(evt);
          return 'clicked-next-icon';
        }

        var nextSelectors = [
          '[data-purpose="go-to-next"]',
          '[data-purpose="next-item"]',
          'button[aria-label*="Next lecture" i]',
          'button[aria-label*="Next" i]',
          'a[aria-label*="Next" i]'
        ];
        for (var i = 0; i < nextSelectors.length; i++) {
          var btn = document.querySelector(nextSelectors[i]);
          if (btn) { btn.click(); return 'clicked-next:' + nextSelectors[i]; }
        }
        return 'ended-no-next-button-found';
      }

      if (v.paused) {
        v.play().catch(function () {});
        var playSelectors = [
          '[data-purpose="play-button"]',
          'button[aria-label*="Play" i]',
          '.vjs-big-play-button'
        ];
        for (var j = 0; j < playSelectors.length; j++) {
          var pbtn = document.querySelector(playSelectors[j]);
          if (pbtn && pbtn.offsetParent !== null) { pbtn.click(); }
        }
        return 'resumed-play:' + Math.round(v.currentTime) + '/' + Math.round(v.duration || 0);
      }

      return 'playing:' + Math.round(v.currentTime) + '/' + Math.round(v.duration || 0);
    })();
  `;

  const forceNextJs = `
    (function () {
      var nextIcon = document.querySelector('use[*|href="#icon-next"]');
      if (nextIcon) {
        var target = nextIcon.closest('svg') || nextIcon;
        var evt = new MouseEvent('click', { bubbles: true, cancelable: true, view: window });
        target.dispatchEvent(evt);
        return 'forced-next-icon';
      }
      return 'forced-next-no-button-found';
    })();
  `;

  let noVideoStreak = 0;
  const NO_VIDEO_WAIT = 20; // ~60s of no <video> found (e.g. a quiz) => click Next

  let lastTime = null;
  let stallCount = 0;
  const STALL_FORCE_AFTER = 4; // same currentTime 4 polls in a row => force Next

  while (true) {
    let result;
    try {
      result = safari.doJavaScript(pollJs, { in: tab });
    } catch (e) {
      result = 'error: ' + e;
    }

    console.log(new Date().toLocaleTimeString() + '  ' + result);

    if (result === 'no-video') {
      noVideoStreak++;
      if (noVideoStreak >= NO_VIDEO_WAIT) {
        const forced = safari.doJavaScript(forceNextJs, { in: tab });
        console.log(new Date().toLocaleTimeString() + '  no video for 1min (quiz?) -> ' + forced);
        noVideoStreak = 0;
      }
    } else {
      noVideoStreak = 0;
    }

    const m = typeof result === 'string' && result.match(/^(?:playing|resumed-play):(\d+)\/(\d+)$/);
    if (m) {
      const cur = parseInt(m[1], 10);
      stallCount = (lastTime !== null && cur === lastTime) ? stallCount + 1 : 0;
      lastTime = cur;

      if (stallCount >= STALL_FORCE_AFTER) {
        const forced = safari.doJavaScript(forceNextJs, { in: tab });
        console.log(new Date().toLocaleTimeString() + '  stuck at ' + cur + 's x' + (stallCount + 1) + ' -> ' + forced);
        stallCount = 0;
        lastTime = null;
      }
    } else {
      lastTime = null;
      stallCount = 0;
    }

    delay(3);
  }
}
