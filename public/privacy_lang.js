(function () {
  var STORAGE_KEY = 'htb_lang_v1';
  function detectInitialLang() {
    try {
      var q = new URLSearchParams(window.location.search).get('lang');
      if (q === 'en' || q === 'ja') return q;
    } catch (_) {}
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'en' || saved === 'ja') return saved;
    } catch (_) {}
    var nav = (navigator.language || 'ja').toLowerCase();
    return nav.startsWith('ja') ? 'ja' : 'en';
  }

  var curLang = detectInitialLang();
  var viewJa = document.getElementById('view-ja');
  var viewEn = document.getElementById('view-en');
  var titleEl = document.getElementById('doc-main-title');
  var langBtn = document.getElementById('btn-doc-lang');
  var backBtn = document.getElementById('btn-doc-back');

  function applyLang(lang) {
    curLang = lang === 'en' ? 'en' : 'ja';
    document.documentElement.lang = curLang;
    if (viewJa) viewJa.hidden = curLang !== 'ja';
    if (viewEn) viewEn.hidden = curLang !== 'en';
    if (curLang === 'en') {
      document.title = 'Terms, Streaming Guidelines & Privacy Policy | HUMAN TOYBOX';
      if (titleEl) titleEl.textContent = 'Terms, Streaming Guidelines & Privacy Policy';
      if (langBtn) {
        langBtn.textContent = '日本語';
        langBtn.title = '日本語に切替';
      }
      if (backBtn) {
        backBtn.textContent = '← Back to Game';
        backBtn.setAttribute('href', '/?lang=en');
      }
    } else {
      document.title = '利用規約・配信ガイドライン・プライバシーポリシー | HUMAN TOYBOX';
      if (titleEl) titleEl.textContent = '利用規約・配信ガイドライン・プライバシーポリシー';
      if (langBtn) {
        langBtn.textContent = 'EN';
        langBtn.title = 'Switch to English';
      }
      if (backBtn) {
        backBtn.textContent = '← ゲームへ戻る';
        backBtn.setAttribute('href', '/');
      }
    }
  }

  applyLang(curLang);
  // #streaming 汎用ハッシュは現在言語の配信ガイドライン節へ自動誘導
  if (window.location.hash === '#streaming') {
    var target = document.getElementById(curLang === 'en' ? 'streaming-en' : 'streaming-ja');
    if (target) setTimeout(function () { target.scrollIntoView({ behavior: 'smooth' }); }, 60);
  }

  if (langBtn) {
    langBtn.addEventListener('click', function () {
      applyLang(curLang === 'en' ? 'ja' : 'en');
    });
  }

  if (backBtn) {
    backBtn.addEventListener('click', function (e) {
      if (window.opener) {
        e.preventDefault();
        window.close();
      }
    });
  }
})();
