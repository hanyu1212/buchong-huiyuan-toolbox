// 普通脚本：模块脚本跑不起来时，也要给出能看懂的说明。
(function () {
  function say(text) {
    var box = document.getElementById('boot-problem');
    if (box) { box.textContent = text; box.hidden = false; }
  }
  document.addEventListener('DOMContentLoaded', function () {
    if (location.protocol === 'file:') {
      say('这个网页不能直接双击打开，浏览器会拦住它。请把整个 site 文件夹放到网站空间，再用网址打开。自己电脑上试用的方法写在 README.md 里。');
      return;
    }
    setTimeout(function () {
      if (!window.__toolboxReady) say('页面没能启动，可能是浏览器版本太旧，或者网页没下载完整。请先刷新一次；还不行就换成最新版的 Chrome、Edge 或 Safari。');
    }, 8000);
  });
})();
