// 그만두신 선생님은 공개 화면에 그리지 않는다. 자료(데이터베이스)는 그대로 두고 화면이 읽어 온 줄만 거른다.
// 되돌리기: 이 파일을 부르는 줄을 화면에서 빼면 다시 나온다.
(function () {
  var OUT = ["유용권"], real = window.fetch;
  if (!real) return;
  window.fetch = function (u) {
    var url = String((u && u.url) || u);
    return real.apply(this, arguments).then(function (r) {
      if (!/\/rest\/v1\//.test(url) || !r.ok) return r;
      return r.clone().json().then(function (d) {
        if (!Array.isArray(d)) return r;
        var keep = d.filter(function (x) { return !x || (OUT.indexOf(x.teacher) < 0 && OUT.indexOf(x.name) < 0); });
        return keep.length === d.length ? r : new Response(JSON.stringify(keep), { status: r.status, statusText: r.statusText, headers: r.headers });
      }).catch(function () { return r; });
    });
  };
})();
