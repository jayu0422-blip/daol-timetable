/* ===== 다올105 상담 가용 시간 — 단 하나의 원본 =====
 *
 * 이 파일만 고치면 두 화면이 함께 바뀐다.
 *   · booking.html  학부모가 직접 신청하는 예약 페이지
 *   · ops-cal.js    admin.html 대시보드 월간 일정표(원장·데스크)
 * 예전에는 두 곳이 각자 시각을 들고 있어서, 달력에서 연 시간과 예약 페이지가 보여 주는
 * 시간이 서로 달랐다. 그 상태로 학부모가 신청하면 원장이 없는 시간에 상담이 잡힌다.
 *
 * ── 규칙 (2026-11-23 원장 확정 · 상담 시작 시각 기준) ─────────────
 *   월·화·수·목   16:00 · 22:00          ※ 학기 중에만. 여름·겨울방학이면 닫힘
 *   금            16:00 · 20:00 · 21:00 · 22:00
 *   토            12:00 · 13:00 · 14:00 · 15:00
 *   일            없음
 *   모든 타임은 정각, 1시간 단위. 공휴일은 각 화면이 닫는다(schedule-cal.js).
 *   (2026-09-03 옛 규칙: 월~목 22 · 금 20·21·22 · 토 14~20)
 *
 * ── 원장 일정과 겹치면 닫힘 ────────────────────────────────
 *   월간 시간표(ops_calendar kind=memo)에 원장 이름으로 적힌 직전보강·행사와
 *   상담 1시간이 겹치면 그 시각은 닫는다(정규 수업은 막지 않는다 — SYSTEM face-slots 와 같은 기준).
 *   다른 입구(진단고사 대면상담 · 정시 · 면접 등)에서 잡힌 「바쁜 시간」은 fetchBusy()(허브 API)로 읽어
 *   같은 busy 목록으로 넘기면 닫힌다. 허브가 3초 안에 답하지 않으면 지금처럼 연다.
 *
 * ── 당일 예약 (2026-12-26 원장 「당일 2시간전까지는 가능하게」) ──
 *   오늘 시각은 상담 시작이 지금(한국 시각)부터 LEAD_MIN 분 이상 뒤일 때만 받는다. 12:40 이면 14:40 은 되고 14:30 은 안 된다(분 단위).
 *   레벨테스트 도착 시각이 이미 지난 과목 조합도 받지 않는다(sameDayWhy). 내일 이후는 이 규칙과 상관없다.
 *
 * ── 도착 시각 ──────────────────────────────────────────────
 *   상담 시작 시각은 위 표대로 고정이고, 아이는 레벨테스트 때문에 먼저 온다.
 *   국어·영어·수학은 과목당 30분, 과학은 1시간(2026-12-08 원장 지시). 국어+과학이면 상담 1시간 30분 전 도착.
 *   컨설팅·관리형독서실은 테스트가 없어 상담 시각에 맞춰 오면 된다(예약 페이지에서는 12/8부터 이 셋을 받지 않는다).
 */
