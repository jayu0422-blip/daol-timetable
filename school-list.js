/* ===== 상담 신청 화면 학교 고르기 (2026-12-26 원장 「담당하는 학교는 객관식, 나머지는 기타 주관식」) =====
 * 저장되는 이름은 정식 이름 하나 — 미강중 = 미사강변중, 미강고 = 미사강변고(미사중 · 미사고와 다른 학교). SYSTEM 상담 카드의 학교 선택지와 같은 글자.
 * 중학교 목록 · 순서: SYSTEM 재원생 학교별 수(2026-12-26 122명). 고등학교는 원장님이 정하신 다섯 곳(consult-guide.js HIGH).
 */
(function (root) {
  "use strict";
  var MIDDLE = ["미사강변중", "은가람중", "윤슬중", "미사중", "신평중", "하남중"];
  var HIGH = root.DaolConsultGuide.HIGH;
  var ETC = "기타", BEFORE = "배정 전", UNDECIDED = "아직 미정";
  var SAME = { "미강": "미사강변", "강변": "미사강변" };

  function has(list, v) { return list.indexOf(v) >= 0; }
  /* 적은 글 → 「○○중 · ○○고」 꼴. 띄어쓰기 · 「중학교 · 고등학교 · 고교」 · 뒤에 붙은 학년을 뗀다 */
  function tidy(text) {
    var raw = String(text == null ? "" : text).normalize("NFC").replace(/\s+/g, " ").trim();
    var s = raw.replace(/[\s.,·()\[\]]/g, "").replace(/([중고]|학교)[1-3](학년)?$/, "$1")
      .replace(/초등학교$/, "초").replace(/중학교$/, "중").replace(/(고등학교|고교)$/, "고");
    return /^[가-힣]{2,}[초중고]$/.test(s) ? s : raw;
  }
  function known(s, list, level) {
    var m = /^(.+)([중고])$/.exec(s), base = m ? m[1] : s, lv = m ? m[2] : level;
    var name = (Object.prototype.hasOwnProperty.call(SAME, base) ? SAME[base] : base) + lv;
    return has(list, name) ? name : "";
  }
  /* 「기타」에 적은 글 → 담당 학교면 그 이름, 아니면 "". level 은 지금 고르는 학교급(「중」 · 「고」) — 「미강」처럼 뒤를 뺀 줄임말에만 쓴다 */
  function match(text, options, level) {
    var s = tidy(text).replace(/\s/g, ""), hit = "";
    if (/^(미배정|배정전|배정안됨|미정|아직미정)$/.test(s)) return options.filter(function (o) { return o === BEFORE || o === UNDECIDED; })[0] || "";
    /* 앞에 붙은 지역 이름은 한 겹씩 떼며 맞춘다 — 「경기도 하남고」는 하남고, 「하남시 미사고」는 미사고 */
    [s, s.replace(/^경기도?/, ""), s.replace(/^(경기도?)?하남시/, ""), s.replace(/^(경기도?)?하남/, "")].forEach(function (t) { hit = hit || (t && known(t, options, level)); });
    return hit || "";
  }
  /* 학년 → 학교 칸 · 목표 칸. turn = 12~2월(3월에 올라갈 학년으로 고르는 때). next = 목표 칸이 곧 갈 고등학교(예비 고1) */
  function fields(grade, turn) {
    function pick(label, level, extra, note) { return { label: label, note: note || "", level: level, options: (level === "중" ? MIDDLE : HIGH).concat(extra || [], ETC) }; }
    var goal = pick("목표 고등학교", "고", UNDECIDED), college = { label: "목표 대학교", hint: "예: 한양대" };
    if (grade === "초6") return { school: pick("입학할 중학교", "중", BEFORE), target: goal };
    if (grade === "중3" && turn) return { school: pick("지금 다니는 중학교", "중"), target: pick("진학할 고등학교", "고", BEFORE, "희망 학교도 됩니다"), next: true };
    if (/^중[123]$/.test(grade)) return { school: pick("학교", "중"), target: goal };
    if (/^고[123]$/.test(grade)) return { school: pick("다니는 고등학교", "고"), target: college };
    if (grade === "N수") return { school: pick("졸업한 고등학교", "고"), target: college };
    return null;
  }
  root.DaolSchools = { MIDDLE: MIDDLE, ETC: ETC, tidy: tidy, match: match, fields: fields };
})(typeof window !== "undefined" ? window : globalThis);
