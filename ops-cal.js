/* ===== 다올105 운영 월간 일정표 (admin.html 대시보드) =====
 *
 *   DaolOpsCal.mount(document.getElementById("opsCal"))
 *
 * 이 달력이 있는 이유는 네 가지다.
 *   1) 상담 예약                      — 데스크에서 직접 잡고, 잡히면 그 자리는 신청이 막힌다
 *   2) 상담 가능 시간대                — 요일 규칙대로 자동, 그날만 예외도 가능
 *   3) 당일 근무자                    — 누가 데스크에 있는지 달력에서 바로
 *   4) 인수인계                      — 날짜에 붙여 두면 다음 근무자가 그날 칸에서 본다
 *
 * ※ '신규생 첫등원'(수강료·강의실 안내, 첫 납부)은 화면이 복잡해져 2026-09-03 에 뺐다.
 *   코드는 커밋 e9b1b61 에 남아 있고 DB 칸도 그대로라, 되살릴 때 SQL 은 다시 돌릴 필요 없다.
 *
 * 학사일정은 두 군데서 끌어와 겹쳐 그린다.
 *   · schedule-cal.js  DaolScheduleCal.EXAMS/HOLIDAYS  — 2026 지필평가·공휴일(강사 달력과 같은 원본)
 *   · academic.js      DAOL_ACADEMIC                   — 원장이 planner.html 에서 넣는 행사·방학
 * 둘 중 하나가 없어도 나머지는 그대로 그린다.
 *
 * 저장은 두 군데로 갈린다. 이유는 개인정보다.
 *   · ops_calendar  근무자·상담 예외·방학·신규생·인수인계   (supabase_ops_calendar.sql)
 *   · bookings      상담 예약 — 학생 이름과 학부모 전화번호 (supabase_consult.sql)
 *     bookings 는 전화번호를 anon 이 못 읽게 잠겨 있고, 이 화면은 booked_slots 뷰로만 읽는다.
 * ops_calendar 표가 아직 없으면 이 기기 localStorage 로 떨어지고 그 사실을 화면에 띄운다
 * (인수인계는 기기별로 갈리면 의미가 없으므로 숨기지 않는다).
 */
