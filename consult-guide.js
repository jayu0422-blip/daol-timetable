/* ===== 상담 확정 안내 — 단 하나의 원본 (2026-12-26 원장 지시) =====
 * 완료 화면(booking.html)과 학부모 안내 글이 준비물 · 영상 · 도착 시각을 모두 여기서 가져간다. 글(문장)은 consult-text.js 에 따로 있다.
 *
 * 학년 읽는 법: 저장되는 값은 「신청한 날 다니는 학년」(초6 · 중1 … N수, SYSTEM 이 읽는 값 그대로)이다.
 *   12월 ~ 2월에 신청하면 원장 말씀의 학년(새 학년, 3월 기준)은 한 학년 위다 — 지금 중3 = 고1.
 * 고1 준비물: 1학기 중간고사가 끝난 5월 10일 상담부터는 가내신 대신 최근 시험 점수(RECENT_FROM).
 */
(function (root) {
  "use strict";
  var GRADES = ["초6", "중1", "중2", "중3", "고1", "고2", "고3", "N수"];
  var HIGH = ["하남고", "미사고", "미사강변고", "풍산고", "청아고"];
  var RECENT_FROM = "05-10", TEST_SUBJECTS = ["국어", "영어", "수학", "과학"];
  var ADDRESS = "하남시 미사강변대로226번안길 35 청담프라자 4층", MAP = "https://naver.me/FDn7cSGg", TEL = "031-699-8111";
  var TEXT = root.DaolConsultText;   // 글은 consult-text.js 한 곳에만 있다
  var CHOICE = { title: "고교 선택 설명회", url: "https://youtu.be/yZVOCfBNM7U", must: true, part: "처음부터 1시간까지" };
  /* 미사고는 공개한 설명회 영상이 없다(2026-12-20) — 넣지 않는다 */
  var SCHOOL_VIDEO = {
    "하남고": { title: "하남고 예비 고1 설명회", url: "https://youtu.be/f-leQMGaEJE", must: false },
    "미사강변고": { title: "미사강변고 예비 고1 설명회", url: "https://youtu.be/K6SE77UslT0", must: false },
    "풍산고": { title: "청아고 · 풍산고 예비 고1 설명회", url: "https://youtu.be/MAfrlufKJq0", must: false },
    "청아고": { title: "청아고 · 풍산고 예비 고1 설명회", url: "https://youtu.be/MAfrlufKJq0", must: false }
  };

  /* 신청한 날(YYYY-MM-DD)이 12 · 1 · 2월이면 새 학년으로 읽는 때 */
  function isTurn(day) { var m = +String(day).slice(5, 7); return m === 12 || m === 1 || m === 2; }
  /* 저장된 학년 + 신청한 날 → 새 학년. 지금 고3 은 「졸업」 */
  function newGrade(saved, day) {
    var i = GRADES.indexOf(saved);
    if (i < 0) return "";
    if (!isTurn(day) || saved === "N수") return saved;
    return saved === "고3" ? "졸업" : GRADES[i + 1];
  }
  /* 신청 화면 학년 칸 — value = 저장값, label = 보이는 글 */
  function gradeOptions(day) {
    return GRADES.map(function (g) {
      var n = newGrade(g, day);
      return { value: g, label: n === g ? g : n === "졸업" ? "고3 졸업 예정" : n + " (지금 " + g + ")" };
    });
  }
  /* 학교 고르기 칸을 어떻게 쓰나 — "now": 다니는 고등학교, "next": 갈 고등학교(예비 고1), "": 직접 쓰기 */
  function schoolPick(saved, day) {
    if (saved === "중3" && isTurn(day)) return "next";
    return /^고[123]$/.test(saved) ? "now" : "";
  }
  /* 지금 고1 이 1학기 중간고사를 본 뒤인가 — 신청한 해의 5월 10일부터(11월에 신청한 12 · 1월 상담도 포함). 예비 고1(지금 중3)은 늘 아니다 */
  function high1Tested(saved, bookedDay, slotDay) {
    return saved === "고1" && String(slotDay) >= String(bookedDay).slice(0, 4) + "-" + RECENT_FROM;
  }
  function prep(saved, bookedDay, slotDay) {
    var g = newGrade(saved, bookedDay), P = TEXT.PREP, key;
    if (!g) return P["모두"].slice();
    if (g === "초6" || g === "중1") {
      var when = g === "초6" || String(slotDay).slice(5, 7) === "12" ? "내년 " : isTurn(slotDay) ? "올해 " : "";
      return P["시험전"].map(function (x) { return x.replace("{해}", when); }).concat(P["모두"]);
    }
    key = g === "고1" && high1Tested(saved, bookedDay, slotDay) ? "고1시험뒤" : P[g] ? g : "고2고3";
    return P[key].concat(P["모두"]);
  }
  function video(saved, bookedDay, high) {
    var g = newGrade(saved, bookedDay);
    if (g === "초6" || /^중[123]$/.test(g)) return CHOICE;
    if (g === "고1" && Object.prototype.hasOwnProperty.call(SCHOOL_VIDEO, high)) return SCHOOL_VIDEO[high];
    return null;
  }
  /* "15:30" → "오후 3시 30분" */
  function timeKo(t) {
    var p = String(t).split(":"), h = +p[0], m = +p[1];
    return (h < 12 ? "오전 " : "오후 ") + (h % 12 || 12) + "시" + (m ? " " + m + "분" : "");
  }
  function dayKo(day) {
    var p = String(day).split("-").map(Number);
    return p[1] + "월 " + p[2] + "일(" + "일월화수목금토".charAt(new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()) + ")";
  }
  /* 예약 한 줄(rec: 저장한 값 그대로) + 신청한 날 → 완료 화면 · 안내 글이 쓰는 내용. 도착 시각은 저장된 arrive_time 만 쓴다 */
  function guide(rec, bookedDay) {
    var min = +rec.level_test_min || 0, g = rec.grade, pick = schoolPick(g, bookedDay);
    var high = pick === "next" ? rec.target_school : pick === "now" ? rec.school : "";
    return {
      when: dayKo(rec.slot_date) + " " + timeKo(rec.slot_time),
      arrive: min > 0 ? timeKo(rec.arrive_time) : timeKo(rec.slot_time),
      testMin: min, /* 정해진 과목만 — 장부에 다른 글이 들어 있어도 학원 번호 문자에 실리지 않게 */
      testSubjects: min > 0 ? String(rec.subjects || "").split(",").filter(function (s) { return TEST_SUBJECTS.indexOf(s) >= 0; }).join(" · ") : "",
      prep: prep(g, bookedDay, rec.slot_date), video: video(g, bookedDay, high),
      address: ADDRESS, map: MAP, tel: TEL
    };
  }
  /* 안내 글에 쓰는 이름 — 성을 뺀 이름(도윤이 · 하나). 두 글자를 넘거나 한글 이름 꼴이 아니면 「학생」(이름 칸에 적은 글이 학원 번호로 나가지 않게) */
  function givenName(full) {
    var n = String(full || "").replace(/\s/g, "");
    if (!/^[가-힣]{2,5}$/.test(n)) return "학생";
    var g = n.slice(n.length > 2 && /^(남궁|황보|제갈|사공|선우|독고|서문|동방)/.test(n) ? 2 : 1);
    if (g.length > 2) return "학생";
    return g + ((g.charCodeAt(g.length - 1) - 44032) % 28 ? "이" : "");
  }
  /* 학부모 안내 글 — consult-text.js 의 글에 값을 넣는다. link = 상담 취소 주소, exam = 시험지 피드백 상담 */
  function guideText(rec, bookedDay, link, exam) {
    var g = guide(rec, bookedDay), v = exam ? null : g.video, S = TEXT.SMS;
    var val = { "이름": givenName(rec.student_name), "상담일시": g.when, "도착시각": g.testMin ? g.arrive : "", "시험과목": g.testSubjects, "시험시간": g.testMin ? String(g.testMin) : "",
      "주소": g.address, "지도": g.map, "준비물": (exam ? TEXT.PREP["시험지상담"] : g.prep).join("\n"),
      "꼭볼영상": v && v.must ? v.title + (v.part ? ", " + v.part : "") : "", "선택영상": v && !v.must ? v.title : "", "영상주소": v ? v.url : "",
      "취소주소": link || "", "취소부탁": link ? TEXT.CANCEL_NOTE : "", "전화": g.tel };
    var tpl = S[newGrade(rec.grade, bookedDay)] || S["기본"], miss;
    return tpl.replace(/\r/g, "").split("\n").map(function (line) {
      var c = /^\[([가-힣]+)\]/.exec(line);
      if (c && Object.prototype.hasOwnProperty.call(val, c[1])) { if (!val[c[1]]) return null; line = line.slice(c[0].length); }
      miss = false;
      line = line.replace(/\{([^{}]*)\}/g, function (all, k) { if (!Object.prototype.hasOwnProperty.call(val, k)) return all; if (!val[k]) miss = true; return val[k]; });
      return miss ? null : line;
    }).filter(function (x) { return x !== null; }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  /* 보내도 되는 글인가 — 긴 문자 2,000바이트(한글 2 · 영문 1), 알림톡 1,000자(값을 넣은 뒤). 채우지 못한 빈칸이 남아도 막는다 */
  function checkText(text) {
    var bytes = 0;
    for (var i = 0; i < text.length; i++) bytes += text.charCodeAt(i) < 128 ? 1 : 2;
    return { bytes: bytes, chars: text.length, lms: bytes <= 2000, talk: text.length <= 1000, blank: /[{}]|undefined|null|NaN/.test(text) || !text };
  }
  root.DaolConsultGuide = { GRADES: GRADES, HIGH: HIGH, newGrade: newGrade, gradeOptions: gradeOptions, schoolPick: schoolPick,
    guide: guide, guideText: guideText, checkText: checkText, givenName: givenName, timeKo: timeKo, dayKo: dayKo, CANCEL_NOTE: TEXT.CANCEL_NOTE, RECENT_FROM: RECENT_FROM };
})(typeof window !== "undefined" ? window : globalThis);
