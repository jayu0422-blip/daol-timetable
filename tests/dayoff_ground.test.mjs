// 휴강 근거(원장 12/26) — node --test tests/dayoff_ground.test.mjs
// 사고 재현: 중등만 쉬는 날인데 고등반까지 휴강 줄이 들어가 복도 화면에 떴다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SRC = read("exam-ops.js"), CASES = JSON.parse(read("tests/dayoff-ground-cases.json"));
const D = "2026-12-26", NEW = "2026-12-28T01:00:00+00:00", OLD = "2026-12-05T06:41:00+00:00";
const QUOTE = "휴강은 중등만 적용되는거야 11일 12일의 경우", GROUND = { who: "한가람 원장님", at: "2026-11-18", quote: QUOTE, sure: true };
const C = [["j1", "26Y 중1 영어", "한가람", "중1"], ["j3", "26Y 중3 영어", "한가람", "중3"], ["h1", "미강고1 국어(토)- 정규", "김바다", "고1"], ["h2", "고2 수학", "임솔", "고2"]]
  .map(([id, course_name, teacher, grade]) => ({ id, course_name, teacher, grade, subject: "" }));
let n = 0;
const row = (who, school, body, at = NEW) => ({ id: `r${++n}`, d: D, kind: "memo", who, school, subjects: null, slots: null, room: null, body: JSON.stringify(body), created_at: at });
const off = (who, school, id, ground, at) => row(who, school, { t: "휴강", memo: "", course_id: id, ...(ground ? { ground } : {}) }, at);
const WRONG = (g, at) => [off("한가람", "중1", "j1", g, at), off("한가람", "중3", "j3", g, at), off("김바다", "미강고1", "h1", g, at), off("임솔", "고2", "h2", g, at)];
async function app(rows, doc = {}, yes = true) {
  const db = { rows: [...rows], wrote: [] };
  const q = { select: () => q, eq: () => q, gte: () => q, lte: () => q, order: async () => ({ data: db.rows, error: null }) };
  const sb = { from: () => ({ ...q, insert: async (x) => { db.wrote.push(x); db.rows.push({ ...x, id: "new", created_at: NEW }); return {}; }, delete: () => ({ eq: async (_k, id) => { db.rows = db.rows.filter((r) => r.id !== id); return {}; } }), update: (x) => ({ eq: async (_k, id) => { db.wrote.push(x); db.rows = db.rows.map((r) => (r.id === id ? { ...r, ...x } : r)); return {}; } }) }) };
  const said = [], window = {}, document = { getElementById: () => ({}), ...doc };
  vm.runInNewContext(SRC, { window, document, console, Date, setTimeout, alert: (x) => said.push(x), confirm: () => yes });
  const X = window.DaolExamOps;
  X.init({ sb, teachers: [], rooms: [], assignDay: () => [], fmt: String, getCourses: () => C });
  X.setView("2026-12"); await X.load();
  return { X, G: window.DaolOffGround, db, said, off: () => [...X.offCourseIds(D, C)].sort() };
}
test("12/5 사고 그대로 → 근거 없으면 아무 반도 휴강이 안 되고, 원문을 붙여도 중등만 쉰다", async () => {
  assert.deepEqual((await app(WRONG(null))).off(), []);
  assert.deepEqual((await app(WRONG(GROUND))).off(), ["j1", "j3"]);
  assert.deepEqual((await app(WRONG(null, OLD))).off(), ["h1", "h2", "j1", "j3"], "옛 줄은 지금처럼");
  assert.deepEqual((await app(WRONG(GROUND, OLD))).off(), ["h1", "h2", "j1", "j3"], "옛 줄은 나중에 근거를 적어도 안 풀린다");
});
test("전체 휴강: 근거 없으면 안 쉬고, 「중등만」이면 고등은 수업", async () => {
  const a = await app([row(null, null, { t: "메모", memo: "전체 휴강" })]);
  assert.deepEqual([a.X.allOffThatDay(D), a.off()], [false, []]);
  const b = await app([row(null, null, { t: "메모", memo: "전체 휴강", ground: GROUND })]);
  assert.deepEqual([b.X.allOffThatDay(D), b.off()], [false, ["j1", "j3"]]);
  const c = await app([row(null, null, { t: "메모", memo: "전체 휴강", ground: { ...GROUND, quote: "성탄절 휴강" } })]);
  assert.equal(c.X.allOffThatDay(D), true);
});
test("저장 함수를 실제로 돌린다: 근거 없으면 한 줄도 안 쓰고, 근거가 있으면 폼에 없는 값까지 남긴다", async () => {
  const click = async (r) => {
    const a = await app([r]); let on;
    a.X.wire({ addEventListener: (_t, f) => { on = f; } });
    const btn = { dataset: { fix: r.id, room: "본관1" } };
    await on({ target: { closest: (q) => (q === "[data-fix]" ? btn : null) } });
    return { wrote: a.db.wrote.map((x) => JSON.parse(x.body)), at: a.db.wrote.map((x) => x.created_at), said: a.said };
  };
  const body = { t: "휴강", memo: "m", course_id: "h2", hideOnTv: "h2" };
  const no = await click(row("황솔", "고2", body, OLD));
  assert.equal(no.wrote.length, 0); assert.match(no.said[0], /근거가 없어요/);
  const G2 = { who: "황솔 선생님", at: "2026-12-19", quote: "고2 휴강입니다" };
  assert.deepEqual((await click(row("황솔", "고2", { ...body, ground: G2 }, OLD))).wrote, [{ ...body, ground: G2 }]);
  assert.equal((await click(row("황솔", "고2", { ...body, ground: GROUND }, OLD))).at[0], undefined, "강의실만 고친 옛 휴강은 만든 때 그대로 → 안 풀린다");
  // 옛 메모 → 전체 휴강은 새 줄로 봐서 「중등만」이 지켜지고, 옛 전체 휴강에 근거만 더 적으면 그대로 다 쉰다
  for (const memo of ["안내", "전체 휴강"]) {
    const old = row(null, null, { t: "메모", memo }, OLD), a = await app([old]);
    await a.X.save({ id: old.id, d: D, t: "메모", memo: "전체 휴강", ground: GROUND });
    const w = a.db.wrote[0];
    if (memo === "안내") {
      assert.ok(Date.now() - Date.parse(w.created_at) < 60_000, "만든 때를 지금으로");
      assert.deepEqual((await app([{ ...old, ...w, created_at: NEW }])).off(), ["j1", "j3"]);   // 12/28 뒤에 고친 것으로 읽어 본다
    } else {
      assert.equal(w.created_at, undefined);
      assert.equal((await app([{ ...old, ...w }])).X.allOffThatDay(D), true);
    }
  }
  const a = await app([]);
  await assert.rejects(a.X.save({ d: D, t: "휴강", who: "한가람", school: "중1" }), /근거가 없어요/);
  // 입력 창을 거치지 않고 저장 함수를 바로 불러도 「중등만」으로 고등반은 못 쉰다
  await assert.rejects(a.X.save({ d: D, t: "휴강", who: "황솔", school: "고2", course_id: "h2", ground: GROUND }), /들은 말에 없는 학년/);
  assert.equal(a.db.wrote.length, 0);
  await a.X.save({ d: D, t: "휴강", who: "한가람", school: "중1", course_id: "j1", ground: GROUND });
  assert.equal(a.db.wrote.length, 1);
  // 옛 메모 줄을 고등반 휴강으로 바꾸는 것도 막는다
  const old = row("황솔", "고2", { t: "메모", memo: "안내" }, OLD), m = await app([old]);
  await assert.rejects(m.X.save({ id: old.id, d: D, t: "휴강", who: "황솔", school: "고2", course_id: "h2", ground: GROUND }), /들은 말에 없는 학년/);
  assert.equal(m.db.wrote.length, 0);
  // 반 번호를 빼고 고치면 옛 반 번호(고2)가 남는다 — 실제로 저장될 값으로 학년을 본다
  const h = row("황솔", "고2", { t: "휴강", memo: "", course_id: "h2", ground: { ...GROUND, quote: "고2 휴강이야" } }), k = await app([h]);
  await assert.rejects(k.X.save({ id: h.id, d: D, t: "휴강", who: "한가람", school: "중1", ground: GROUND }), /들은 말에 없는 학년/);
  assert.equal(k.db.wrote.length, 0);
  // 반을 못 찾으면 학년을 확인할 수 없으니 막는다(반 표기 · 없는 반 번호)
  for (const o of [{ who: "황솔", school: "없는학교고1" }, { who: "없는 사람", school: "고2" }, { who: "황솔", school: "고2", course_id: "zz" }]) await assert.rejects(m.X.save({ d: D, t: "휴강", ground: GROUND, ...o }), /가리키는 반을 못 찾아|들은 말에 없는 학년/);
  assert.equal(m.db.wrote.length, 0);
});
test("「묻는 말이 아니라 정한 말입니다」에 체크하지 않으면 저장되지 않는다", async () => {
  const j1 = { d: D, t: "휴강", who: "한가람", school: "중1", course_id: "j1" };
  for (const quote of [QUOTE, "질문입니다. 오늘 휴강이에요", "오늘 휴강이야"]) {
    const a = await app([]);
    for (const sure of [undefined, false, "true", 1]) {
      await assert.rejects(a.X.save({ ...j1, ground: { ...GROUND, quote, sure } }), /정한 말입니다」에 체크/, `${quote} ${sure}`);
      await assert.rejects(a.X.save({ d: D, t: "메모", memo: "전체 휴강", ground: { ...GROUND, quote, sure } }), /정한 말입니다」에 체크/);
    }
    assert.equal(a.db.wrote.length, 0);
    await a.X.save({ ...j1, ground: { ...GROUND, quote } });
    assert.equal(JSON.parse(a.db.wrote[0].body).ground.sure, true, "확인했다는 표시가 줄에 남는다");
  }
  // 저장된 휴강: 강의실만 고치면 다시 안 묻고, 들은 말 · 날짜 · 반을 고치면 다시 묻는다
  const { sure, ...NOSURE } = GROUND, old = off("한가람", "중1", "j1", NOSURE), b = await app([old]), base = { ...j1, id: old.id };
  await b.X.save({ ...base, room: "본관1", ground: { ...NOSURE, sure: false } });
  assert.deepEqual(JSON.parse(b.db.wrote[0].body).ground, NOSURE);
  for (const x of [{ ground: { ...NOSURE, quote: "중1 휴강이야" } }, { ground: NOSURE, d: "2026-12-27" }, { ground: NOSURE, who: "김바다" }, { ground: NOSURE, course_id: "j3" }]) await assert.rejects(b.X.save({ ...base, ...x }), /정한 말입니다」에 체크/);
  assert.equal(b.db.wrote.length, 1);
  await b.X.save({ ...base, ground: GROUND });
  assert.equal(JSON.parse(b.db.wrote[1].body).ground.sure, true, "나중에 확인하면 표시가 붙는다");
});
test("날짜 뒤 괄호에만 학년이 있어도 그 학년만 — 고등반은 저장되지 않는다", async () => {
  const g = { ...GROUND, quote: "12/25 (현재 중1)만 휴강입니다" }, a = await app([]);
  await assert.rejects(a.X.save({ d: D, t: "휴강", who: "황솔", school: "고2", course_id: "h2", ground: g }), /들은 말에 없는 학년/);
  assert.equal(a.db.wrote.length, 0);
  await a.X.save({ d: D, t: "휴강", who: "한가람", school: "중1", course_id: "j1", ground: g });
  assert.equal(a.db.wrote.length, 1);
});
test("「확인 전」 줄에 나중에 들은 말을 적으면 그때부터 휴강으로 읽힌다", async () => {
  const later = { ...GROUND, at: "2026-12-26" }, made = "2026-12-28T01:00:00+00:00", held = off("한가람", "중1", "j1", null, made);
  const a = await app([held]); assert.deepEqual(a.off(), []);
  await a.X.save({ id: held.id, d: D, t: "휴강", who: "한가람", school: "중1", course_id: "j1", ground: later });
  assert.ok(Math.abs(Date.now() - Date.parse(a.db.wrote[0].created_at)) < 60_000, "만든 때를 지금으로");
  // 12/28 에 만든 줄에 12/29 말씀을 12/29 에 적은 것
  const g = { ...GROUND, at: "2026-12-29" }, day = (at) => app([off("한가람", "중1", "j1", g, at)]);
  assert.deepEqual([(await day(made)).off(), (await day("2026-12-29T03:00:00+00:00")).off()], [[], ["j1"]]);
  // 들은 말을 안 바꾸고 강의실만 고치면 만든 때는 그대로
  const ok = off("한가람", "중1", "j1", GROUND, made), b = await app([ok]);
  await b.X.save({ id: ok.id, d: D, t: "휴강", who: "한가람", school: "중1", course_id: "j1", room: "본관1", ground: GROUND });
  assert.equal(b.db.wrote[0].created_at, undefined);
});
test("휴강 체크를 끄면 한 번 더 묻고, 아니오면 옛 휴강 줄이 그대로 남는다", async () => {
  const old = () => off("한가람", "중1", "j1", null, OLD);
  const no = await app([old()], {}, false); await no.X.setOff(D, C[0], false);
  assert.deepEqual([no.db.rows.length, no.off()], [1, ["j1"]]);
  const yes = await app([old()]); await yes.X.setOff(D, C[0], false);
  assert.deepEqual([yes.db.rows.length, yes.off()], [0, []]);
});
test("강사 달력(input.html): 같은 날 옛 휴강과 새 「중등만」 전체 휴강이 같이 있어도 둘 다 보인다", async () => {
  const src = read("input.html"), cut = src.slice(src.indexOf("let OPS_OFF = null;"), src.indexOf("async function openCal("));
  const a = off("황솔", "고1", "h1", null, OLD), b = row(null, null, { t: "메모", memo: "전체 휴강", ground: GROUND }), held = off("황솔", "고2", "h2", null, NEW);
  for (const data of [[a, b, held], [b, held, a], [held, a, b]]) {
    const q = { select: () => q, eq: () => q, gte: () => q, lte: async () => ({ data }) }, window = {};
    const ctx = vm.createContext({ window, document: {}, console, Date, useSupa: true, TARGET: { y: 2026, m: 12 }, TEACHER: "황솔", sb: { from: () => q } });
    vm.runInContext(SRC, ctx); vm.runInContext(cut, ctx);
    const got = await vm.runInContext(`loadOpsOff().then(() => ["h1", "h2", "j1"].map((id) => !!opsOffFor({ id, grade: { h1: "고1", h2: "고2", j1: "중1" }[id] })["${D}"]))`, ctx);
    assert.deepEqual([...got], [true, false, true]);
  }
});
test("입력 창: 확인 칸은 꺼진 채 열리고, 안 켜면 저장 단추가 막고, 들은 말을 고치면 꺼진다", async () => {
  const on = {}, F = {}, box = { style: {}, className: "", textContent: "" };
  const back = { addEventListener: (t, f) => { on[t] = f; }, remove: () => { back.gone = true; }, querySelector: (s) => { const m = /^\[name="(.+)"\]$/.exec(s); return m ? (F[m[1]] ||= { name: m[1], value: "", checked: false }) : box; } };
  const a = await app([], { createElement: () => back, body: { appendChild: () => {} } }); let open;
  a.X.wire({ addEventListener: (_t, f) => { open = f; } });
  const hit = (sel, el = {}) => ({ target: { closest: (q) => (q === sel ? el : null) } });
  await open(hit("[data-new]", { dataset: { new: D } }));
  const tag = /<input type="checkbox" name="g_sure"[^>]*>묻는 말이 아니라 정한 말입니다/.exec(back.innerHTML);
  assert.ok(tag && !/checked/.test(tag[0]));
  for (const [k, v] of Object.entries({ d: D, t: "휴강", who: "한가람", school: "중1", g_who: GROUND.who, g_at: GROUND.at, g_quote: "질문입니다. 오늘 휴강이에요" })) back.querySelector(`[name="${k}"]`).value = v;
  await on.click(hit("[data-save]"));
  assert.match(a.said.at(-1), /정한 말입니다」에 체크/); assert.equal(a.db.wrote.length, 0);
  F.g_sure.checked = true; on.input({ target: F.g_quote }); assert.equal(F.g_sure.checked, false, "들은 말을 고치면 다시 확인");
  F.g_quote.value = QUOTE; F.g_sure.checked = true; on.input({ target: F.room }); assert.equal(F.g_sure.checked, true);
  await on.click(hit("[data-save]"));
  assert.equal(a.db.wrote.length, 1, a.said.join("\n")); assert.equal(back.gone, true);
});
test("일정 사본(ops.json)에는 들은 말 없이 읽은 학년만 있어도 같은 결과", async () => {
  const slim = WRONG(GROUND).map((r) => { const { created_at, ...x } = r, b = JSON.parse(r.body); delete b.ground; return { ...x, body: JSON.stringify({ ...b, sc: { only: ["중"], not: [] } }) }; });
  assert.deepEqual((await app(slim)).off(), ["j1", "j3"]);
});
test("원문 학년 읽기 · 근거 검사 — SYSTEM 과 같은 사례", async () => {
  const { G } = await app([]);
  for (const [q, inn, out] of CASES.scope) {
    const s = G.groundScope(q);
    for (const g of inn) assert.ok(G.inGroundScope(s, g), `「${q}」 ${g} 안`);
    for (const g of out) assert.ok(!G.inGroundScope(s, g), `「${q}」 ${g} 밖`);
  }
  for (const [g, bad] of CASES.problem) assert.equal(!!G.groundProblem(g), bad, JSON.stringify(g));
});
test("복도 TV 옛 브라우저에서 안 되는 글(?? · ?. · 뒤돌아보기)이 규칙에 없다", () => {
  const rule = SRC.slice(SRC.indexOf("window.DaolOffGround"), SRC.indexOf("window.DaolExamOps"));
  assert.doesNotMatch(rule, /\?\?|\?\.(?!\d)|\(\?<[=!]/);
});