(function () {
  "use strict";

  /* 요일별 상담 시작 시각. 0=일 … 6=토 */
  var RULE = {
    0: [],
    1: ["16:00", "22:00"],
    2: ["16:00", "22:00"],
    3: ["16:00", "22:00"],
    4: ["16:00", "22:00"],
    5: ["16:00", "20:00", "21:00", "22:00"],
    6: ["12:00", "13:00", "14:00", "15:00"]
  };

  /* 방학이면 닫히는 요일 — 월·화·수·목. 금·토는 방학에도 연다. */
  var TERM_ONLY = [1, 2, 3, 4];

  /* 상담 한 타임 길이(분) — 원장 일정과 겹치는지 볼 때 쓴다 */
  var CONSULT_MIN = 60;
  /* 원장 이름(월간 시간표 memo 의 who) · 상담을 닫는 일정 종류 */
  var DIRECTOR = "윤재영";
  var BLOCKING_TYPES = ["직보", "행사"];

  /* 레벨테스트가 있는 과목과 소요 시간(분) */
  var TEST_SUBJECTS = ["국어", "영어", "수학", "과학"];
  var TEST_MIN = 30;                     /* 기본(국어 · 영어 · 수학) */
  var TEST_MIN_BY = { "과학": 60 };      /* 과목마다 다르면 여기에 — 과학 1시간(2026-12-08 원장 지시) */
  function testMinFor(s) {
    s = String(s || "").trim();
    return TEST_SUBJECTS.indexOf(s) >= 0 ? (TEST_MIN_BY[s] || TEST_MIN) : 0;
  }

  /* 상담 과목·분야 — 대시보드(ops-cal.js) 예약 칸 선택지. 학부모 예약 페이지(booking.html)는 2026-12-08부터 앞의 넷(국 · 영 · 수 · 과)만 받는다 */
  var SUBJECTS = [
    { s: "국어", test: true }, { s: "영어", test: true }, { s: "수학", test: true },
    { s: "과학", test: true, min: 60 }, { s: "관리형독서실", test: false },
    { s: "수시컨설팅", test: false }, { s: "정시컨설팅", test: false }
  ];

  var pad = function (n) { return String(n).padStart(2, "0"); };
  var toMin = function (t) { var m = String(t).split(":"); return (+m[0]) * 60 + (+m[1] || 0); };
  var fromMin = function (x) { return pad(Math.floor(x / 60)) + ":" + pad(x % 60); };
  var HM = /^(\d{1,2}):(\d{2})$/;
  var normHM = function (t) { var m = HM.exec(String(t || "").trim()); return m ? pad(+m[1]) + ":" + m[2] : null; };

  /* "YYYY-MM-DD" → 요일 (로컬 시간대로 해석. new Date("...") 는 UTC 로 읽혀 하루 밀린다) */
  function dowOf(isoStr) {
    var p = String(isoStr).split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]).getDay();
  }

  /* 그 날짜가 방학인가. vacations = [["2026-07-20","2026-08-16"], …] */
  function inVacation(isoStr, vacations) {
    if (!vacations || !vacations.length) return false;
    for (var i = 0; i < vacations.length; i++) {
      var v = vacations[i];
      if (!v || !v[0]) continue;
      if (isoStr >= v[0] && isoStr <= (v[1] || v[0])) return true;
    }
    return false;
  }

  /* "20:00" · "20:00-22:00" → {start,end}. 끝이 없거나 시작보다 앞이면 2시간(월간 시간표 exam-ops.js 와 같다) */
  function parseSpan(slots) {
    var m = /^(\d{1,2}:\d{2})?\s*[-~]?\s*(\d{1,2}:\d{2})?$/.exec(String(slots || "").trim());
    if (!m || !m[1]) return null;
    var s = toMin(m[1]), e = m[2] ? toMin(m[2]) : NaN;
    if (isNaN(e) || e <= s) e = s + 120;
    return { start: fromMin(s), end: fromMin(e) };
  }

  /* 월간 시간표 memo 행 → 상담을 닫는 원장 일정 목록 [{date,start,end,kind,src}]
     rows = ops_calendar 행 배열(kind/who/d/slots/body). 원장 이름 · 직보/행사만 고른다. */
  function directorBusy(rows, director) {
    var who = director || DIRECTOR, out = [];
    (rows || []).forEach(function (r) {
      if (!r || (r.kind || "memo") !== "memo" || r.who !== who || !r.d) return;
      var b = {};
      try { b = JSON.parse(r.body || "{}") || {}; } catch (e) { b = {}; }
      var t = b.t || "메모";
      if (BLOCKING_TYPES.indexOf(t) < 0) return;
      var sp = parseSpan(r.slots);
      if (!sp) return;
      out.push({ date: r.d, start: sp.start, end: sp.end, kind: t === "직보" ? "직전보강" : "행사", src: "memo" });
    });
    return out;
  }

  /* 바쁜 시간 목록을 한 모양으로 — {date|d, start|from|time, end|to, kind|type}.
     end 가 없으면 상담 한 타임(60분)으로 본다. 모양이 틀린 줄은 버린다. */
  function normBusy(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (x) {
      if (!x) return;
      var date = String(x.date || x.d || "").slice(0, 10).replace(/\//g, "-");
      var start = normHM(x.start || x.from || x.time);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !start) return;
      var end = normHM(x.end || x.to);
      if (!end || toMin(end) <= toMin(start)) end = fromMin(toMin(start) + CONSULT_MIN);
      out.push({ date: date, start: start, end: end, kind: String(x.kind || x.type || "일정"), src: x.src || "api" });
    });
    return out;
  }

  /* ── 바쁜 시간 API (다른 입구에서 잡힌 원장 시간, 개인정보 없음) ──
     형식: F:\작업\01_학원운영\상담소통_진단_1123\busy_api_형식_1123.md — 허브 = 진단고사 워커 GET /api/busy?from&to
     → {ok:true, items:[{date,start,end,kind,label,owner?}], sources:{…}}
     · kind=newconsult 는 이 앱의 bookings(booked_slots)라 각 화면이 이미 「예약됨」으로 그리므로 뺀다.
     · 정시(owner=unconfirmed)도 허브 권장대로 닫는다.
     · 3초 안에 답이 없거나 모양이 틀리면 null → 화면은 지금처럼(자기 장부만 보고) 연다. */
  var BUSY_API = "https://daol105-jindan.daol105.workers.dev/api/busy";
  var BUSY_TIMEOUT_MS = 3000;
  /* 당일 예약은 all=true 로 읽는다(2026-12-26): 여섯 일정 가운데 하나라도 못 읽었거나 못 알아보는 줄이 있으면
     받은 것만으로 열지 않고 null 을 준다(오늘 시각을 열지 않는다). 기다리는 시간은 8초.
     all 이 없으면(내일 이후 · 직원 달력) 예전과 같다 — 받은 만큼은 그대로 그린다. */
  /* 있는 날짜인가 · 00:00~23:59 꼴 시각인가 — 예약 화면이 못 알아보는 줄을 「읽음」으로 넘기지 않게 */
  function isDay(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v === "string" ? v : "");
    if (!m) return false;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
  }
  function isTime(v) { return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v); }
  /* 바쁜 시간 한 줄을 엄격하게: 못 알아보면 null. 끝이 없으면 60분, 자정을 넘기면 그날 끝까지 */
  function strictBusy(x) {
    if (!x || typeof x !== "object" || !isDay(x.date) || !isTime(x.start)) return null;
    var end = x.end;
    if (end == null || end === "") end = fromMin(Math.min(toMin(x.start) + CONSULT_MIN, 1440));
    else if (end !== "24:00" && !isTime(end)) return null;
    else if (toMin(end) <= toMin(x.start)) end = "24:00";
    return { date: x.date, start: x.start, end: end, kind: String(x.label || x.kind || "일정"), src: "api" };
  }
  var BUSY_NEED = ["face", "jeongsi", "booking", "ops", "recruit", "system"], BUSY_ALL_TIMEOUT_MS = 8000;
  function fetchBusy(from, to, all) {
    if (!BUSY_API || typeof fetch !== "function") return Promise.resolve(null);
    var ctl = (typeof AbortController === "function") ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, all ? BUSY_ALL_TIMEOUT_MS : BUSY_TIMEOUT_MS);
    var url = BUSY_API + "?from=" + encodeURIComponent(from) + "&to=" + encodeURIComponent(to);
    return fetch(url, { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || j.ok !== true || !Array.isArray(j.items)) return null;
        if (all) {
          if (!(j.sources && BUSY_NEED.every(function (k) { return j.sources[k] === "ok"; }))) return null;
          var rows = j.items.map(strictBusy);   /* newconsult 줄도 먼저 알아본 뒤에 뺀다 */
          return rows.indexOf(null) >= 0 ? null : rows.filter(function (x, i) { return j.items[i].kind !== "newconsult"; });
        }
        return normBusy(j.items.filter(function (x) { return x && x.kind !== "newconsult"; })
          .map(function (x) { return { date: x.date, start: x.start, end: x.end, kind: x.label || x.kind, src: "api" }; }));
      })
      .catch(function () { return null; })
      .then(function (v) { clearTimeout(timer); return v; });
  }

  /* date 의 time 에 상담(60분)을 넣으면 겹치는 바쁜 시간 */
  function conflictsAt(isoStr, time, busy) {
    var a = toMin(time), b = a + CONSULT_MIN;
    return (busy || []).filter(function (e) {
      return e.date === isoStr && toMin(e.start) < b && a < toMin(e.end);
    });
  }

  /* 요일 규칙(또는 그날 예외)만 본 그날 시각.
     opts.override  그날만 쓰는 시각 문자열("20:00,21:00") — 빈 문자열이면 그날 닫음, null/undefined 면 요일 규칙 */
  function baseFor(isoStr, opts) {
    opts = opts || {};
    if (opts.override != null) {
      return String(opts.override).split(",").map(normHM).filter(Boolean).sort();
    }
    var dow = dowOf(isoStr);
    var base = RULE[dow] || [];
    if (!base.length) return [];
    if (!opts.ignoreVacation && TERM_ONLY.indexOf(dow) >= 0 && inVacation(isoStr, opts.vacations)) return [];
    return base.slice();
  }

  /* 그 날 시각 하나하나의 상태 — [{time, open, closedBy:[바쁜 시간]}]
     opts.vacations · opts.override · opts.ignoreVacation 은 baseFor 와 같고,
     opts.busy = 원장 직보·행사 + 다른 입구 예약(바쁜 시간) — 겹치면 닫힘 */
  function detailFor(isoStr, opts) {
    opts = opts || {};
    return baseFor(isoStr, opts).map(function (t) {
      var hits = conflictsAt(isoStr, t, opts.busy);
      return { time: t, open: hits.length === 0, closedBy: hits };
    });
  }

  /* 그 날 열리는 상담 시각 목록(열린 것만) */
  function forDate(isoStr, opts) {
    return detailFor(isoStr, opts).filter(function (x) { return x.open; }).map(function (x) { return x.time; });
  }

  /* 그 요일이 방학 때문에 닫힌 건지(= 학기 중이면 열리는 날인지) */
  function closedByVacation(isoStr, vacations) {
    var dow = dowOf(isoStr);
    return (RULE[dow] || []).length > 0 && TERM_ONLY.indexOf(dow) >= 0 && inVacation(isoStr, vacations);
  }

  /* 레벨테스트 소요 분 — 과목 배열 또는 "국어,수학" 문자열 */
  function testMinutes(subjects) {
    var arr = Array.isArray(subjects) ? subjects
            : (subjects instanceof Set) ? Array.from(subjects)
            : String(subjects || "").split(",");
    var n = 0;
    arr.forEach(function (s) { n += testMinFor(s); });
    return n;
  }

  /* 아이가 와야 하는 시각 */
  function arriveTime(time, subjects) {
    if (!time) return null;
    return fromMin(toMin(time) - testMinutes(subjects));
  }

  /* 사람이 읽는 한 줄 — "22:00 상담 · 21:00 도착 (레벨테스트 60분)" */
  function describe(time, subjects) {
    var m = testMinutes(subjects);
    if (!m) return time + " 상담 · " + time + " 도착 (레벨테스트 없음)";
    return time + " 상담 · " + arriveTime(time, subjects) + " 도착 (레벨테스트 " + m + "분)";
  }

  /* ── 당일 예약 ── */
  var LEAD_MIN = 120;         /* 상담 시작까지 남아야 하는 시간(분) — 2026-12-26 원장 */
  var ARRIVE_LEAD_MIN = 1;    /* 레벨테스트 도착까지 남아야 하는 시간(분). 1 = 지금이거나 지난 도착 시각만 막는다 */
  /* 지금 한국 날짜 · 분 — 기기 시간대가 달라도 같다 */
  function nowKst(ms) {
    var k = new Date((ms == null ? Date.now() : ms) + 9 * 3600000);
    return { date: k.toISOString().slice(0, 10), min: k.getUTCHours() * 60 + k.getUTCMinutes() };
  }
  /* 오늘 time 상담을 지금 받을 수 있나 — "" 됨 · "lead" 2시간이 안 남음 · "test" 레벨테스트 도착 시각이 지남 */
  function sameDayWhy(time, subjects, nowMin) {
    if (!(toMin(time) - nowMin >= LEAD_MIN)) return "lead";
    if (!(toMin(time) - testMinutes(subjects) - nowMin >= ARRIVE_LEAD_MIN)) return "test";
    return "";
  }

  /* 규칙 자체를 사람 말로 — 화면에 그대로 띄운다 */
  var RULE_TEXT = "월~목 16:00 · 22:00 (학기 중) · 금 16:00 · 20:00 · 21:00 · 22:00 · 토 12:00~15:00 · 일요일 없음 · 원장 직보·행사와 겹치면 닫힘";

  window.DaolConsultSlots = {
    RULE: RULE, TERM_ONLY: TERM_ONLY, RULE_TEXT: RULE_TEXT,
    SUBJECTS: SUBJECTS, TEST_SUBJECTS: TEST_SUBJECTS, TEST_MIN: TEST_MIN, TEST_MIN_BY: TEST_MIN_BY, testMinFor: testMinFor,
    CONSULT_MIN: CONSULT_MIN, DIRECTOR: DIRECTOR, BLOCKING_TYPES: BLOCKING_TYPES,
    forDate: forDate, detailFor: detailFor, baseFor: baseFor,
    directorBusy: directorBusy, normBusy: normBusy, conflictsAt: conflictsAt, parseSpan: parseSpan,
    BUSY_API: BUSY_API, BUSY_TIMEOUT_MS: BUSY_TIMEOUT_MS, fetchBusy: fetchBusy, isDay: isDay, isTime: isTime,
    closedByVacation: closedByVacation, inVacation: inVacation,
    testMinutes: testMinutes, arriveTime: arriveTime, describe: describe,
    LEAD_MIN: LEAD_MIN, ARRIVE_LEAD_MIN: ARRIVE_LEAD_MIN, nowKst: nowKst, sameDayWhy: sameDayWhy,
    dowOf: dowOf, toMin: toMin, fromMin: fromMin
  };
})();