(function () {
  "use strict";

  const TBL = "ops_calendar";
  const VIEW = "booked_slots";
  const LS = "daol_ops_cal_v1";
  /* 이 PC 등록(2026-12-28) — 예약 장부를 이름까지 읽고 데스크에서 취소할 때 쓰는 직원 열쇠(staff_bookings · staff_cancel_booking).
     열쇠는 이 브라우저 안에서 저절로 만들고 화면에도 보이지 않는다. 밖으로 알리는 것은 그 지문(sha256)인 「등록 번호」뿐이라 남이 봐도 열 수 없다.
     맡은 사람이 등록 번호를 장부(staff_devices)에 넣으면 이 PC 에서 이름이 보인다. PC · 브라우저마다 한 번씩 등록한다. */
  const STAFF_LS = "daol_staff_key";
  const staffKey = () => { try { return localStorage.getItem(STAFF_LS) || ""; } catch (e) { return ""; } };
  let regNo = "";   // 펴 놓은 등록 번호
  const hexOf = (b) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const GRADES = { "중등": ["중1", "중2", "중3"], "고등": ["고1", "고2", "고3", "N수"] };

  const CS = () => window.DaolConsultSlots;   // consult-slots.js — 상담 시각의 유일한 원본

  let sb = null, useDB = false, bookOK = false, staffOK = false, namesHidden = false, namesLate = false,
      rows = [], books = [], cur = null, sel = null, host = null, booted = false;
  /* 다른 입구(진단고사 대면상담 · 정시 · 면접 등)의 원장 바쁜 시간 — consult-slots.js fetchBusy(허브 API, 3초 제한).
     못 읽으면 빈 목록 = 지금처럼 이 장부만 보고 연다. */
  let extBusy = [];
  /* 상담 입력 폼의 임시 상태 — 다시 그려도 입력이 날아가지 않게 밖에 둔다 */
  let form = { date: null, time: "", name: "", school: "", div: "고등", grade: "", phone: "", subs: [] };

  /* ---------- 날짜 유틸 ---------- */
  const pad = n => String(n).padStart(2, "0");
  const iso = (y, m, d) => y + "-" + pad(m) + "-" + pad(d);
  const todayISO = () => { const n = new Date(); return iso(n.getFullYear(), n.getMonth() + 1, n.getDate()); };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const won = n => (Number(n) || 0).toLocaleString() + "원";
  function addDays(isoStr, n) {
    const p = isoStr.split("-").map(Number);
    const dt = new Date(p[0], p[1] - 1, p[2] + n);
    return iso(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }

  /* ---------- 학사일정 레이어 ---------- */
  function holidayOn(d) {                                   // d = "YYYY-MM-DD"
    const S = window.DaolScheduleCal;
    if (S && S.HOLIDAYS) { const h = S.HOLIDAYS.find(x => x[0] === d); if (h) return h[1]; }
    const A = window.DAOL_HOLIDAYS || [];
    const h2 = A.find(x => x.date === d);
    return h2 ? h2.name : null;
  }
  /* 좁은 칸에서 줄이는 표기. 은가람중학교는 원장 지시로 줄이지 않는다(2026-09-04). */
  const MINI = { "미사강변중학교": "미강중", "미사강변고등학교": "미강고",
                 "은가람중학교": "은가람중학교" };
  const shortSchool = s => MINI[s] || String(s).replace("중학교", "중").replace("고등학교", "고");

  /* 지필평가. 그 시험의 며칠째인지, 시작일·종료일인지까지 같이 준다.
     시험은 주말을 건너뛰기도 해서(예: 미사강변고 10/1·2·6·7·8) 날짜가 이어지지 않는다.
     그래서 '첫 날/마지막 날'은 날짜 간격이 아니라 days 배열의 처음·끝으로 판정한다. */
  function examsOn(d) {
    const S = window.DaolScheduleCal;
    if (!S || !S.EXAMS) return [];
    const p = d.split("-"), m = +p[1], day = +p[2];
    if (+p[0] !== 2026) return [];
    return S.EXAMS.filter(e => e.month === m && e.days.indexOf(day) >= 0).map(e => {
      const days = e.days.slice().sort((a, b) => a - b);
      const i = days.indexOf(day);
      const kind = days.length === 1 ? "one" : (i === 0 ? "start" : (i === days.length - 1 ? "end" : "mid"));
      return {
        school: shortSchool(e.school), fullSchool: e.school, grade: e.grade, term: e.term, level: e.level,
        nth: i + 1, total: days.length, days, month: e.month,
        first: i === 0, last: i === days.length - 1, kind,
        subjects: e.subjects || null, note: e.note || "",
        span: e.month + "/" + days[0] + "~" + e.month + "/" + days[days.length - 1]
      };
    });
  }
  /* 시작일·시험 중·종료일 — 칸의 칩, 폰 배지, 오른쪽 상세가 같은 색을 쓴다 */
  const KIND_LABEL = { start: "시작", mid: "시험중", end: "종료", one: "하루" };
  const KIND_LONG = { start: "시작일", mid: "시험 중", end: "종료일", one: "하루 시험" };
  /* 그 시험의 날짜×학년 과목표. 선택한 날 열을 강조한다. */
  function examTable(e, selDay) {
    const days = e.days, subj = e.subjects || {};
    const grades = [];
    days.forEach(d => Object.keys(subj[d] || {}).forEach(g => { if (grades.indexOf(g) < 0) grades.push(g); }));
    const dowOf = d => DOW[new Date(2026, e.month - 1, d).getDay()];
    const kindOf = d => days.length === 1 ? "one" : (d === days[0] ? "start" : (d === days[days.length - 1] ? "end" : "mid"));
    let h = '<table class="oc-xt"><thead><tr><th></th>' + days.map(d =>
      '<th class="k-' + kindOf(d) + (d === selDay ? ' on' : '') + '">' + e.month + '/' + d + '<small>' + dowOf(d) + '</small></th>').join("") + '</tr></thead><tbody>';
    if (!grades.length) h += '<tr><td class="g">일정</td>' + days.map(d => '<td class="' + (d === selDay ? 'on' : '') + '">시험</td>').join("") + '</tr>';
    grades.forEach(g => {
      h += '<tr><td class="g">' + esc(g) + '</td>' + days.map(d =>
        '<td class="' + (d === selDay ? 'on' : '') + '">' + esc((subj[d] || {})[g] || "–") + '</td>').join("") + '</tr>';
    });
    return h + '</tbody></table>';
  }

  function academicOn(d) {                                  // planner.html 에서 넣은 행사·방학
    const A = window.DAOL_ACADEMIC || [];
    const SC = window.DAOL_SCHOOLS || [];
    return A.filter(e => e.start && d >= e.start && d <= (e.end || e.start)).map(e => {
      const s = SC.find(x => x.id === e.school);
      return { title: e.title || e.type, type: e.type || "", school: s ? s.name : (e.school || ""),
               color: s ? s.color : "#64748b" };
    });
  }

  /* 방학 구간 — 이 달력에 넣은 것 + planner.html 학사일정의 '방학' 항목 */
  function vacations() {
    const out = rows.filter(r => r.kind === "vacation" && r.d).map(r => [r.d, r.body || r.d]);
    (window.DAOL_ACADEMIC || []).forEach(e => {
      const t = (e.type || "") + " " + (e.title || "");
      if (e.start && /방학/.test(t)) out.push([e.start, e.end || e.start]);
    });
    return out;
  }

  /* ---------- 상담 시각 ---------- */
  /* 그날 시각 하나하나({time, open, closedBy}). consult 행이 있으면 그날만 그 값으로 덮는다(요일 규칙 예외).
     원장 직보·행사(월간 시간표 memo)와 겹치는 시각은 닫힌다 — booking.html 과 같은 계산(consult-slots.js). */
  function slotDetailOn(d) {
    const C = CS(); if (!C) return [];
    const ov = one(d, "consult");
    if (!ov && holidayOn(d)) return [];                     // 공휴일은 닫는다
    return C.detailFor(d, { vacations: vacations(), override: ov ? (ov.slots || "") : null,
                            busy: C.directorBusy(byDay(d, "memo")).concat(extBusy.filter(b => b.date === d)) });
  }
  const slotsOn = d => slotDetailOn(d).filter(x => x.open).map(x => x.time);
  const closedSlotsOn = d => slotDetailOn(d).filter(x => !x.open);
  /* 화면에 그릴 예약은 이 두 곳으로만 나간다. 지금 고른 날짜 · 달을 아직 확인하기 전(going)이거나, 날이 바뀌었거나, 마지막 확인이 2분을 넘었으면
     누가 그리든 이름을 주지 않는다 — 날짜 · 시각만 준다 */
  let going = 0, readAt = 0, readDay = "";
  const hold = () => going > 0 || readDay !== todayISO() || Date.now() - readAt > 120000;
  const shown = () => hold() ? books.map(b => bare(b, "(이름을 확인하는 중)")) : books;
  const bookedOn = (d, t) => shown().find(b => b.slot_date === d && b.slot_time === t) || null;
  const booksOn = d => shown().filter(b => b.slot_date === d)
                            .sort((a, b) => (a.slot_time || "") < (b.slot_time || "") ? -1 : 1);

  /* ---------- 저장소 ---------- */
  function lsRead() { try { return JSON.parse(localStorage.getItem(LS) || "[]"); } catch (e) { return []; } }
  function lsWrite(a) { try { localStorage.setItem(LS, JSON.stringify(a)); } catch (e) {} }

  async function probe() {
    const cfg = window.DAOL_CONFIG;
    if (!cfg || !window.supabase) return;
    try { sb = window.supabase.createClient(cfg.url, cfg.anonKey); } catch (e) { return; }
    try { const { error } = await sb.from(TBL).select("id").limit(1); useDB = !error; } catch (e) { useDB = false; }
    /* booked_slots 는 예전 버전(슬롯 시각만)도 있을 수 있어 새 칸으로 찔러 본다 */
    namesHidden = false; await staffCheck();
    try { const { error } = await sb.from(VIEW).select("id,student_name,confirmed").limit(1); bookOK = !error; }
    catch (e) { bookOK = false; }
    if (!bookOK && !staffOK) {   // 잠근 뒤의 공개 뷰(날짜 · 시각만) — 예약 넣기는 되고 이름만 안 보인다
      try { const { error } = await sb.from(VIEW).select("slot_date,slot_time").limit(1); if (!error) { bookOK = true; namesHidden = true; } }
      catch (e) {}
    }
    if (staffOK) { bookOK = true; namesHidden = false; }
  }

  /* 장부 답은 5초까지만 기다린다. 서버가 「안 된다」고 한 것(28 · 42 · PGRST 로 시작)과 답을 못 받은 것(끊김 · 시간 초과)을 가른다 */
  const ask = q => { const c = new AbortController(); return Promise.race([q.abortSignal(c.signal), new Promise(done => setTimeout(() => { c.abort(); done({ data: null, error: { message: "시간 초과" } }); }, 5000))]); };
  const refused = e => /^(28|42|PGRST)/.test(String((e && e.code) || ""));

  /* 이 PC 의 열쇠가 장부에 등록돼 있는지 */
  async function staffCheck() {
    staffOK = false;
    if (!staffKey()) return;
    try {
      const { error } = await ask(sb.rpc("staff_bookings", { p_key: staffKey(), p_from: todayISO(), p_to: todayISO() }));
      staffOK = !error;
    } catch (e) {}
    if (staffOK) { bookOK = true; namesHidden = false; }
  }
  async function loadAll() {
    const bk = loadBooks();   // 예약부터 — 다른 표의 답이 늦어도 이름을 볼 수 있는 PC 인지는 먼저 확인된다
    if (useDB) {
      const { data, error } = await sb.from(TBL).select("*").order("d", { ascending: true });
      if (error) { useDB = false; rows = lsRead(); } else rows = data || [];
    } else rows = lsRead();

    const busyP = (CS() && CS().fetchBusy) ? CS().fetchBusy(todayISO(), addDays(todayISO(), 90)) : Promise.resolve(null);
    await bk;
    const busy = await busyP;
    if (busy) extBusy = busy;
    if (Date.now() - readAt > 5000 && !namesLate) await loadBooks();   // 다른 표를 오래 기다렸으면 그리기 바로 앞에 이름을 다시 확인한다
  }

  /* 예약 목록 읽기 — 학생 이름은 「지금도 볼 수 있는 PC」라고 방금 확인된 동안만 들고 있는다.
     등록이 지워졌거나 장부가 잠겼으면 받아 둔 이름을 그 자리에서 버리고 날짜 · 시각만 남긴다. 답을 못 받았을 때도 이름만 버린다(찬 시각이 빈 시각처럼 보이지 않게). */
  const bare = (b, why) => ({ slot_date: b.slot_date, slot_time: b.slot_time, id: null, student_name: why });
  const LATE = "(이름을 다시 읽지 못함)";
  let bookRev = 0;   // 들고 있는 예약 목록이 바뀔 때마다 오른다 — 그려진 화면이 옛 목록인지 가린다
  const setBooks = list => { if (JSON.stringify(list) !== JSON.stringify(books)) bookRev++; books = list; };
  let bookRun = null, bookNext = null;
  /* 한 번에 하나씩 — 늦게 온 옛 답이 가린 이름을 되살리지 않게. 읽는 사이 여러 번 부르면 뒤에 한 번만 더 읽는다 */
  function loadBooks() {
    if (!bookRun) return (bookRun = readBooks().finally(() => { bookRun = null; readAt = Date.now(); readDay = todayISO(); }));
    return bookNext || (bookNext = bookRun.then(() => { bookNext = null; return loadBooks(); }));
  }
  async function readBooks() {
    const from = addDays(todayISO(), -120);
    let list = null, late = false;
    try {
      if (sb && !staffOK && staffKey()) await staffCheck();   // 열어 둔 사이 장부가 잠겼으면 저장해 둔 열쇠로 이어 읽는다
      if (!bookOK) { namesLate = books.length > 0; setBooks(books.map(b => bare(b, LATE))); return; }
      if (staffOK) {
        const { data, error } = await ask(sb.rpc("staff_bookings", { p_key: staffKey(), p_from: from, p_to: addDays(todayISO(), 365) }));
        if (!error) list = (data || []).filter(b => !b.canceled);
        else if (refused(error)) { staffOK = false; namesHidden = true; }   // 서버가 거절함 — 아래에서 날짜 · 시각만이라도 채운다
        else late = true;
      }
      if (!list) {
        const { data, error } = await ask(sb.from(VIEW).select("*").gte("slot_date", from).order("slot_date"));
        if (error) late = true;
        else {
          const got = data || [], shut = got.length > 0 && !("student_name" in got[0]);
          if (got.length && !late) namesHidden = shut;   // 열어 둔 사이 장부가 잠기거나 다시 열렸다
          list = got.map(b => shut ? bare(b, late ? LATE : "(이름은 등록한 PC에서)") : b);
          if (!shut) late = false;
        }
      }
    } catch (e) { late = true; }
    namesLate = late;
    setBooks(list || books.map(b => bare(b, LATE)));
  }
  /* 날짜 · 달을 옮길 때 — 다시 읽어 확인한 뒤에 그린다. 연달아 누르면 마지막 것만 그린다 */
  let goNo = 0;
  const dim = () => { const s = host.querySelector("#ocSide"); if (s) { s.style.opacity = ".45"; s.style.pointerEvents = "none"; } };   // 읽는 동안 오른쪽 칸이 눌리지 않게
  async function go() {
    const n = ++goNo; dim();
    going++; try { await loadBooks(); } finally { going--; }
    if (n === goNo) render();
  }
  /* 화면을 켜 둔 동안 1분마다, 다른 창에서 돌아왔을 때 바로 다시 본다. 상담확정 · 취소의 답을 기다리는 중에도 본다.
     지금 그려진 화면의 예약 목록과 다르면 새로 그린다(목록이 통째로 비어도 옛 이름이 남지 않게). 적던 글은 옮겨 담는다 */
  let saving = false, drawn = "";   // saving = 상담확정을 보내는 중
  const nameState = () => [bookRev, namesHidden, namesLate, staffOK, hold()].join();
  async function recheck() {
    await loadBooks();
    if (!host || !cur || going || drawn === nameState()) return;   // cur 가 없으면 아직 처음 그리기 전, going 이면 날짜를 옮기는 중이라 곧 그린다(적던 글이 다른 날짜 칸으로 옮겨지지 않게)
    const put = [...host.querySelectorAll("input[id],textarea[id],select[id]")].filter(e => !e.readOnly).map(e => [e.id, e.value]);   // 적던 인수인계 · 근무자 이름은 그대로 옮긴다
    const on = document.activeElement, at = on && host.contains(on) && on.id ? [on.id, on.selectionStart, on.selectionEnd] : null;
    render();
    put.forEach(([id, v]) => { const e = host.querySelector("#" + id); if (e) e.value = v; });
    const e = at && host.querySelector("#" + at[0]);
    if (e) { e.focus(); try { e.setSelectionRange(at[1], at[2]); } catch (x) {} }
  }

  async function save(row) {
    row.updated_at = new Date().toISOString();
    if (useDB) {
      if (row.id) {
        const { error } = await sb.from(TBL).update(strip(row)).eq("id", row.id);
        if (error) throw error;
      } else {
        const { data, error } = await sb.from(TBL).insert(strip(row)).select().single();
        if (error) throw error;
        row.id = data.id;
      }
    } else {
      if (!row.id) row.id = "ls_" + Math.random().toString(36).slice(2) + rows.length;
      const i = rows.findIndex(r => r.id === row.id);
      if (i >= 0) rows[i] = row; else rows.push(row);
      lsWrite(rows); return row;
    }
    const i = rows.findIndex(r => r.id === row.id);
    if (i >= 0) rows[i] = row; else rows.push(row);
    return row;
  }
  function strip(r) {                                       // DB 에 없는 키는 빼고 보낸다
    const o = {};
    ["d", "kind", "who", "slots", "student", "school", "grade", "subjects", "room",
     "pay_due", "amount", "pay_done", "told_fee", "told_room", "body", "done", "updated_by"].forEach(k => {
      if (r[k] !== undefined) o[k] = r[k] === "" ? null : r[k];
    });
    return o;
  }
  async function remove(id) {
    if (useDB) { const { error } = await sb.from(TBL).delete().eq("id", id); if (error) throw error; }
    rows = rows.filter(r => r.id !== id);
    if (!useDB) lsWrite(rows);
  }

  const byDay = (d, kind) => rows.filter(r => r.d === d && (!kind || r.kind === kind));
  /* 시험기간 임시 일정(kind=memo). body 는 {"t":"직보|휴강|정규|보류|메모","memo":"…"} JSON */
  function memoBody(r) { try { return JSON.parse(r.body || "{}") || {}; } catch (e) { return { memo: r.body || "" }; } }
  function memoType(r) { return memoBody(r).t || "메모"; }
  function memoLine(r) {
    const b = memoBody(r);
    return [r.who, r.school, r.subjects, r.slots ? r.slots.replace("-", "~") : "", r.room ? "→ " + r.room : "", b.memo].filter(Boolean).join(" ");
  }
  const one = (d, kind) => byDay(d, kind)[0] || null;

  /* ---------- 상담 예약 쓰기 (bookings) ---------- */
  async function bookInsert(rec) {
    if (!bookOK) throw new Error("예약 표가 아직 준비되지 않았습니다 (supabase_consult.sql 실행 필요)");
    const { error } = await sb.from("bookings").insert(rec);
    if (error) {
      if (String(error.message || "").indexOf("duplicate") >= 0 || error.code === "23505")
        throw new Error("그 시간은 이미 예약이 있습니다. 화면을 새로 고쳐 주세요.");
      throw error;
    }
  }
  async function bookCancel(id) {
    if (!staffOK && staffKey()) await staffCheck();   // 열어 둔 화면에서 그사이 장부가 잠겼을 수 있다 — 직원 열쇠 길이 생겼으면 그 길로
    if (staffOK) {   // 이름을 보는 열쇠와 같은 열쇠로만 취소된다
      if (!id || id === "null") { await loadAll(); render(); throw new Error("예약 목록을 새로 불러왔습니다. 취소할 예약을 다시 눌러 주세요."); }   // 이름이 가려진 줄에는 예약 번호가 없다
      const { data, error } = await sb.rpc("staff_cancel_booking", { p_key: staffKey(), p_id: id });
      if (error && error.code === "28000") { await loadBooks(); render(); throw new Error("이 PC 등록이 지워져 있습니다. 위의 「🔑 이 PC 등록」 단추에서 다시 등록해 주세요."); }   // 받아 둔 이름도 같이 버린다
      if (error) throw error;
      if (data === "not_found") throw new Error("예약을 찾지 못했습니다. 화면을 새로 고쳐 주세요.");
      if (data !== "ok" && data !== "already") throw new Error("취소됐는지 확인하지 못했습니다. 화면을 새로 고쳐 확인해 주세요.");
      return;
    }
    if (namesHidden || !id || id === "null") throw new Error("이 PC 등록이 끝난 뒤 다시 눌러 주세요. 위의 「🔑 이 PC 등록」 단추에서 합니다.");
    const { error } = await sb.from("bookings").update({ canceled: true }).eq("id", id);
    if (error) throw error.code === "42501" ? new Error("이 PC 등록이 끝난 뒤 다시 눌러 주세요. 위의 「🔑 이 PC 등록」 단추에서 합니다.") : error;   // 권한이 닫혔음
    /* 공개 키 수정은 오류 없이 0줄로 끝날 수 있다(읽기 정책이 없어서) — 정말 빠졌는지 다시 본다 */
    const { data: still, error: e2 } = await sb.from(VIEW).select("slot_date").eq("id", id).limit(1);
    if (e2 || (still && still.length)) throw new Error("취소가 저장되지 않았습니다. 이 PC 등록이 끝난 뒤 다시 눌러 주세요. 위의 「🔑 이 PC 등록」 단추에서 합니다.");
  }
  async function regOpen() {
    if (regNo) { regNo = ""; render(); return; }
    if (!staffOK && !/^[0-9a-f]{64}$/.test(staffKey())) {   // 없거나 예전에 손으로 넣던 값 — 새로 만든다
      const k = hexOf(crypto.getRandomValues(new Uint8Array(32)));
      try { localStorage.setItem(STAFF_LS, k); } catch (e) {}
      if (staffKey() !== k) { alert("이 브라우저가 저장을 막고 있어 등록하지 못했습니다. 시크릿 창이 아닌 보통 창에서 다시 열어 주세요."); return; }
    }
    regNo = hexOf(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(staffKey())));
    if (!useDB || !bookOK) await probe();   // 처음 열 때 장부를 못 읽었던 화면만 처음부터 다시 본다
    await loadAll(); render();
  }
  async function regCopy(btn) {
    try { await navigator.clipboard.writeText(regNo); btn.textContent = "복사했습니다"; }
    catch (e) { const x = host.querySelector("#ocReg"); x.focus(); x.select(); btn.textContent = "Ctrl + C 를 눌러 주세요"; }
  }

  /* ---------- 경보 ---------- */
  /* 신청 화면(source "web…")은 신청한 날 다니는 학년을 저장한다. 12 · 1 · 2월에 들어온 신청은 학부모가 고른 새 학년을 앞에 적는다(원장 2026-12-27 「27년 기준」)
     — 신청한 날로 셈하니 1월 1일이 지나도, 이미 들어온 신청도 학년이 밀리지 않는다. 데스크가 직접 고른 학년은 그대로 */
  function gradeOf(b) {
    const G = ["초6", "중1", "중2", "중3", "고1", "고2", "고3"], g = b.grade || "", i = G.indexOf(g), at = Date.parse(b.created_at || "");
    if (i < 0 || !/^web/.test(b.source || "") || isNaN(at)) return g;
    const d = new Date(at + 9 * 3600e3), m = d.getUTCMonth() + 1;
    if (m > 2 && m < 12) return g;
    const y = (d.getUTCFullYear() + (m === 12 ? 1 : 0)) % 100;
    return y + "년 " + (G[i + 1] || "졸업") + "(지금 " + g + ")";
  }

  function alerts() {
    const t = todayISO(), out = [];

    booksOn(t).forEach(b => out.push({
      lv: "today",
      txt: "<b>" + esc(b.student_name || "이름 미기재") + "</b> 오늘 " + esc(b.slot_time || "") + " 상담" +
           (b.arrive_time && b.arrive_time !== b.slot_time
             ? " · <b>" + esc(b.arrive_time) + " 도착</b>(레벨테스트 " + (b.level_test_min || 0) + "분)" : "") +
           [b.school, gradeOf(b), b.subjects].filter(Boolean).map(x => " · " + esc(x)).join("")
    }));

    byDay(t, "handover").filter(r => !r.done).forEach(r => out.push({
      lv: "warn", txt: "오늘 인수인계: " + esc((r.body || "").slice(0, 60))
    }));
    if (!one(t, "staff")) out.push({ lv: "info", txt: "오늘 근무자가 지정돼 있지 않습니다" });
    return out;
  }

  /* ---------- CSS ---------- */
  function css() {
    if (document.getElementById("opsCalCss")) return;
    const s = document.createElement("style");
    s.id = "opsCalCss";
    s.textContent = `
.oc{--oc-line:var(--line,#e4e9f0);--oc-mut:var(--muted,#5F6B80)}
.oc-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--oc-line)}
.oc-bar .sp{flex:1}
.oc-rule{font-size:11.5px;color:var(--oc-mut);font-weight:700}
.oc-al{padding:0 18px 14px}
.oc-al .a{display:flex;gap:9px;align-items:flex-start;border-radius:10px;padding:9px 12px;margin-top:8px;font-size:13px;line-height:1.5}
.oc-al .a.danger{background:#fef2f2;border:1px solid #f3c9c9;color:#8f1d1d}
.oc-al .a.warn{background:#fffbeb;border:1px solid #f0dcae;color:#7a5b12}
.oc-al .a.info{background:#f3f6fb;border:1px solid #dbe3ee;color:#44506a}
.oc-al .a.today{background:#eef6ff;border:1px solid #cadcf5;color:#17427e}
.oc-al .a b{font-weight:800}
.oc-al .dot{flex:none;width:7px;height:7px;border-radius:50%;margin-top:6px;background:currentColor;opacity:.65}
.oc-wrap{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:0;align-items:start}
.oc-grid{padding:0 10px 12px}
.oc-head{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;padding:8px 8px 4px}
.oc-head div{text-align:center;font-size:11.5px;font-weight:800;color:var(--oc-mut);letter-spacing:.04em}
.oc-head div:first-child{color:#b91c1c}.oc-head div:last-child{color:#1d4ed8}
.oc-days{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;padding:0 8px}
.oc-c{min-height:112px;border:1px solid var(--oc-line);border-radius:10px;background:#fff;padding:6px 7px 5px;
  cursor:pointer;position:relative;overflow:hidden;text-align:left;font:inherit;display:flex;flex-direction:column;align-items:flex-start;width:100%}
.oc-c .oc-tags{display:block;width:100%}
.oc-c:hover{border-color:#c3cede;box-shadow:0 2px 10px -4px rgba(16,24,40,.25)}
.oc-c.off{background:#fafbfd;opacity:.45}
.oc-c.sel{border-color:var(--navy,#1e3a5f);box-shadow:0 0 0 2px rgba(30,58,95,.16)}
.oc-c.today{background:#fdfbf5}
.oc-c.vac{background:#f7f8fa}
.oc-n{font-size:12.5px;font-weight:800;color:#31405a;display:flex;align-items:center;gap:5px}
.oc-c.sun .oc-n{color:#b91c1c}.oc-c.sat .oc-n{color:#1d4ed8}
.oc-c.holi .oc-n{color:#b91c1c}
.oc-hn{font-size:10.5px;font-weight:700;color:#b91c1c;margin-top:1px}
.oc-tag{display:inline-block;font-size:10px;font-weight:800;line-height:1.5;padding:1px 5px;border-radius:5px;margin:2px 2px 0 0;
  max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:top}
.oc-ex{background:#eef2ff;color:#3730a3;border:1px solid #d5dbf7}
.oc-ex{display:inline-flex;align-items:baseline;gap:3px}
.oc-ex .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.oc-ex i{font-style:normal;font-weight:900;opacity:.95;flex:none}
.oc-ex.k-start{background:#dbeafe;color:#1e3a8a;border-color:#93c5fd;border-left:3px solid #2563eb;padding-left:4px}
.oc-ex.k-mid{background:#ffedd5;color:#7c2d12;border-color:#fdba74}
.oc-ex.k-end{background:#fce7f3;color:#831843;border-color:#f9a8d4;border-right:3px solid #db2777;padding-right:4px}
.oc-ex.k-one{background:#eef2ff;color:#3730a3;border-color:#c7d2fe}
.oc-m.ex.k-start{background:#dbeafe;color:#1e3a8a;border-color:#93c5fd}
.oc-m.ex.k-mid{background:#ffedd5;color:#7c2d12;border-color:#fdba74}
.oc-m.ex.k-end{background:#fce7f3;color:#831843;border-color:#f9a8d4}
.oc-m.tmp{background:#fef9c3;color:#713f12;border-color:#fde047}
.oc-kind{display:inline-block;font-size:11px;font-weight:800;padding:1px 7px;border-radius:99px;margin-left:4px;vertical-align:middle}
.oc-kind.k-start{background:#dbeafe;color:#1e40af}.oc-kind.k-mid{background:#ffedd5;color:#9a3412}
.oc-kind.k-end{background:#fce7f3;color:#9d174d}.oc-kind.k-one{background:#eef2ff;color:#3730a3}
.oc-xhd{margin-top:8px;font-weight:700;color:#1f2937}
.oc-xsub{font-size:12px;color:#334155;margin:3px 0 4px}
.oc-xnote{font-size:11.5px;color:#b45309;margin-top:3px}
.oc-xt{border-collapse:collapse;width:100%;font-size:11.5px;margin-top:4px;table-layout:fixed}
.oc-xt th,.oc-xt td{border:1px solid #e5e7eb;padding:3px 4px;text-align:center;vertical-align:top;word-break:keep-all}
.oc-xt th{font-weight:800;background:#f8fafc;color:#334155;line-height:1.15}
.oc-xt th small{display:block;font-weight:600;color:#64748b;font-size:10px}
.oc-xt th.k-start{background:#dbeafe;color:#1e40af}.oc-xt th.k-mid{background:#ffedd5;color:#9a3412}
.oc-xt th.k-end{background:#fce7f3;color:#9d174d}.oc-xt th.k-one{background:#eef2ff;color:#3730a3}
.oc-xt th.on,.oc-xt td.on{outline:2px solid #1e3a5f;outline-offset:-2px;font-weight:800}
.oc-xt td.g{text-align:left;font-weight:800;background:#fbfbfd;white-space:nowrap}
.oc-tm{display:inline-block;font-size:10.5px;font-weight:800;padding:1px 6px;border-radius:6px;background:#fef9c3;color:#713f12;border:1px solid #fde047}
.oc-tm.t-휴강{background:#fee2e2;color:#991b1b;border-color:#fecaca}.oc-tm.t-정규{background:#ecfdf5;color:#065f46;border-color:#a7f3d0}
.oc-tm.t-보류{background:#f1f5f9;color:#475569;border-color:#cbd5e1}
.oc-ac{background:#f1f5f9;color:#334155;border:1px solid #dde5ee}
/* 배지 줄은 칩 아래에 흐르게(static) — 시험 칩이 2개 이상이면 절대배치 배지가 칩 위를 덮었다 (2026-09-19) */
.oc-mk{display:flex;gap:4px;flex-wrap:wrap;margin-top:auto;padding-top:5px;width:100%}
.oc-m{font-size:10px;font-weight:800;padding:1px 5px;border-radius:20px;border:1px solid}
.oc-m.ex{background:#e0e7ff;color:#3730a3;border-color:#c7d2fe}
.oc-m.only-mob{display:none}
.oc-m.staff{background:#ecfdf5;color:#0f766e;border-color:#bfe6dc}
.oc-m.consult{background:#eff6ff;color:#1d4ed8;border-color:#cfe0fb}
.oc-m.book{background:#1d4ed8;color:#fff;border-color:#1d4ed8}
.oc-m.new{background:#fff7ed;color:#9a3412;border-color:#f3d5b5}
.oc-m.new.late{background:#fef2f2;color:#b91c1c;border-color:#f0c9c9}
.oc-m.hand{background:#f5f3ff;color:#6d28d9;border-color:#ddd6fe}
.oc-side{border-left:1px solid var(--oc-line);padding:14px 16px 18px;min-height:420px}
.oc-side h3{margin:0 0 2px;font-size:15px;letter-spacing:-.01em}
.oc-side .sub{font-size:12px;color:var(--oc-mut);margin-bottom:12px}
.oc-sec{border-top:1px solid var(--oc-line);padding:12px 0 2px}
.oc-sec h4{margin:0 0 7px;font-size:12px;font-weight:800;color:#44506a;letter-spacing:.02em;
  display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.oc-in{width:100%;border:1px solid var(--oc-line);border-radius:8px;padding:7px 9px;font:inherit;font-size:13px;background:#fff;color:inherit}
.oc-in:focus{outline:2px solid rgba(30,58,95,.18);border-color:#9fb2cc}
textarea.oc-in{min-height:62px;resize:vertical;line-height:1.5}
.oc-row{display:flex;gap:6px;align-items:center;margin-bottom:6px}
.oc-row .oc-in{flex:1}
.oc-b{border:1px solid var(--oc-line);background:#fff;border-radius:8px;padding:6px 10px;font:inherit;font-size:12.5px;
  font-weight:700;color:#31405a;cursor:pointer;white-space:nowrap}
.oc-b:hover{background:#f7f9fc;border-color:#d3dbe6}
.oc-b.p{background:linear-gradient(180deg,#c2a04a,#a8873c);border-color:#96793f;color:#fff}
.oc-b.p:hover{background:linear-gradient(180deg,#b3963f,#8c6d1f)}
.oc-b.p[disabled]{background:#e7e9ee;border-color:#dcdfe6;color:#98a0ae;cursor:not-allowed}
.oc-b.x{color:#b91c1c;border-color:#f0c9c9;padding:5px 8px}
.oc-slots{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px}
.oc-s{border:1px solid var(--oc-line);background:#fff;border-radius:20px;padding:4px 11px;font:inherit;font-size:12px;
  font-weight:700;color:#55617A;cursor:pointer}
.oc-s.on{background:#1e3a5f;border-color:#1e3a5f;color:#fff}
.oc-s.taken{background:#f3f4f6;border-color:#e0e3e9;color:#9aa2b1;text-decoration:line-through;cursor:not-allowed}
.oc-s.taken::before{content:"✕ ";text-decoration:none;display:inline-block;color:#b91c1c;font-weight:900}
.oc-s[disabled]{cursor:not-allowed}
.oc-chips{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:6px}
.oc-ch{border:1px solid var(--oc-line);background:#fff;border-radius:20px;padding:4px 10px;font:inherit;font-size:12px;
  font-weight:700;color:#55617A;cursor:pointer}
.oc-ch.on{background:#1e3a5f;border-color:#1e3a5f;color:#fff}
.oc-ch small{font-weight:600;opacity:.7;margin-left:3px}
.oc-item{border:1px solid var(--oc-line);border-radius:10px;padding:9px 10px;margin-bottom:7px;background:#fff;font-size:12.5px}
.oc-item.late{border-color:#f0c9c9;background:#fef7f7}
.oc-item.bk{border-color:#cadcf5;background:#f7fbff}
.oc-item .t{font-weight:800;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.oc-item .m{color:var(--oc-mut);margin-top:3px;line-height:1.5}
.oc-badge{font-size:10px;font-weight:800;padding:1px 6px;border-radius:20px;border:1px solid}
.oc-badge.ok{background:#ecfdf5;color:#0f766e;border-color:#bfe6dc}
.oc-badge.no{background:#fef2f2;color:#b91c1c;border-color:#f0c9c9}
.oc-badge.bl{background:#eef6ff;color:#17427e;border-color:#cadcf5}
.oc-note{font-size:11.5px;color:var(--oc-mut);line-height:1.55;margin:8px 0 0}
.oc-err{font-size:12px;color:#b91c1c;font-weight:700;margin:6px 0 0;line-height:1.5}
.oc-warn{margin:0 18px 12px;background:#fffbeb;border:1px solid #f0dcae;color:#7a5b12;border-radius:10px;
  padding:10px 12px;font-size:12.5px;line-height:1.55}
.oc-warn a{color:#7a5b12;font-weight:800}
.oc-legend{display:flex;gap:12px;flex-wrap:wrap;padding:10px 18px 14px;font-size:11.5px;color:var(--oc-mut)}
.oc-legend span{display:inline-flex;align-items:center;gap:5px}
.oc-legend i{width:9px;height:9px;border-radius:3px;display:inline-block;border:1px solid}
.oc-tod{border:1px solid #cadcf5;background:#f7fbff;border-radius:12px;padding:12px 13px;margin-bottom:14px}
.oc-tod h4{margin:0 0 8px;font-size:12.5px;font-weight:800;color:#17427e;letter-spacing:.02em;
  display:flex;align-items:center;gap:6px}
.oc-tod .empty{font-size:12px;color:#5b7095;line-height:1.55}
@media(max-width:1080px){.oc-wrap{grid-template-columns:1fr}.oc-side{border-left:0;border-top:1px solid var(--oc-line)}}
@media(max-width:760px){
  .oc-c{min-height:78px;padding:5px 4px}
  .oc-tag{display:none}                      /* 칩은 좁아서 못 쓴다 — 아래 배지로 대신한다 */
  .oc-mk{position:static;margin-top:4px;gap:3px}
  .oc-m{font-size:9.5px;padding:1px 4px}
  .oc-m.only-mob{display:inline-block}
  .oc-m.no-mob{display:none}
  .oc-hn{font-size:9.5px}
  /* 칩이 안 보이는데 시작/종료 설명만 남으면 '시험이 없다'로 읽힌다 */
  .oc-legend .lg-mark{display:none}
}
@media print{.oc-side,.oc-bar .oc-b,.oc-warn{display:none}.oc-wrap{grid-template-columns:1fr}}
`;
    document.head.appendChild(s);
  }

  /* ---------- 렌더 ---------- */
  function render() {
    drawn = nameState();
    if (!host) return;
    const y = cur.getFullYear(), m = cur.getMonth() + 1;
    const first = new Date(y, m - 1, 1), last = new Date(y, m, 0);
    const lead = first.getDay(), total = last.getDate();
    const t = todayISO(), vac = vacations();

    const al = alerts();
    const alHtml = al.length ? '<div class="oc-al">' + al.map(a =>
      '<div class="a ' + a.lv + '"><span class="dot"></span><span>' + a.txt + '</span></div>').join("") + '</div>' : "";

    let cells = "";
    for (let i = 0; i < lead; i++) cells += '<div class="oc-c off"></div>';
    for (let d = 1; d <= total; d++) {
      const ds = iso(y, m, d), dow = new Date(y, m - 1, d).getDay();
      const hn = holidayOn(ds), ex = examsOn(ds), ac = academicOn(ds);
      const staff = one(ds, "staff");
      const hands = byDay(ds, "handover").filter(r => !r.done);
      const slots = slotsOn(ds), bks = booksOn(ds);
      const isVac = CS() && CS().inVacation(ds, vac);
      const cls = ["oc-c"];
      if (dow === 0) cls.push("sun"); if (dow === 6) cls.push("sat");
      if (hn) cls.push("holi"); if (isVac) cls.push("vac");
      if (ds === t) cls.push("today"); if (ds === sel) cls.push("sel");

      let tags = "";
      ex.slice(0, 2).forEach(e => {
        const one = e.total === 1;
        const cls = " k-" + e.kind;
        const mark = one ? "" : KIND_LABEL[e.kind];
        tags += '<span class="oc-tag oc-ex' + cls + '" title="' +
                esc(e.school + " " + e.grade + " " + e.term + " · " + e.span +
                    (one ? " (하루)" : " · " + KIND_LONG[e.kind] + " " + e.nth + "/" + e.total + "일째")) + '">' +
                '<span class="nm">' +
                esc(e.school + (e.grade && e.grade !== "전체" ? " " + e.grade.replace("학년", "") : "")) +
                '</span>' + (mark ? '<i>' + mark + '</i>' : "") + '</span>';
      });
      const more = ex.length > 2 ? (ex.length - 2) : 0;   // 배지 줄에서 그린다(아래 mk)
      ac.slice(0, 1).forEach(e => {
        tags += '<span class="oc-tag oc-ac" title="' + esc(e.school + " " + e.title) + '">' + esc(e.title) + '</span>';
      });

      let mk = "";
      /* 폰에서는 칩이 숨겨지므로 개수 배지로 대신한다. 안 그러면 시험 주간을 평범한 주로 본다. */
      if (ex.length) mk += '<span class="oc-m ex only-mob k-' + ex[0].kind + '" title="' +
        esc(ex.map(e => e.school + " " + e.grade + " " + e.term + " " + KIND_LONG[e.kind]).join(" / ")) +
        '">시험 ' + ex.length + '</span>';
      const tmp = byDay(ds, "memo");
      if (tmp.length) mk += '<span class="oc-m tmp" title="' + esc(tmp.map(memoLine).join(" / ")) + '">임시 ' + tmp.length + '</span>';
      if (more) mk += '<span class="oc-m ex no-mob" title="' +
        esc(ex.slice(2).map(e => e.school + " " + e.grade + " " + e.term).join(" / ")) +
        '">시험 +' + more + '</span>';
      if (staff && staff.who) mk += '<span class="oc-m staff">' + esc(staff.who) + '</span>';
      if (bks.length) mk += '<span class="oc-m book">상담 ' + bks.length + '</span>';
      else if (slots.length) mk += '<span class="oc-m consult">가능 ' + slots.length + '</span>';
      if (hands.length) mk += '<span class="oc-m hand">인수인계</span>';

      cells += '<button type="button" class="' + cls.join(" ") + '" data-d="' + ds + '">' +
        '<div class="oc-n">' + d + (ds === t ? ' <span style="font-size:9.5px;color:#8c6d1f">오늘</span>' : "") + '</div>' +
        (hn ? '<div class="oc-hn">' + esc(hn) + '</div>' : "") +
        (tags ? '<div class="oc-tags">' + tags + '</div>' : "") + (mk ? '<div class="oc-mk">' + mk + '</div>' : "") +
        '</button>';
    }

    const banners =
      (useDB ? "" :
        '<div class="oc-warn"><b>근무자·인수인계가 이 기기에만 저장되고 있습니다.</b> 다른 사람 화면에는 안 보입니다. ' +
        '<a href="https://supabase.com/dashboard/project/sqogiblaagmmkpwwodgf/sql/new" target="_blank" rel="noopener">Supabase SQL 편집기</a>를 열고 ' +
        '저장소의 <code>supabase_ops_calendar.sql</code> 을 붙여넣어 한 번 실행한 뒤 이 화면을 새로고침하세요.</div>') +
      (bookOK ? "" :
        '<div class="oc-warn"><b>상담 예약이 아직 꺼져 있습니다.</b> 같은 SQL 편집기에서 ' +
        '<code>supabase_consult.sql</code> 도 한 번 실행해야 데스크에서 상담을 잡을 수 있습니다. ' +
        '(그 전까지 시간대는 보이지만 확정 버튼은 눌리지 않습니다.)</div>') +
      (namesLate ?
        '<div class="oc-warn"><b>예약을 다시 읽지 못해 학생 이름을 가렸습니다.</b> 인터넷을 확인하고 날짜를 한 번 누르면 다시 읽습니다. 찬 시각은 마지막으로 읽은 그대로입니다.</div>' : namesHidden ?
        '<div class="oc-warn"><b>상담 예약 학생 이름이 가려져 있습니다.</b> 위의 「🔑 이 PC 등록」을 한 번 하면 이름이 보이고 취소도 됩니다.</div>' : "") +
      (regNo ?
        '<div class="oc-warn"><b>이 PC 의 등록 번호</b> <input id="ocReg" readonly value="' + regNo + '" onfocus="this.select()" style="width:min(520px,100%);font:12px monospace;padding:4px 6px"> ' +
        '<button class="oc-b" data-act="regcopy">복사</button> ' +
        (staffOK ? '등록이 끝난 PC 입니다.' : '복사한 번호를 SYSTEM 인수인계에 붙여 넣어 주세요. 등록이 끝난 뒤 이 화면을 새로 고치면 「이 PC 등록됨 ✓」로 바뀝니다.') + '</div>' : "");

    host.className = "oc";
    host.innerHTML =
      '<div class="oc-bar">' +
        '<div class="mnav"><button data-nav="-1" title="이전 달">‹</button>' +
        '<span class="cur">' + y + '년 ' + m + '월</span>' +
        '<button data-nav="1" title="다음 달">›</button>' +
        '<button class="now" data-nav="0">이번 달</button></div>' +
        '<div class="oc-rule">상담 ' + esc(CS() ? CS().RULE_TEXT : "") + '</div>' +
        '<div class="sp"></div>' +
        '<button class="oc-b" data-act="skey" title="상담 예약 학생 이름 보기 · 데스크 취소">' + (staffOK ? "🔑 이 PC 등록됨 ✓" : staffKey() ? "🔑 이 PC 등록 (기다리는 중)" : "🔑 이 PC 등록") + '</button>' +
        '<button class="oc-b" data-act="vac">방학 기간</button>' +
        '<button class="oc-b" data-act="print">인쇄</button>' +
      '</div>' + banners + alHtml +
      '<div class="oc-wrap">' +
        '<div class="oc-grid">' +
          '<div class="oc-head">' + DOW.map(x => "<div>" + x + "</div>").join("") + '</div>' +
          '<div class="oc-days">' + cells + '</div>' +
          '<div class="oc-legend">' +
            '<span><i style="background:#dbeafe;border-color:#93c5fd"></i>시험 시작일</span>' +
            '<span><i style="background:#ffedd5;border-color:#fdba74"></i>시험 중(일찍 하교)</span>' +
            '<span><i style="background:#fce7f3;border-color:#f9a8d4"></i>시험 종료일</span>' +
            '<span><i style="background:#fef9c3;border-color:#fde047"></i>임시 일정(직보·휴강)</span>' +
            '<span><i style="background:#f1f5f9;border-color:#dde5ee"></i>학사일정</span>' +
            '<span><i style="background:#ecfdf5;border-color:#bfe6dc"></i>근무자</span>' +
            '<span><i style="background:#eff6ff;border-color:#cfe0fb"></i>상담 가능</span>' +
            '<span><i style="background:#1d4ed8;border-color:#1d4ed8"></i>상담 예약됨</span>' +
            '<span><i style="background:#f5f3ff;border-color:#ddd6fe"></i>인수인계</span>' +
          '</div>' +
        '</div>' +
        '<div class="oc-side" id="ocSide"></div>' +
      '</div>';

    host.querySelectorAll("[data-nav]").forEach(b => b.onclick = () => {
      const n = +b.dataset.nav;
      cur = (n === 0) ? new Date() : new Date(cur.getFullYear(), cur.getMonth() + n, 1);
      go();
    });
    host.querySelector('[data-act="print"]').onclick = () => window.print();
    host.querySelector('[data-act="vac"]').onclick = vacDialog;
    host.querySelector('[data-act="skey"]').onclick = regOpen;
    if (regNo) host.querySelector('[data-act="regcopy"]').onclick = (e) => regCopy(e.currentTarget);
    host.querySelectorAll(".oc-c[data-d]").forEach(c => c.onclick = () => {
      sel = c.dataset.d;
      if (form.date !== sel) form = { date: sel, time: "", name: "", school: "", div: "고등", grade: "", phone: "", subs: [] };
      go();
    });

    if (!sel || sel.slice(0, 7) !== iso(y, m, 1).slice(0, 7)) {
      sel = (t.slice(0, 7) === iso(y, m, 1).slice(0, 7)) ? t : iso(y, m, 1);
    }
    side();
    if (going) dim();
  }

  /* 방학 기간 — 월~목 상담(16·22시)은 이 기간에 자동으로 닫힌다 */
  async function vacDialog() {
    const list = rows.filter(r => r.kind === "vacation").sort((a, b) => a.d < b.d ? -1 : 1);
    const curTxt = list.length ? list.map(r => r.d + " ~ " + (r.body || r.d)).join("\n") : "(없음)";
    const v = prompt(
      "방학 기간을 넣으면 그 기간의 월·화·수·목 상담(16:00·22:00)이 자동으로 닫힙니다.\n" +
      "금·토는 방학에도 그대로 엽니다.\n\n" +
      "현재 등록된 방학:\n" + curTxt + "\n\n" +
      "새로 넣으려면  2026-07-20~2026-08-16  형식으로 입력하세요.\n" +
      "전부 지우려면  삭제  라고 입력하세요.", "");
    if (v == null) return;
    const s = v.trim();
    if (!s) return;
    if (s === "삭제") { for (const r of list) await remove(r.id); return render(); }
    const m = s.match(/(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/);
    if (!m) { alert("형식이 맞지 않습니다. 예: 2026-07-20~2026-08-16"); return; }
    if (m[2] < m[1]) { alert("종료일이 시작일보다 빠릅니다."); return; }
    await save({ d: m[1], kind: "vacation", body: m[2] });
    render();
  }

  /* ---------- 오른쪽: 오늘 상담 일정 (선택 날짜와 무관하게 항상 오늘) ---------- */
  function todayPanel() {
    const t = todayISO(), bks = booksOn(t);
    const p = t.split("-").map(Number);
    const dow = DOW[new Date(p[0], p[1] - 1, p[2]).getDay()];
    let inner;
    if (!bookOK) {
      inner = '<div class="empty">예약 표가 아직 준비되지 않아 오늘 상담을 불러올 수 없습니다.</div>';
    } else if (!bks.length) {
      const open = slotsOn(t);
      inner = '<div class="empty">오늘 잡힌 상담이 없습니다.' +
              (open.length ? ' 열려 있는 시간 — <b>' + open.join(" · ") + '</b>' : ' 오늘은 상담을 열지 않는 날입니다.') +
              '</div>';
    } else {
      inner = bks.map(b =>
        '<div class="oc-item bk"><div class="t">' + esc(b.slot_time || "") + ' · ' + esc(b.student_name || "이름 미기재") +
          (b.confirmed ? '<span class="oc-badge bl">확정</span>' : '<span class="oc-badge no">미확정</span>') +
          (b.source === "desk" ? '<span class="oc-badge ok">데스크</span>' : '') + '</div>' +
        '<div class="m">' + [esc(b.school || ""), esc(b.division || ""), esc(gradeOf(b)), esc(b.subjects || "")]
            .filter(Boolean).join(" · ") +
          (b.arrive_time ? '<br><b>' + esc(b.arrive_time) + ' 도착</b>' +
            (b.level_test_min ? ' (레벨테스트 ' + b.level_test_min + '분)' : ' (레벨테스트 없음)') : "") +
        '</div></div>').join("");
    }
    return '<div class="oc-tod"><h4>오늘 상담 일정 <span style="font-weight:600;opacity:.75">' +
           p[1] + '/' + p[2] + ' (' + dow + ')</span>' +
           (bks.length ? '<span class="oc-badge bl">' + bks.length + '건</span>' : '') + '</h4>' + inner + '</div>';
  }

  /* ---------- 오른쪽 상세 ---------- */
  function side() {
    const el = host.querySelector("#ocSide"); if (!el) return;
    const d = sel, t = todayISO();
    const p = d.split("-").map(Number);
    const dow = DOW[new Date(p[0], p[1] - 1, p[2]).getDay()];
    const hn = holidayOn(d), ex = examsOn(d), ac = academicOn(d);
    const staff = one(d, "staff") || { d, kind: "staff", who: "" };
    const hands = byDay(d, "handover");
    const slots = slotsOn(d), bks = booksOn(d), ov = one(d, "consult");
    const vac = vacations(), C = CS();
    if (form.date !== d) form = { date: d, time: "", name: "", school: "", div: "고등", grade: "", phone: "", subs: [] };

    let sch = "";
    if (hn) sch += '<div class="oc-note" style="color:#b91c1c;font-weight:700">' + esc(hn) + ' — 공휴일</div>';
    if (ex.length) sch += '<div class="oc-note"><b>지필평가</b>' + ex.map(e => {
      const head = esc(e.fullSchool + " " + (e.grade === "전체" ? "" : e.grade + " ") + e.term);
      const badge = '<span class="oc-kind k-' + e.kind + '">' + KIND_LONG[e.kind] +
        (e.total > 1 ? ' · ' + e.nth + '/' + e.total + '일째' : '') + '</span>';
      const sub = (e.subjects && e.subjects[p[2]]) ? Object.keys(e.subjects[p[2]]).map(g =>
        '<b>' + esc(g) + '</b> ' + esc(e.subjects[p[2]][g])).join(' · ') : '';
      return '<div class="oc-xhd">' + head + ' ' + badge + '</div>' +
        (sub ? '<div class="oc-xsub">이 날 과목 — ' + sub + '</div>' : '') +
        examTable(e, p[2]) +
        (e.note ? '<div class="oc-xnote">⚠ ' + esc(e.note) + '</div>' : '');
    }).join("") + '</div>';
    const tmp = byDay(d, "memo");
    if (tmp.length) sch += '<div class="oc-note"><b>임시 일정</b> <span style="font-weight:400;color:#64748b">(직전보강·보강·휴강 — 대시보드 「월간 시간표」에서 편집)</span><br>' +
      tmp.map(r => '<span class="oc-tm t-' + esc(memoType(r)) + '">' + esc(memoType(r)) + '</span> ' + esc(memoLine(r))).join("<br>") + '</div>';
    if (ac.length) sch += '<div class="oc-note"><b>학사일정</b> · ' +
      ac.map(e => esc(e.school + " " + e.title)).join(" / ") + '</div>';
    if (C && C.inVacation(d, vac)) sch += '<div class="oc-note"><b>방학 기간</b> — 월~목 상담은 닫힙니다.</div>';
    if (!sch) sch = '<div class="oc-note">이 날짜에 걸린 공휴일·지필평가·학사일정은 없습니다.</div>';

    /* 상담 시간대 — 요일 규칙대로 자동, 예약된 자리는 X */
    let slotHtml;
    const shut = closedSlotsOn(d);
    const shutHtml = shut.length ? '<div class="oc-note">원장 일정과 겹쳐 닫힌 시각 — ' + shut.map(x =>
        '<b>' + esc(x.time) + '</b> (' + esc(x.closedBy.map(e => e.kind + " " + e.start + "~" + e.end).join(", ")) + ')').join(" · ") +
        '<br>예약 페이지에서도 닫혀 있습니다. 직보·행사 시간을 바꾸면(대시보드 「월간 시간표」) 다시 열립니다.</div>' : "";
    if (!slots.length && shut.length) {
      slotHtml = shutHtml;
    } else if (!slots.length) {
      slotHtml = '<div class="oc-note">' +
        (hn ? '공휴일이라 상담을 열지 않습니다.'
            : (C && C.closedByVacation(d, vac)) ? '방학이라 이 요일 상담은 닫혀 있습니다.'
            : '이 요일은 상담을 열지 않습니다.') +
        ' 예외로 열려면 아래 <b>이 날만 열기</b>를 쓰세요.</div>';
    } else {
      slotHtml = '<div class="oc-slots">' + slots.map(s => {
        const b = bookedOn(d, s);
        if (b) return '<button type="button" class="oc-s taken" disabled title="' +
          esc((b.student_name || "예약") + " · " + (b.subjects || "")) + '">' + s + '</button>';
        return '<button type="button" class="oc-s' + (form.time === s ? " on" : "") +
               '" data-pick="' + s + '">' + s + '</button>';
      }).join("") + '</div>' + shutHtml;
    }

    const subs = (C ? C.SUBJECTS : []);
    const tmin = C ? C.testMinutes(form.subs) : 0;
    const arr = (C && form.time) ? C.arriveTime(form.time, form.subs) : null;
    const canBook = !saving && bookOK && form.time && form.name.trim() && form.phone.trim() && form.subs.length;

    el.innerHTML = todayPanel() +
      '<h3>' + p[1] + '월 ' + p[2] + '일 (' + dow + ')' + (d === t ? ' · 오늘' : '') + '</h3>' +
      '<div class="sub">' + d + '</div>' + sch +

      '<div class="oc-sec"><h4>당일 근무자</h4>' +
        '<div class="oc-row"><input class="oc-in" id="ocStaff" placeholder="예: 김실장 / 오후 박조교" value="' + esc(staff.who || "") + '">' +
        '<button class="oc-b p" id="ocStaffSave">저장</button></div></div>' +

      '<div class="oc-sec"><h4>상담 시간대' +
        (ov ? '<span class="oc-badge no">이 날만 예외</span>' : '') + '</h4>' + slotHtml +
        '<div class="oc-row">' +
          '<button class="oc-b" data-open="rule">요일 규칙대로</button>' +
          '<button class="oc-b" data-open="pick">이 날만 열기</button>' +
          '<button class="oc-b" data-open="close">이 날 닫기</button>' +
        '</div>' +
        '<div class="oc-note">' + esc(C ? C.RULE_TEXT : "") +
          '. 예약된 자리는 ✕ 로 잠기고 예약 페이지에서도 신청이 막힙니다.</div>' +
      '</div>' +

      '<div class="oc-sec"><h4>상담 예약' +
        (bks.length ? '<span class="oc-badge bl">' + bks.length + '건</span>' : '') + '</h4>' +
        bks.map(b => '<div class="oc-item bk"><div class="t">' + esc(b.slot_time || "") + ' · ' +
            esc(b.student_name || "이름 미기재") +
            (b.confirmed ? '<span class="oc-badge bl">확정</span>' : '<span class="oc-badge no">미확정</span>') + '</div>' +
          '<div class="m">' + [esc(b.school || ""), esc(b.division || ""), esc(gradeOf(b)), esc(b.subjects || "")]
              .filter(Boolean).join(" · ") +
            (b.arrive_time ? '<br><b>' + esc(b.arrive_time) + ' 도착</b>' +
              (b.level_test_min ? ' (레벨테스트 ' + b.level_test_min + '분)' : ' (레벨테스트 없음)') : "") + '</div>' +
          '<div class="oc-row" style="margin-top:7px;margin-bottom:0">' +
            '<button class="oc-b x" data-bcancel="' + b.id + '">예약 취소</button></div></div>').join("") +

        (slots.length ? (
          '<div class="oc-row"><input class="oc-in" id="bkName" placeholder="학생 이름" value="' + esc(form.name) + '">' +
            '<input class="oc-in" id="bkPhone" placeholder="학부모 연락처" inputmode="numeric" value="' + esc(form.phone) + '" style="max-width:140px"></div>' +
          '<div class="oc-row"><input class="oc-in" id="bkSchool" placeholder="학교 (예: 미사강변고)" value="' + esc(form.school) + '"></div>' +
          '<div class="oc-row">' +
            '<button class="oc-b' + (form.div === "중등" ? " p" : "") + '" data-div="중등">중등</button>' +
            '<button class="oc-b' + (form.div === "고등" ? " p" : "") + '" data-div="고등">고등</button>' +
            '<select class="oc-in" id="bkGrade" style="flex:1">' +
              '<option value="">학년</option>' +
              GRADES[form.div].map(g => '<option value="' + g + '"' + (form.grade === g ? " selected" : "") + '>' + g + '</option>').join("") +
            '</select></div>' +
          '<div class="oc-chips">' + subs.map(x =>
            '<button type="button" class="oc-ch' + (form.subs.indexOf(x.s) >= 0 ? " on" : "") + '" data-sub="' + esc(x.s) + '">' +
            esc(x.s) + '<small>' + (x.test ? (x.min || 30) + "분" : "테스트 없음") + '</small></button>').join("") + '</div>' +
          '<div class="oc-note" style="margin-top:0">' +
            (form.time
              ? '<b>' + esc(form.time) + ' 상담</b> · ' + (tmin ? '<b>' + esc(arr) + ' 도착</b> (레벨테스트 ' + tmin + '분)'
                                                              : '<b>' + esc(form.time) + ' 도착</b> (레벨테스트 없음)')
              : '위에서 상담 시각을 먼저 고르세요.') + '</div>' +
          '<button class="oc-b p" id="bkGo" style="width:100%;margin-top:8px"' + (canBook ? "" : " disabled") + '>' + (saving ? "확정하는 중…" : "상담확정") + '</button>' +
          '<div class="oc-err" id="bkErr" hidden></div>' +
          '<div class="oc-note">상담확정을 누르면 그 자리가 잠깁니다. 학부모님께는 저절로 나가지 않으니 ' +
            '<b>안내 문자를 따로 보내셔야 합니다</b>. 노션 「신규상담」에도 자동으로 올라갑니다.</div>'
        ) : '') +
      '</div>' +

      '<div class="oc-sec"><h4>인수인계</h4>' +
        hands.map(r => '<div class="oc-item"><div class="m" style="margin-top:0;color:inherit;white-space:pre-wrap">' +
          esc(r.body || "") + '</div>' +
          '<div class="oc-row" style="margin-top:7px;margin-bottom:0">' +
          '<button class="oc-b" data-done="' + r.id + '">' + (r.done ? "처리 취소" : "처리 완료") + '</button>' +
          '<button class="oc-b x" data-del="' + r.id + '">삭제</button>' +
          (r.done ? '<span class="oc-badge ok">완료</span>' : "") + '</div></div>').join("") +
        '<textarea class="oc-in" id="hoBody" placeholder="다음 근무자가 알아야 할 것을 적어 주세요"></textarea>' +
        '<button class="oc-b p" id="hoAdd" style="width:100%;margin-top:6px">인수인계 남기기</button>' +
      '</div>';

    bind(el, d, t, slots);
  }

  /* ---------- 이벤트 ---------- */
  function bind(el, d, t, slots) {
    const $ = id => el.querySelector("#" + id);
    const reload = () => render();
    const keep = () => {                                   // 다시 그리기 전에 입력값을 붙든다
      if ($("bkName")) form.name = $("bkName").value;
      if ($("bkPhone")) form.phone = $("bkPhone").value;
      if ($("bkSchool")) form.school = $("bkSchool").value;
      if ($("bkGrade")) form.grade = $("bkGrade").value;
    };

    $("ocStaffSave").onclick = async () => {
      const v = $("ocStaff").value.trim();
      const curRow = one(d, "staff");
      if (!v && curRow) { await remove(curRow.id); return reload(); }
      if (!v) return;
      await save(Object.assign(curRow || { d, kind: "staff" }, { who: v }));
      reload();
    };

    /* 상담 시각 고르기 */
    el.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => {
      keep(); form.time = (form.time === b.dataset.pick) ? "" : b.dataset.pick; side();
    });

    /* 그날만의 예외 */
    el.querySelectorAll("[data-open]").forEach(b => b.onclick = async () => {
      const k = b.dataset.open, ovr = one(d, "consult");
      if (k === "rule") { if (ovr) await remove(ovr.id); return reload(); }
      if (k === "close") { await save(Object.assign(ovr || { d, kind: "consult" }, { slots: "" })); return reload(); }
      const v = prompt("이 날만 열 상담 시각을 쉼표로 적어 주세요. 예: 20:00,21:00,22:00\n" +
                       "(정각 1시간 단위)", slots.join(","));
      if (v == null) return;
      const list = v.split(",").map(s => s.trim()).filter(s => /^\d{1,2}:\d{2}$/.test(s))
                    .map(s => s.length === 4 ? "0" + s : s).sort();
      if (!list.length) { alert("시각을 못 읽었습니다. 예: 20:00,21:00"); return; }
      await save(Object.assign(ovr || { d, kind: "consult" }, { slots: list.join(",") }));
      reload();
    });

    /* 상담 입력 폼 */
    el.querySelectorAll("[data-div]").forEach(b => b.onclick = () => {
      keep(); form.div = b.dataset.div;
      if (GRADES[form.div].indexOf(form.grade) < 0) form.grade = "";
      side();
    });
    el.querySelectorAll("[data-sub]").forEach(b => b.onclick = () => {
      keep();
      const s = b.dataset.sub, i = form.subs.indexOf(s);
      if (i >= 0) form.subs.splice(i, 1); else form.subs.push(s);
      side();
    });
    ["bkName", "bkPhone", "bkSchool"].forEach(id => { if ($(id)) $(id).oninput = keep; });
    if ($("bkGrade")) $("bkGrade").onchange = keep;

    if ($("bkGo")) $("bkGo").onclick = async () => {
      keep();
      const C = CS(), err = $("bkErr");
      const show = m => { const x = host.querySelector("#bkErr") || err; x.hidden = false; x.textContent = m; };   // 기다리는 사이 새로 그렸으면 지금 화면의 칸에
      err.hidden = true;
      const phone = form.phone.replace(/\D/g, "");
      if (phone.length < 10) return show("연락처를 11자리로 확인해 주세요.");
      if (bookedOn(d, form.time)) return show("그 시간은 방금 다른 예약이 잡혔습니다. 새로 고쳐 주세요.");
      const tmin = C.testMinutes(form.subs);
      const rec = {
        slot_date: d, slot_time: form.time,
        arrive_time: C.arriveTime(form.time, form.subs),
        student_name: form.name.trim(), phone: phone,
        school: form.school.trim() || null,
        grade: form.grade || null, division: form.div,
        subjects: form.subs.join(","), level_test_min: tmin,
        source: "desk", confirmed: true, status: "상담확정", synced: false
      };
      $("bkGo").disabled = true; $("bkGo").textContent = "확정하는 중…"; saving = true;
      try {
        await bookInsert(rec); saving = false;
        form = { date: d, time: "", name: "", school: "", div: form.div, grade: "", phone: "", subs: [] };
        await loadAll(); render();
      } catch (e) {
        const go = host.querySelector("#bkGo"); if (go) { go.disabled = false; go.textContent = "상담확정"; }
        show(e.message || "저장하지 못했습니다.");
      } finally { saving = false; }
    };
    el.querySelectorAll("[data-bcancel]").forEach(b => b.onclick = async () => {
      if (!confirm("이 예약을 취소할까요? 그 시간은 다시 열립니다.\n(문자가 이미 나갔다면 따로 연락해 주세요.)")) return;
      try { await bookCancel(b.dataset.bcancel); await loadAll(); render(); }
      catch (e) { alert("취소하지 못했습니다: " + (e.message || e)); }
    });

    $("hoAdd").onclick = async () => {
      const b = $("hoBody").value.trim();
      if (!b) { $("hoBody").focus(); return; }
      await save({ d, kind: "handover", body: b, done: false });
      reload();
    };
    const toggle = (attr, field) => el.querySelectorAll("[data-" + attr + "]").forEach(b => b.onclick = async () => {
      const r = rows.find(x => x.id === b.dataset[attr]); if (!r) return;
      const patch = {}; patch[field] = !r[field];
      await save(Object.assign(r, patch)); reload();
    });
    toggle("done", "done");
    el.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      if (!confirm("이 항목을 지울까요?")) return;
      await remove(b.dataset.del); reload();
    });
  }

  /* ---------- 진입 ---------- */
  async function mount(el) {
    if (!el) return;
    host = el; css();
    if (booted) { if (cur) go(); return; }   // 다른 칸에 갔다 돌아온 것 — 다시 확인하고 그린다
    if (!booted) {
      booted = true;
      host.innerHTML = '<div style="padding:26px 18px;color:#5F6B80;font-size:13px">월간 일정표 불러오는 중…</div>';
      await probe();
      setInterval(recheck, 60000); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") recheck(); }); window.addEventListener("pageshow", e => { if (e.persisted) recheck(); });
      await loadAll();
      cur = new Date(); sel = todayISO(); form.date = sel;
    }
    render();
  }

  /* 밖에 내놓는 값에는 이름 · 학교 · 예약 번호가 늘 없다(등록이 지워진 뒤 다음 확인 전에도). 부를 때마다 새 사본이라 바꿔도 안쪽 목록은 그대로다 */
  window.DaolOpsCal = { mount, reload: async () => { await loadAll(); render(); },
                        get rows() { return rows.map(r => ({ id: r.id, d: r.d, kind: r.kind, done: !!r.done })); },
                        get books() { return books.map(b => ({ slot_date: b.slot_date, slot_time: b.slot_time })); },
                        get useDB() { return useDB; }, get bookOK() { return bookOK; } };
})();
