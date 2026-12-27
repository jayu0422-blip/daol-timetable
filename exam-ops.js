/* 다올105 — 월간 시간표 (요일 기본표 위에 날짜별 직전보강·보강·휴강·설명회를 더한다)
 *
 * 왜 따로 두나: 평소 시간표는 "요일" 단위인데 시험기간은 "날짜" 단위로 움직인다.
 *   (윤슬중3 직보 9/21(월) 14시, 은가람중2 10/3(토) 휴강 …) 날짜별 임시 일정을 요일 시간표 위에
 *   얹어 보면서 강의실이 겹치는지 바로 확인해야 한다.
 *
 * 저장: Supabase ops_calendar, kind = "memo"  (표 구조 변경 없이 쓴다)
 *   d=날짜  who=강사  school=반(학교학년)  subjects=과목  slots="HH:MM-HH:MM"  room=강의실 key
 *   body = JSON {"t":"직보|휴강|정규|보류|메모","memo":"…"}
 *
 * 쓰는 곳:
 *   admin.html 대시보드 맨 아래 「월간 시간표」 — DaolExamOps.mountTable(el)
 *   admin.html 요일별·강의실 탭 배너 + 날짜별 덧입히기 — DaolExamOps.mountDayBanner(el, day), blocksFor(date, roomKey)
 *   ops-cal.js 월간 일정표 — kind=memo 행을 그대로 읽어 "임시 N" 배지·상세에 보여준다
 *
 * 의존(주입): init({ sb, teachers, rooms, assignDay, orderByPref, fmt, onChange })
 */
/* 휴강 근거 (원장 12/26) — 중등만 쉬는 날에 고등반까지 휴강 줄이 들어가 복도 · 앱에 뜬 일을 막는다.
 * 휴강 줄 body.ground = {who 누가, at 언제, quote 들은 말}. 없으면 「확인 전」이라 휴강으로 안 읽고, 들은 말에 적힌 학년 밖의 반에는 안 걸린다.
 * 아래 규칙은 학원 SYSTEM src/lib/timetable/hallway.ts 에서 옮긴 것 — 따로 고치지 말고 SYSTEM 을 고친 뒤 다시 옮긴다(test_dayoff_ground.mjs). */
window.DaolOffGround = (function () {
  const clean = s => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  function isIsoDate(d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; const x = new Date(d + "T00:00:00Z"); return !isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d; }
  const GROUND_FROM = "2026-12-28T00:00:00+09:00";
  const SCHOOL = "미사강변|미강|미사|윤슬|신평|은가람|하남|풍산|청아|세마|남한|신장|예비";
  const NUMS = "[1-6](?:\\s?[,·/&~-]\\s?[1-6](?![0-9월일시:/.명분회개번강주차교째층호]))*";
  const PRE = `(^|[^가-힣〈]|${SCHOOL})`;   // 이미 찍은 〈고1〉 표시는 다시 읽지 않는다
  function gradeNums(s )           {
    const out = [];
    s.split(/[,·/&]/).forEach((part) => {
      const n = (part.match(/[1-6]/g) || []).map(Number);
      if (n.length === 2) for (let i = Math.min(n[0], n[1]); i <= Math.max(n[0], n[1]); i++) out.push(i); else n.forEach((x) => out.push(x));
   });
    return out;
  }
  const RANGE = new RegExp(`(?:${SCHOOL})?([초중고])(?:등학교|학교|등)?\\s?([1-6])\\s?(?:학년)?\\s?(?:~|-|–|〜|∼|부터|에서)\\s?(?:${SCHOOL})?([초중고])(?:등학교|학교|등)?\\s?([1-6])(?![0-9일월시명분회개번강주차교째층호])(?:\\s?학년)?`, "g");
  function gradeRange(_m , a , x , b , y )         {
    const all = "초1초2초3초4초5초6중1중2중3고1고2고3".match(/../g) , i = all.indexOf(a + x), j = all.indexOf(b + y);
    return i < 0 || j < 0 ? _m : all.slice(Math.min(i, j), Math.max(i, j) + 1).map((g) => `〈${g}〉`).join("");
  }
  function markGrades(quote )         {
    const mark = (lv , nums ) => gradeNums(nums).map((n) => `〈${lv[0]}${n}〉`).join("");
    return String(quote || "").normalize("NFC").replace(/\(\s?(?:현재|현|예비)\s?(?=[초중고]\s?[1-6]\s?(?:은|는)?\s?\))/g, "(※ ").replace(RANGE, gradeRange).replace(/(수업|클리닉|정규)(?:을|를|은|는|이|가|도)?\s?진행(?:을|은|도)?\s?(?=하지|하진|안\s?[하해합한함]|못\s?[하해합한함])/g, "$1 ").replace(/([1-6])(?=[초중고]\s?[1-6])/g, "$1 ")
      .replace(/초\s?[·,/]?\s?중\s?[·,/]?\s?고(?:등)?(?:학생|학교|부|생)?(?![1-6])/g, "〈초〉〈중〉〈고〉")
      .replace(/초\s?[·,/]?\s?중등(?:학생|부)?/g, "〈초〉〈중〉")
      .replace(/중\s?[·,/]?\s?고등(?:학생|학교|부)?(?!\s?[1-6]\s?학년)/g, "〈중〉〈고〉")
      .replace(/(^|[^가-힣])중\s?[·,/]?\s?고(?=$|[^가-힣1-6]|생|부|은|는|만|도|모두|전체)(?:생|부)?/g, "$1〈중〉〈고〉")
      .replace(new RegExp(`(초등|중등|고등|고교|중학)(?:학교|교|학생|부|생)?\\s*(?![1-6]\\s?[/.:]\\s?[0-9]+(?!\\s*학년|[0-9]))(${NUMS})(?:\\s*학년|(?![0-9월일시명분회개번강주차교째층호반학]|\\s?[:/.]\\s?[0-9]|\\s학년|[\\s,·~&-]*[0-9,·~&\\s-]*[월일]))`, "g"), (_m, lv , n ) => mark(lv, n))
      .replace(new RegExp(`${PRE}([초중고])\\s?(${NUMS})(?![0-9월일시명분회개번강주차교째층호]|[:/.]\\s?[0-9])(?:\\s?학년)?`, "g"), (_m, pre , lv , n ) => (new RegExp(`^(?:${SCHOOL})$`).test(pre) ? "" : pre) + mark(lv, n))
      .replace(/(초등|중등|고등|고교|중학|초딩|중딩|고딩)(?:학생|학교|교|부|생)?/g, (_m, lv ) => `〈${lv[0]}〉`)
      .replace(new RegExp(`(?:${SCHOOL})([초중고])(?=$|[^가-힣]|은|는|이|가|만|도|의|을|를|랑|과|와|생|학생|전체|모두)`, "g"), (_m, lv ) => `〈${lv}〉`)
      .replace(/(〉\s?)\(※ 〈[초중고][1-6]〉\s?(?:은|는)?\s?\)/g, "$1").replace(/※ /g, "");   // 「미강고3(현 고2)」는 앞 학년만. 앞에 학년이 없으면(「12/25 (현재 중1)」) 괄호 안 학년을 그대로 읽는다
  }
  const OTHER = "나머지|그\\s?외|그\\s?밖|이외|(?:다른|딴)\\s?(?:반|학년|학생|애)";   // 앞 학년 이야기가 여기서 끝난다
  const NO = "않|안(?!내|\\s?(?:오|와|가|나|옵|온|간))\\s?[가-힣]|못\\s?[가-힣]|말고|말아|말자|말라|마세|마요|마라|없";
  const BACK = "아니|아닌|아닙|아님|아녀|아냐|취소|철회|번복|해제";
  const REST = "휴강|휴원|폐강|쉬|쉰|쉴|쉽|쉼";
  const JI = "(?:하|되|시|키)*(?:지|진|질)(?:는|도|를)?(?:\\s+|(?=마|말|맙|않|안|못|아))[가-힣]";   // 「~하지 마 · 말 것 · 맙시다 · 않아요」 — 뒤에 무슨 말이 와도 뒤집힌 말
  function markRest(q )         {
    return q
      .replace(/(?:수업|등원|클리닉|정규)(?:을|를|은|는|이|가|도)?\s*(?:안|못)\s?(?!내|오|와|가|나|옵|온|간|하|해|합|함|한|할|했|열|엽|있|진행|쉬|쉰|쉽|쉴|취소)[가-힣]+/g, "ⓞ")   // 「수업 안 빠집니다 · 안 미룹니다」는 수업하는 말
      .replace(new RegExp(`(?:수업|등원|클리닉|정규)(?:을|를|은|는|이|가|도)?\\s*(?:(?:안|못)\\s?(?:쉬|쉰|쉽|쉴|취소)|(?:취소|쉬기)(?:는|은|가|도|를)?\\s?(?:${NO}))[가-힣]*`, "g"), "ⓞ")   // 「수업 안 쉬어요 · 취소안합니다」
      .replace(new RegExp(`(?:수업|등원|클리닉|정규)(?:을|를|은|는|이|가|도)?\\s*(?:취소|없|쉬|안\\s?(?:하|쉬)|하지\\s?않)(?:(?!${OTHER}|등원|오지|나오지)[^.,!?。\\n〈ⓧⓞ])*?(?:(?:지|진|질)(?:는|도|를)?\\s*(?:${NO}|마|맙|아니|금)|\\s?(?:금지|불가|반대|보류|안\\s?[돼되됩])|취소\\s?(?:는|은|가|도|를)?\\s?(?:${NO})|\\s(?:안\\s?[하해합한함]|못\\s?[하해합한함]|않|말고|없)|${BACK}(?!해|합|하세|함|한다|됐|되었))[가-힣]*`, "g"), "ⓞ")
      .replace(new RegExp(`(?:수업|등원|클리닉|정규)(?:하지|하진)?(?:을|를|은|는|이|가|도)?\\s*(?:하지|하진)?\\s*(?:${NO}|취소|쉬(?!지|는\\s?(?:학년|건|것|반|날|애|학생|대상))|쉰|쉴|쉽|쉼)[가-힣]*`, "g"), "ⓧ")
      .replace(new RegExp(`(?:수업|등원|클리닉)${JI}[가-힣]*`, "g"), "ⓧ")
      .replace(new RegExp(`(?:${REST})${JI}[가-힣]*`, "g"), "ⓞ")
      .replace(new RegExp(`(?:안|못)\\s*(?:${REST})[가-힣]*`, "g"), "ⓞ")
      .replace(new RegExp(`(?:${REST})(?:(?!${OTHER})[^.,!?。\\n〈ⓧⓞ])*?(?:${NO}|${BACK}|제외|빼|빠지|빠져|[xX×✕])[가-힣]*`, "g"), "ⓞ")
      .replace(new RegExp(REST, "g"), "ⓧ")
      .replace(/빼고|빼|제외|말고|그대로|평소대로|정상|등원|수업을?\s*(?:해|한다|한대|하(?!루)|합|함|있|진행|받|[,.]|$)/g, "ⓞ")
      .replace(new RegExp(BACK, "g"), "ⓡ").replace(new RegExp(NO, "g"), "ⓠ");
  }
  function unclear(tail )          {
    return /[^\s\d,·/&~():.\-]/.test(tail.replace(/의\s?경우(?:에는|엔|는)?|국어|영어|수학|과학|오전|오후|저녁|요일|하고|이고|그리고|이랑|학년|학생|전체|모두|전부|까지|[월화수목금토일반시분부들은는도만에및]/g, ""));
  }
  const saysOff = (quote ) => markRest(markGrades(clean(quote))).indexOf("ⓧ") >= 0;
  function groundScope(quote )              {
    const q = markRest(markGrades(clean(quote))), all = [], only = [], not = [];
    const re = /〈[초중고][1-6]?〉(?:\s*(?:[,·/&]|와|과|하고|이랑|랑)?\s*〈[초중고][1-6]?〉)*/g;
    let m;
    while ((m = re.exec(q))) {
      const keys = (m[0].match(/[초중고][1-6]?(?=〉)/g) || []);
      const head = q.slice(0, m.index), tail = q.slice(m.index + m[0].length).split(new RegExp(`〈|[!?。\\n]|${OTHER}`))[0]
        .replace(/ⓧ[^〈.,!?。\nⓧⓞⓠⓡ]{0,10}(?:은|는|건)\s*$/, "");   // 「나머지는 정상 수업」은 이 학년 이야기가 아니다
      const first = (/[ⓧⓞⓠⓡ]/.exec(tail) || [""])[0];   // 학년 뒤에 먼저 나온 말. 모를 말이면 쉬지 않는 쪽으로 둔다
      const just = /^(?:들|부|반|학년|학생|생|애|아이)*\s*만(?![가-힣]{2})/.test(tail);
      const into = /^(?:들|부|반|학년|학생|생|애|아이)*\s*(?:에게|한테|에)?\s*(?:만|한정|뿐|까지만|입니다|이에요|이야)(?!\s*[ⓞⓠ])/.test(tail) && /ⓧ[^〈.,!?。\nⓞⓠⓡ]{0,10}(?:은|는|건)\s*$/.test(head) ? only : (first && first !== "ⓧ") || (!first && unclear(tail)) || (just && /(?:수업|ⓞ(?:은|을|이))(?:은|을|이)?\s*$/.test(head)) ? not : just ? only : all;
      keys.forEach((k) => { if (into.indexOf(k) < 0) into.push(k); });
   }
    return { only: only.length ? only : all.length ? all : null, not };
  }
  const gradesInName = (s ) => (markGrades(String(s == null ? "" : s).replace(/\s+/g, " ").replace(/ ?~ ?/g, "~").replace(/ ?[\/,·&] ?/g, "·").replace(/·(?=[초중고]|[^1-6])/g, " "))
    .replace(/(^|[^가-힣〈])([초중고])(?=$|\s*[^가-힣1-6\s]|\s+[가-힣]|국어|영어|수학|과학|부)/g, "$1〈$2〉").match(/[초중고][1-6]?(?=〉)/g) || []).join(" ");
  const HALF = /〈[초중고]〉\s?[1-6](?![0-9월일시명분회개번강주차교째층호]|\s?[/:.]\s?[0-9]|[\s,·~&]*[0-9,·~&\s]*[월일])|(?:^|[^가-힣〈])[초중고](?:은|는|만|도)(?![가-힣])|(?:^|[^가-힣〈\s]\s*)[초중고]\s*(?:휴강|휴원|폐강|쉬|쉰|쉽|쉼|수업)|[1-6]\s?학년|〈[초중고]〉\s?[1-3]\s?[/.]\s?[1-3](?![0-9])|〉\s?(?:부터|에서|~|-)\s?[1-6](?![0-9월일시명분회개번강주차교째층호])/;
  const JOIN = /(?:그리|빼|말|하|이|쉬|있|없|않|다|라|자|되|오|가|두|놓|치|시키|옮기|넘기)고$|^(?:이번|다음|매|금)?주중$|(?:수업|시험|고사|여행|공사|출장|방학|기간|오전|오후|입원|치료|휴가|진행|회의|행사|연휴|학기)중$/;
  function oddSchool(quote )          {
    const q = markGrades(quote).replace(/〈[^〉]*〉/g, " ").replace(/(^|[^가-힣])(?:월\s?)?(?:중간|기말|모의|배치|진단|수능\s?모의)고사/g, "$1 ");
    return (q.match(/[가-힣]{2,}?[중고]/g) || [])   // 뒤에 무슨 글이 붙어도(「강일중에 한해」 「강일중생」 「강일중국어」) 학교로 본다
     .some((w) => !JOIN.test(w));
  }
  const gradeDoubt = (quote ) => /[중고][1-6](?![0-9월일시명분회개번강주차교째층호])/.test(markGrades(quote).replace(/〈[^〉]*〉/g, "")) || HALF.test(markGrades(quote)) || oddSchool(quote);
  function inGroundScope(s , grade )          {
    if (!s) return true;
    const gs = String(grade == null ? "" : grade).match(/[초중고][1-6]?/g) || [];
    const hit = (keys , g ) => keys.some((k) => g === k || (k.length === 1 && g[0] === k));
    if (gs.some((g) => hit(s.not, g) || (g.length === 1 && s.not.some((k) => k[0] === g)))) return false;   // 「고1 빼고」인데 「고등」 전체 반이면 고1 이 섞인 것
    return !s.only || (gs.length > 0 && gs.every((g) => hit(s.only , g)));
  }
  const scopeText = (s ) =>
    [s.only ? s.only.map((k) => (k.length === 1 ? `${k}등` : k)).join(" · ") : "", s.not.length ? `${s.not.map((k) => (k.length === 1 ? `${k}등` : k)).join(" · ")} 빼고` : ""].filter(Boolean).join(", ");
  const UNSURE = /[?？]|[가-힣](?:으면|하면|되면|오면|이면|다면|라면)(?:$|[\s.,])|몇|며칠|얼마|얼만|언제|어느|어떤|어떠|어떻|어때|어디|어딜|어찌|어째|누가|누구|누굴|무슨|무엇|무얼|웬|혹시|설마|정말|진짜|왜|뭐|뭘|뭔|뭣|뭡|(?:^|[^가-힣])(?:머(?!리|무|물)|멀(?!리)|누(?!적|나|락))|나요|냐|[가-힣](?:가요|려나|런지|른지)|[시쉬되있맞하](?:나|려나)(?:$|[\s.,])|[신은](?:가|지)(?:요|$|[\s.,])|(?:^|[^니])까(?:요|$|[\s.,])|(?:인|는|한|된|건|은|던)가(?:요|$|[\s.,])|(?:할|쉴|일|될|을|줄)까(?!지)|(?:하|쉬|되|있|맞|이)(?:나요|냐|니\s*$|려나)|[맞거인하쉬]\s?(?:죠|지요)|(?:인|는|할|쉴|될|을|일|건|던|한|된)지(?:\s|도|는|를|요|$|[.,])|확인\s?(?:해|부탁|좀|필요|바랍|요청|중)|궁금|문의|물어|모르|글쎄|어때|어떨|어떤가|싶|수도\s?(?:있|$)|수도$|라던데|하던데|[습합입됩쉽갑십집옵킵칩깁]니까|나\s*$|여부|아마|혹시|미정|(?:인|일|할|쉴|될)\s?(?:것|거|듯)\s?같|고민|검토|맞(?![추춰])|확실|설마|정말|진짜|그렇(?:죠|지)|그래요?\s*$/;
  const GIVE = "(?:줘요?|주세요|주십시오|주시기\\s?바랍니다|줄\\s?것)", BE = "(?:입니다|이에요|예요|이야|야|이다|이요|요|임|이십니다)";
  const DO = `(?:합니다|해요|해|한다|함|하자|합시다|하세요|하십시오|하십니다|할게요|하겠습니다|할\\s?(?:거야|거예요|겁니다)|할\\s?예정${BE}?|했습니다|했어요|했음|하기로\\s?(?:했어요|했습니다|했어|했음|함|하자)|해\\s?${GIVE}|부탁(?:드립니다|드려요|해요|합니다)?)`;
  const VERB = `(?:처리|진행|변경|세팅|반영|공지|안내|전달|표시|적용|확정|결정|정리|등록)\\s?${DO}?`, PUT = `(?:바꿔|넣어|잡아|올려|돌려)\\s?${GIVE}`;
  const TELL = `(?:안내\\s?|공지\\s?)?(?:문자|글|알림)?\\s?(?:보내|올려|돌려|알려|전해|말해)(?:\\s?${GIVE}|요|세요)?`;
  const CLEAR = new RegExp(`^(?:${[
    "", "것", GIVE, "확인했(?:어요|습니다)", BE, DO, VERB, PUT, TELL, `예정${BE}?`, "부탁(?:드립니다|드려요|해요|합니다)?",
    "인\\s?(?:거야|거예요|겁니다|것입니다)", `(?:이|하는|인)?\\s?(?:으로|걸로|것으로)\\s?(?:${DO}|${VERB}|${PUT}|가자|갑시다|갑니다)`,
    `니다|어요|어|다|자|세요|십시오|겠습니다|거야|거예요|겁니다|는\\s?날${BE}?|기로\\s?${DO}|게\\s?해\\s?${GIVE}|어야\\s?(?:해|해요|합니다)|는\\s?(?:걸로|것으로)\\s?${DO}`,
    `이?라고\\s?(?:${TELL}|${VERB})`, "이?라(?:서)?(?:\\s?(?:등원|안\\s?와|안\\s?나와|오지|수업|보강)[^.!]*)?",
    "(?:이|하)?(?:고(?!\\s?(?:싶|나서|들|요))|며(?!\\s?(?:물|묻|문의|걱정)))(?:\\s[^.!]*)?", `(?:이|하)?니까?\\s(?:그렇게\\s?)?${TELL}`,
  ].join("|")})(?:\\s(?:확인했(?:어요|습니다)|감사합니다|참고\\s?(?:바랍니다|해\\s?주세요)))?$`);
  const TOPIC = /^(?:하는|되는|는|인)?\s?(?:대상|학년|반|날|건|것|학생|애들)?\s?(?:은|는|이)?$/;   // 「휴강은 중등만 …」 「쉬는 학년은 …」 — 뒤 학년 말로 판단한다
  const ONLY = new RegExp(`^(?:들|부|반|학년|학생|생)*\\s?(?:에게|한테|에|까지)?\\s?(?:만|뿐|한정)?\\s?(?:이고|이며|${BE}|(?:해당|적용)(?:되는\\s?(?:거야|거예요|겁니다)|됩니다|돼요?|되고|하고|이고|이야|입니다|${DO})?|전체|모두|전부)?(?:\\s다)?$`);
  const LAST = /(?:니다|어요|아요|해요|없어|안\s?해|않아|않음|한다|없다|않는다|함|없음|없이|고|으니|줘|줘요|주세요|줄\s?것|마|마요|마세요|말\s?것|말고|말아|말자|맙시다|취소|취소해|쉬어|쉼|쉬자|쉰다)$/;   // 「수업 없습니다」 「등원하지 마세요」 끝말
  const FIRM = /니다|줘|주세요|주십시오|[할말줄] ?것|하자|쉬자|한다|쉰다|않는다|없다|이다|마세요|하세요|부탁|바랍니다|(?:함|음)(?:$|[\s,])/;
  const KNOWN = new RegExp(`^(?:${[
    "국어|영어|수학|과학|사회|국영|영수|통합과학|공통수학|대수|미적분|물리학?|화학|생명과학?|지구과학?|문법|독해|어휘|정규|특강|클리닉|보강|직보|직전보강|과목|수업|등원|휴강|휴원|폐강|정상|평소|그대로|하던|대로|평소대로",
    "오늘|내일|모레|글피|어제|이번|다음|다다음|지난|주말?|달|월말|월초|연말|연초|하루|이틀|사흘|당일|그날|날|날짜|아침|오전|오후|저녁|밤|낮|새벽|시간|요일|[월화수목금토일](?:요일|욜)?|[월화수목금토일]{2,7}|매주|매일|월|일|시|분|주일?|주간|년|교시|뒤|후|전|앞|동안|사이|중",
    "초|중|고|초등|중등|고등|중등부|고등부|초등부|학년|학생|학생들|부|생|반|반들|합반|전체|전부|모두|모든|다|나머지|그|외|그외|밖|다른|딴|이외|각|양|둘|셋|애들?|아이들?|재원생|예비|학교|학원|미사강변|미강|미사|윤슬|신평|은가람|하남|풍산|청아|세마|남한|신장",
    "성탄절|크리스마스|신정|설|설날|구정|추석|연휴|공휴일|대체공휴일|휴일|명절|삼일절|현충일|광복절|개천절|한글날|어린이날|부처님|오신|선거일|투표일|중간고사|기말고사|중간|기말|고사|시험|모의고사|수능|방학|예비소집|배정|끝나고|끝나서|수련회|수학여행|체험학습|소풍|졸업식|입학식|개학|행사|설명회|폭설|눈|비|태풍|한파|독감|코로나|사정|개인|건강|때문|명|명만|와서|안|못",
    "경우|대상|(?:해당|적용)(?:되는\\s?(?:거야|거예요|거)|되지|돼요?|됩니다|되고|하고)?|한정|뿐|것|거야|거예요|건|진행|진행할|예정이야|그리고|및|또|또는|같이|함께|관련|안내|문자|공지|알림|확인|예정|기준|부터|까지|만|도|은|는|이|가|을|를|에|의|와|과|랑|하고|이고|이라|라|이며|이나|로|으로|보내|보내요|올려|알려|전해|말해|나와요|와요|나오고|해요|합니다|하고|되고|돼요?|돼|됩니다|되지|하는|되는|있어요?|있고|변경|없음|빼고|빼|제외|평일|고요|구요",
  ].join("|")})(?:들)?(?:은|는|이|가|을|를|에|의|와|과|랑|이랑|도|만|만은|하고|이고|이라|라|이며|로|으로|까지|까지만|부터|에서|에게|한테|에만|에는|엔|이나|나|뿐이고|한정이고|만이고|들|부|야|요|이요|이야|예요|이에요|입니다|때문에)?$`);
  const NAME = /^[김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노하민][가-힣]{2}(?:t|T|쌤|샘|선생님|원장님)?(?:은|는|이|가|의)?$/;
  function strange(quote )          {
    return markGrades(quote).split(/[.!。\n;]/).some((s) => {
      const read = markRest(s), at = read.indexOf("ⓧ");
      if (at < 0) return false;
      const last = s.split(new RegExp(`(?=${REST}|수업|등원|클리닉)`)).pop() .split(/[,:~/]| - /)[0];   // 분명한 끝말은 마지막 쉰다는 말에 붙어 있어야 한다(「확인 부탁드립니다 오늘 휴강이에요」는 묻는 말)
      if (FIRM.test(last.replace(/안녕하세요|(?:요|어|해)\s(?:알려|말해|전해)\s?(?:줘|주세요)/g, ""))) return false;
      if (/안녕/.test(s)) return true;
      if (!/〈/.test(read) && /ⓞ/.test(read) && !new RegExp(OTHER).test(s)) return true;   // 「수업 있어요 휴강이에요」 — 어느 쪽인지 모른다
      return read.replace(/〈[^〉]*〉|ⓧ(?:는 ?날)?(?:하?기로\s?(?:했어요|했어|했음)|이에요|예요|이야|야|이요|요|해요|해|어요|어|이라(?:서)?|이라고|이고|이며|이니까?|니까?|하고|고|인\s?(?:거야|거예요)|는|하는|인|에서|에)?|[ⓞⓠⓡ][가-힣]*/g, " ").replace(/[^가-힣A-Za-z]+/g, " ").replace(/(^| )([가-힣]{2,4}) ?(?:선생님|쌤|샘)(?:은|는|이|가|의)?(?= |$)/g, (all, _s, who) => (KNOWN.test(who) ? all : " ")).trim().split(" ")
        .some((w) => w !== "" && !KNOWN.test(w) && !NAME.test(w));
   });
  }
  function clearSay(quote )          {
    const day = markGrades(quote).replace(/\d{1,2}\s?[/월]\s?\d{1,2}\s?일?|\d{1,2}\s?일/g, " ").replace(/\s?의\s?경우/g, " ").replace(/\s+/g, " ");
    const none = new RegExp(`(?:수업|등원|클리닉|정규)(?:을|를|은|는|이|가|도)?\\s*(?:(?:하지|하진)\\s*)?(?:${NO}|취소|쉬(?!지|는)|쉰|쉴|쉽|쉼)[가-힣]*(?:\\s?${GIVE}|\\s?것)?`, "g");
    let m;
    while ((m = none.exec(day))) if (/(?:취소|쉬|없|않).*(?:지|금지|불가|보류)/.test(m[0]) || (!LAST.test(m[0]) && !new RegExp(`${DO}$`).test(m[0]))) return false;
    const cut = new RegExp(`[.!,。;:~/〈ⓧⓞⓠⓡ]|${OTHER}`), q = markRest(day).replace(/(?:〈[초중고][1-6]?〉(?:\s*(?:[,·/&]|와|과|하고|이랑|랑)?\s*)?)+/g, "〈");
    return q.split("ⓧ").slice(1).every((rest, i, all) => {
      if (/^\s*ⓠ/.test(rest)) return false;   // 쉰다는 말 바로 뒤에 「않 · 없 · 못」 — 뒤집힌 말일 수 있다
      const at = rest.search(cut), tail = (at < 0 ? rest : rest.slice(0, at)).trim();
      if (at >= 0 && (rest[at] === "〈" || rest[at] === ":") && TOPIC.test(tail) && tail) {
        const after = rest.slice(at + 1), end = after.search(cut);
        return ONLY.test((end < 0 ? after : after.slice(0, end)).trim());
   }
      if (at >= 0 && rest[at] === "ⓠ" && /^(?:학원에 )?(?:나)?오지$/.test(tail) && /^ⓠ(?:요|아 ?주세요)?\s*$/.test(rest.slice(at))) return true;   // 「수업 없으니 오지 마세요」
      const noun = /^(?:는|하는|인)\s?(?:날|(?:거|것)(?=.))\s?/.exec(tail);   // 「쉬는 날이고 …」 「쉬는 거야」
      return CLEAR.test(tail) || (!!noun && CLEAR.test(tail.slice(noun[0].length))) || (i < all.length - 1 && /^(?:이|하)?니까?$/.test(tail));   // 「휴강이니 등원하지 마세요」 — 쉰다는 말이 또 이어질 때만(「휴강하니」는 묻는 말)
   });
  }
  function groundProblem(g , today = "")         {
    const x = (g || {});
    const who = clean(typeof x.who === "string" ? x.who : ""), at = clean(typeof x.at === "string" ? x.at : ""), quote = clean(typeof x.quote === "string" ? x.quote : "").normalize("NFC");
    if (!who && !at && !quote) return "휴강 근거가 없어요 — 누가 · 언제 · 어떤 말을 했는지 적어 주세요";
    if (who.length < 2 || who.length > 20 || /claude|클로드|총괄|보조|시스템|system|자동|\bai\b/i.test(who)) return "누가 말했는지 사람 이름을 적어 주세요";
    if (!isIsoDate(at) || (today && at > today)) return "언제 말했는지 날짜를 맞게 적어 주세요";
    if (quote.length < 4 || quote.length > 300 || !/[가-힣]/.test(quote)) return "들은 말을 그대로 적어 주세요(4자 넘게)";
    if (/SYSTEM 데스크|전체 일정표에서 지정/.test(quote)) return "화면이 만든 글이 아니라 들은 말을 적어 주세요";
    if (UNSURE.test(quote)) return "묻는 말이나 아직 안 정한 말이에요 — 휴강이라고 정한 말만 적어 주세요";
    const read = markRest(markGrades(quote));
    if (read.indexOf("ⓡ") >= 0) return "휴강이라는 말과 취소 · 아니라는 말이 섞여 있어요 — 휴강이라고 한 말만 적어 주세요";
    if (read.indexOf("ⓧ") < 0) return "적은 말에 쉰다는 내용이 없어요 — 휴강이라고 한 말을 그대로 적어 주세요";
    if (!clearSay(quote) || strange(quote)) return "휴강이라고 분명하게 정한 말이 아니에요 — 말한 사람께 다시 여쭤 「31일 중등 휴강입니다」처럼 정한 말을 적어 주세요";
    if (gradeDoubt(quote)) return "학년을 다 못 읽었어요 — 학년은 중1 · 고2, 날짜는 1월 2일처럼 적힌 말이 필요해요";
    const sc = groundScope(quote);
    if (!sc.only && sc.not.length && !/〉(?:들|부|반|학년|학생|생|애|아이)*\s*(?:은|는|만|을|를)?\s*(?:휴강(?:\s?대상)?에서\s*)?(?:빼|제외|말고)/.test(markGrades(quote)) && !new RegExp(`(?:${OTHER})[^.!?。\\n〈ⓞⓠⓡ]*ⓧ`).test(read)) return "어느 학년이 쉬는지 헷갈려요 — 쉬는 학년이 적힌 말만 적어 주세요(예: 중등만 휴강)";
    return "";
  }
  const madeDay = (at ) => { const t = Date.parse(at || ""); return Number.isFinite(t) ? new Date(t + 9 * 3600000).toISOString().slice(0, 10) : ""; };
  function offGround(r )                                                                              {
    let g = null;
    try { g = JSON.parse(r.body || "{}").ground || null; } catch { /* 글이 깨진 줄은 근거 없음 */ }
    const old = r.created_at === undefined || Date.parse(r.created_at || "") < Date.parse(GROUND_FROM), why = groundProblem(g, madeDay(r.created_at));   // 줄을 만든 날보다 뒤에 들었다는 말은 근거가 아니다
    if (old) return { state: "legacy", scope: null, why };
    if (!why) return { state: "ok", scope: groundScope((g ).quote), why: "" };
    return { state: "hold", scope: null, why };
  }
  return { GROUND_FROM, groundScope, inGroundScope, scopeText, groundProblem, offGround };
})();
window.DaolExamOps = (function () {
  const G = window.DaolOffGround;
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const TYPES = ["직보", "보강", "휴강", "행사", "정규", "보류", "메모", "배정", "시간"];
  const TYPE_LABEL = { 직보: "직전보강", 행사: "설명회·행사" };
  const typeLabel = t => TYPE_LABEL[t] || t;
  const TEMP_TYPES = ["직보", "보강", "정규", "보류", "행사"];   // 시간표에 블록으로 올라가는 종류
  const TYPE_HELP = { 직보: "시험 직전 보강 — 시간·강의실 필요", 보강: "쉰 수업을 대신해 다른 날 여는 수업 — 수업일지에 칸이 생김(시간·강의실 필요)", 휴강: "그 날 그 반 수업 없음", 정규: "공휴일·연휴여도 평소대로 수업",
                      보류: "아직 결정 안 됨(원장 확인)", 메모: "그 날 전체 안내(예: 추석 연휴 전체 휴강)", 배정: "그 날만 이 반의 강의실을 바꿈(전체 일정표에서 지정)", 시간: "그 날만 이 반의 수업 시간을 바꿈(반을 정해 시간 · 필요하면 강의실까지)", 행사: "설명회 등 학원 행사 — 적은 이름 그대로 표에 표시, 수업일지에는 안 잡힘(시간·강의실 필요)" };
  let dep = null, rows = [], host = null, bannerHost = null, bannerDay = null, booted = false;

  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const pad = n => (n < 10 ? "0" : "") + n;
  const iso = (y, m, d) => y + "-" + pad(m) + "-" + pad(d);
  const toMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ""); return m ? (+m[1]) * 60 + (+m[2]) : null; };
  const fmt = m => pad(Math.floor(m / 60)) + ":" + pad(m % 60);
  const dowOf = d => { const p = d.split("-").map(Number); return DOW[new Date(p[0], p[1] - 1, p[2]).getDay()]; };
  const mdOf = d => (+d.slice(5, 7)) + "/" + (+d.slice(8, 10));
  const ovl = (a, b) => a.start < b.end && b.start < a.end;
  const todayISO = () => { const n = new Date(); return iso(n.getFullYear(), n.getMonth() + 1, n.getDate()); };

  /* ---------- 기간: 시험 묶음(1차지필 9·10월 / 2차지필 11·12월) 중 오늘이 속하거나 다음에 오는 것.
     첫 시험 일주일 전(직전 주말 보강까지 넣을 수 있게) ~ 마지막 시험일. 묶음이 끝나면 자동으로 다음 묶음으로 넘어간다. ---------- */
  function clusters() {
    const S = window.DaolScheduleCal, ex = (S && S.EXAMS) || [], Y = (S && S.YEAR) || 2026;
    const by = {};
    ex.forEach(e => { const k = e.term; (by[k] = by[k] || { term: k, days: [] }).days.push(...e.days.map(d => iso(Y, e.month, d))); });
    return Object.values(by).map(c => {
      c.days.sort(); const s = new Date(c.days[0]); s.setDate(s.getDate() - 7);
      return { term: c.term, start: iso(s.getFullYear(), s.getMonth() + 1, s.getDate()), end: c.days[c.days.length - 1] };
    }).sort((a, b) => a.start < b.start ? -1 : 1);
  }
  /* ---------- 보고 있는 달: 기본은 오늘이 속한 달, ◀▶로 옮긴다 ---------- */
  let viewYM = null;
  function monthOf(ym) {
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    return { ym, term: "", start: iso(y, m, 1), end: iso(y, m, new Date(y, m, 0).getDate()), label: y + "년 " + m + "월" };
  }
  function period() { return monthOf(viewYM || todayISO().slice(0, 7)); }
  function shiftYM(ym, n) { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1); return iso(d.getFullYear(), d.getMonth() + 1, 1).slice(0, 7); }
  function addD(d, n) { const p = d.split("-").map(Number), x = new Date(p[0], p[1] - 1, p[2] + n); return iso(x.getFullYear(), x.getMonth() + 1, x.getDate()); }
  function setView(ym) { viewYM = ym || null; }
  async function setMonth(ym) {
    viewYM = ym || null;
    await load();
    if (overlayDate && (overlayDate < period().start || overlayDate > period().end)) { overlayDate = null; if (dep.onOverlay) dep.onOverlay(null); }
    render(); if (dep.onChange) dep.onChange();
  }
  function monthNavHTML() {
    const P = period(), now = todayISO().slice(0, 7);
    return '<span class="xo-mnav"><button data-month="-1">◀ 이전 달</button><b>' + P.label + '</b><button data-month="1">다음 달 ▶</button>' + (P.ym === now ? '' : '<button data-month="0">이번 달</button>') + '</span>';
  }
  function datesIn(P) {
    const out = []; const d = new Date(P.start); const e = new Date(P.end);
    while (d <= e) { out.push(iso(d.getFullYear(), d.getMonth() + 1, d.getDate())); d.setDate(d.getDate() + 1); }
    return out;
  }
  function holidayOf(d) {
    const S = window.DaolScheduleCal, H = (S && S.HOLIDAYS) || [];
    const h = H.find(x => x[0] === d); return h ? h[1] : null;
  }
  function examsOf(d) {
    const S = window.DaolScheduleCal; if (!S || !S.EXAMS) return [];
    const m = +d.slice(5, 7), day = +d.slice(8, 10);
    return S.EXAMS.filter(e => e.month === m && e.days.indexOf(day) >= 0).map(e => {
      const days = e.days.slice().sort((a, b) => a - b), i = days.indexOf(day);
      const kind = days.length === 1 ? "one" : (i === 0 ? "start" : (i === days.length - 1 ? "end" : "mid"));
      return { school: e.school, grade: e.grade, kind, nth: i + 1, total: days.length,
               subj: (S.subjectsText ? S.subjectsText(e, day) : "") };
    });
  }
  const KIND = { start: "시작", mid: "시험중", end: "종료", one: "하루" };
  const shortSchool = s => String(s).replace("미사강변", "미강").replace("고등학교", "고").replace("중학교", "중").replace("학교", "");

  /* ---------- 행 파싱 ---------- */
  function body(r) { try { return JSON.parse(r.body || "{}") || {}; } catch (e) { return { memo: r.body || "" }; } }
  function typeOf(r) { return body(r).t || "메모"; }
  function timeOf(r) {
    const m = /^(\d{1,2}:\d{2})?-?(\d{1,2}:\d{2})?$/.exec(r.slots || "");
    const s = m && m[1] ? toMin(m[1]) : null; let e = m && m[2] ? toMin(m[2]) : null;
    let bad = false;
    if (s != null && e != null && e <= s) { e = null; bad = true; }          // 끝이 시작보다 앞이면 무시하고 2시간으로 본다(정규 파서와 동일)
    return { start: s, end: e != null ? e : (s != null ? s + 120 : null), endGuessed: s != null && e == null, bad };
  }
  const entriesOn = d => rows.filter(r => r.d === d);
  const roomLabel = k => { const r = (dep.rooms || []).find(x => x.key === k); return r ? r.label : (k || ""); };
  /* 표에 쓰는 이름: 설명회·보강은 적은 수업명 그대로, 나머지는 반+과목+종류 */
  /* 설명회 · 행사에 여러 선생님이 들어가면 body.teachers 에 「윤재영 · 김영하 · 임결」처럼 적는다(원장 12/19 01시).
     who(대표 한 사람)는 그대로 둔다 — 원장 상담 일정이 who 로 그 시간을 막고, 겹침 · 빈 방 계산도 who 로 한다. 보여 주기에만 쓴다. */
  function teachersOf(r) {
    const v = body(r).teachers;
    return typeof v === "string" && v.trim() && v.length <= 60 ? v.trim() : "";
  }
  function tempName(r) {
    const t = typeOf(r);
    if (t === "행사") return r.school || r.subjects || "행사";
    if (t === "보강") return r.school || r.subjects || "보강";
    return [r.school, r.subjects, typeLabel(t)].filter(Boolean).join(" ");
  }

  /* ---------- 강의실 겹침 ----------
     그 날짜의 요일 정규 시간표(assignDay)와 같은 방·겹치는 시간이면 충돌.
     임시 일정끼리도 같은 날·같은 방·겹치는 시간이면 충돌. */
  function regularItems(d) {
    try { return (dep.assignDay(dowOf(d)) || {}).items || []; } catch (e) { return []; }
  }
  function conflictsOf(r, roomKey) {
    const t = timeOf(r); if (t.start == null || !roomKey) return [];
    const me = { start: t.start, end: t.end };
    const out = [];
    regularItems(r.d).forEach(it => {
      if (it.room !== roomKey || !ovl(it.s, me)) return;
      if (isOffThatDay(it.c, r.d)) return;                        // 그 날 휴강으로 잡힌 반은 방을 비운다
      out.push({ kind: "정규", name: it.c.course_name, teacher: it.c.teacher, room: roomKey, start: it.s.start, end: it.s.end });
    });
    entriesOn(r.d).forEach(o => {
      if (o === r || o.id === r.id) return;
      const ot = timeOf(o); if (ot.start == null) return;
      const orm = o.room || suggestRoom(o, true);
      if (orm !== roomKey || !ovl({ start: ot.start, end: ot.end }, me)) return;
      out.push({ kind: "임시", name: [o.who, o.school, o.subjects].filter(Boolean).join(" "), teacher: o.who, room: roomKey, start: ot.start, end: ot.end });
    });
    return out;
  }
  /* ── 반 표기(윤슬중3 · 미강고1 · 중3) → 이 항목이 가리키는 강좌 ──
     강좌명은 "중3 영어정규반 (화목토) 미강·윤슬·은가람중" 처럼 학교가 가운뎃점으로 묶여 있고 target_school 은 '공통'이 많다.
     그래서 부분문자열이 아니라 (1) 학년이 같고 (2) 학교 토큰(윤슬/미강/은가람…)이 강좌명·대상학교에 있으면 강한 일치,
     학교 정보가 아예 없는 강좌는 약한 일치 — 강한 일치가 하나도 없을 때만 쓴다. */
  const normS = s => String(s || "").replace(/\s+/g, "").replace(/학교/g, "").replace(/미사강변/g, "미강").replace(/은가람/g, "은가");
  function parseKey(school) {
    const k = normS(school);
    const m = /^(.*?)(중|고)([1-3])$/.exec(k) || /^(.*?)(중|고)$/.exec(k);
    if (!m) return { school: k, grade: "", level: "" };
    return { school: m[1] ? m[1] + m[2] : "", grade: m[3] ? m[2] + m[3] : "", level: m[2] };
  }
  /* 학교 토큰만 뽑는다 — '…미강·윤슬·은가람중' 처럼 가운뎃점으로 묶여 마지막에만 중/고가 붙은 것도 전부 학교로 본다.
     '국어정규반'·'화목토' 같은 일반 낱말은 학교가 아니므로 제외(그래야 학교 표기 없는 혼합반을 weak 로 구분할 수 있다). */
  function schoolTokens(c) {
    const src = normS((c.course_name || "") + " " + ((c.target_school || "") === "공통" ? "" : (c.target_school || "")));
    const out = []; const re = /([가-힣]+(?:·[가-힣]+)*)(중|고)(?![가-힣])/g; let m;
    while ((m = re.exec(src))) m[1].split("·").forEach(t => { if (t.length >= 2) out.push(t); });
    return out;
  }
  /* 강좌 학년 — grade 칸이 비어 있는 강좌(김영하 중2·중3 국어 정규반)는 강좌명 앞머리에서 읽는다 */
  function gradeOf(c) {
    if (c.grade) return String(c.grade);
    const m = /^(중|고)\s*([1-3])/.exec(c.course_name || "");
    return m ? m[1] + m[2] : "";
  }
  /* 휴강 줄 근거 — 일정 사본(ops.json)에는 들은 말을 싣지 않고 읽은 학년(sc)만 있다 */
  function groundOf(r) { const b = body(r); return r.created_at === undefined && b.sc ? { state: "ok", scope: b.sc, why: "" } : G.offGround(r); }
  function groundCovers(r, c) { const g = groundOf(r); return g.state !== "hold" && G.inGroundScope(g.scope, gradeOf(c)); }
  const wholeOff = r => typeOf(r) === "메모" && /전체\s*휴강/.test(body(r).memo || "");
  function courseMatchLevel(r, c) {
    if (!c) return 0;
    if (typeOf(r) === "휴강" && !groundCovers(r, c)) return 0;
    const cid = body(r).course_id;
    if (cid) return c.id === cid ? 2 : 0;                              // 전체 일정표에서 강좌를 직접 찍은 항목
    if (c.teacher !== r.who) return 0;
    const k = parseKey(r.school);
    if (!k.school && !k.grade) return 0;
    const cg = gradeOf(c);
    if (k.grade && cg.indexOf(k.grade) !== 0) return 0;              // 학년 불일치
    if (k.level && !k.grade && cg.indexOf(k.level) !== 0) return 0;  // '미강고' 처럼 학년 없이 학교만
    if (!k.school) return 2;                                                             // '중3' 처럼 학년만 → 그 학년 전부
    const want = k.school.replace(/(중|고)$/, "");
    const toks = schoolTokens(c);
    if (toks.some(t => t === want || t.indexOf(want) === 0 || want.indexOf(t) === 0)) return 2;
    return toks.length ? 0 : 1;                                                          // 학교 정보 없는 강좌 = 약한 일치
  }
  /* strong = 그 학교 반이 확실한 강좌(강의실 계산에 반영) / weak = 학교 표기 없는 혼합반(정보만 보여주고 강의실은 그대로 잡음) */
  function matchedCourses(r) {
    const all = (dep.getCourses ? dep.getCourses() : []) || [];
    const strong = all.filter(c => courseMatchLevel(r, c) === 2);
    const weak = strong.length ? [] : all.filter(c => courseMatchLevel(r, c) === 1);
    return { strong, weak, any: strong.length ? strong : weak };
  }
  function matchCourse(r, c) { return matchedCourses(r).strong.some(x => x.id === c.id); }
  function isOffThatDay(c, d) { return entriesOn(d).some(r => typeOf(r) === "휴강" && matchCourse(r, c)); }
  /* 그날 휴강 줄의 hideOnTv 가 이 반 id 와 똑같으면 — 폐강 반처럼 복도 TV 에서 칸째 빼는 날(원장 12/19 01시 「미사고1영어 클리닉은 없애줘 폐강이라」).
     반 이름 일치가 아니라 id 로만 고른다(다른 반이 같이 숨지 않게, Codex R3). 휴강 판정 · admin 그리드 · 포털은 그대로(TV 그리기에만 쓴다). */
  function hiddenOnTvThatDay(c, d) { return !!c && !!c.id && entriesOn(d).some(r => typeOf(r) === "휴강" && body(r).hideOnTv === c.id && groundCovers(r, c)); }

  /* 자동 제안: 강사 선호 순서로 그 시간에 비어 있는 첫 방 */
  function suggestRoom(r, quiet) {
    const t = timeOf(r); if (t.start == null) return "";
    const keys = (dep.rooms || []).map(x => x.key);
    const order = dep.orderByPref ? dep.orderByPref(r.who, dowOf(r.d), keys) : keys;
    for (const k of order) {
      const regBusy = regularItems(r.d).some(it => it.room === k && ovl(it.s, { start: t.start, end: t.end }) && !isOffThatDay(it.c, r.d));
      if (regBusy) continue;
      const tmpBusy = entriesOn(r.d).some(o => o !== r && o.id !== r.id && o.room === k && timeOf(o).start != null && ovl(timeOf(o), t));
      if (tmpBusy) continue;
      return k;
    }
    return quiet ? "" : (order[0] || "");
  }

  /* 요일 그리드에 덧입힐 블록 — 그 날짜 임시 일정 중 시간이 있는 것 */
  function blocksFor(d, roomKey) {
    return entriesOn(d).filter(r => timeOf(r).start != null && TEMP_TYPES.indexOf(typeOf(r)) >= 0).map(r => {
      const rm = r.room || suggestRoom(r, true);
      const t = timeOf(r);
      return { room: rm, start: t.start, end: t.end, type: typeOf(r), teacher: r.who, school: r.school, subj: r.subjects,
               name: tempName(r), conflict: conflictsOf(r, rm).length > 0, suggested: !r.room };
    }).filter(b => !roomKey || b.room === roomKey);
  }
  /* 그 날짜에 휴강으로 잡힌 강좌 id 집합 (그리드에서 흐리게) */
  function offCourseIds(d, courses) {
    const s = new Set();
    const part = entriesOn(d).filter(r => wholeOff(r) && !openWhole(r)), keep = part.length ? keepCourseIds(d) : s;   // 「중등만 전체 휴강」
    (courses || []).forEach(c => { if (isOffThatDay(c, d) || (part.some(r => groundCovers(r, c)) && !keep.has(c.id))) s.add(c.id); });
    return s;
  }
  /* '전체 휴강' 메모가 있는 날(추석 연휴 등) — 정규 항목으로 따로 살린 반만 빼고 전부 휴강 */
  function openWhole(r) { const g = groundOf(r); return g.state !== "hold" && !(g.scope && (g.scope.only || g.scope.not.length)); }
  function allOffThatDay(d) { return entriesOn(d).some(r => wholeOff(r) && openWhole(r)); }
  /* 그 날짜에 '정규'(연휴여도 수업)로 잡힌 강좌 id 집합 */
  function keepCourseIds(d) {
    const s = new Set();
    entriesOn(d).filter(r => typeOf(r) === "정규").forEach(r => matchedCourses(r).strong.forEach(c => s.add(c.id)));
    return s;
  }
  /* 읽기 전용 목록 (exam-period.html · 인쇄용) */
  function entriesHTML(d) { return entriesOn(d).map(r => entryHTML(r, { noAct: true })).join(""); }
  function entryOneHTML(r) { return entryHTML(r, { noAct: true }); }

  /* ── 날짜별 실제 배정 ──
     요일 정규표(assignDay) 위에 ① 그 날 강의실 지정(t=배정, course_id) ② 휴강·전체휴강(흐림, 방 비움) ③ 임시 수업(직보 등)을
     얹고, 같은 방·겹치는 시간을 다시 계산한다. admin 요일 탭의 덧입히기와 exam-period.html 이 같은 결과를 쓴다. */
  function roomOverrideOf(d, courseId) {
    const r = entriesOn(d).find(x => typeOf(x) === "배정" && body(x).course_id === courseId && x.room);
    return r ? r.room : null;
  }
  /* 그 날만 시간 바꾸기(원장 12/17 「오늘 중1은 5시에 3강실」) — 「시간」 줄(반 course_id + slots HH:MM-HH:MM)이 있으면 그 날 그 반 시간을 바꾼다.
     「배정」 줄과 따로 둬서 강의실 지정 · 해제가 시간을 건드리지 않는다. 끝 시각이 없거나 앞뒤가 뒤집힌 줄은 무시. */
  function timeOverrideOf(d, courseId) {
    const r = entriesOn(d).find(x => typeOf(x) === "시간" && body(x).course_id === courseId && x.slots);
    if (!r) return null;
    const t = timeOf(r);
    return (t.start == null || t.bad || t.endGuessed) ? null : { start: t.start, end: t.end, room: r.room || null };
  }
  function assignForDate(d) {
    const courses = (dep.getCourses ? dep.getCourses() : []) || [];
    const day = dowOf(d);
    const base = (dep.assignDay(day) || {}).items || [];
    const offIds = offCourseIds(d, courses), keepIds = keepCourseIds(d), allOff = allOffThatDay(d);
    const perCourse = {};
    base.forEach(it => { perCourse[it.c.id] = (perCourse[it.c.id] || 0) + 1; });
    const items = base.map(it => {
      const tv = perCourse[it.c.id] === 1 ? timeOverrideOf(d, it.c.id) : null;   // 그 날 수업이 한 번인 반만(두 번이면 어느 칸인지 모름)
      const ov = roomOverrideOf(d, it.c.id) || (tv && tv.room);
      const off = (allOff && !keepIds.has(it.c.id)) || offIds.has(it.c.id);
      return { c: it.c, s: tv ? Object.assign({}, it.s, { start: tv.start, end: tv.end }) : it.s, room: ov || it.room, autoRoom: it.room, overridden: !!ov || !!tv,
               timeChanged: !!tv, origS: tv ? it.s : null, roomRole: it.roomRole, off, conflict: false,
               hideOnTv: offIds.has(it.c.id) && hiddenOnTvThatDay(it.c, d) };
    });
    const temps = entriesOn(d).filter(r => timeOf(r).start != null && TEMP_TYPES.indexOf(typeOf(r)) >= 0).map(r => {
      const t = timeOf(r);
      return { id: r.id, room: r.room || suggestRoom(r, true), start: t.start, end: t.end, type: typeOf(r), teacher: r.who, school: r.school, subj: r.subjects,
               name: tempName(r), suggested: !r.room, conflict: false, bad: t.bad, endGuessed: t.endGuessed, teachers: teachersOf(r) };
    });
    /* 겹침 재계산 — 휴강인 반은 방을 비운 것으로 본다 */
    const live = items.filter(it => !it.off).map(it => ({ ref: it, room: it.room, s: it.s }))
      .concat(temps.map(b => ({ ref: b, room: b.room, s: { start: b.start, end: b.end } })));
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      if (!a.room || a.room !== b.room || !ovl(a.s, b.s)) continue;
      /* 같은 강사·같은 과목·같은 시간의 무학년 통합반은 한 수업 — 충돌 아님 */
      const ac = a.ref.c, bc = b.ref.c;
      if (ac && bc && ac.teacher === bc.teacher && ac.subject === bc.subject && a.s.start === b.s.start && a.s.end === b.s.end) continue;
      a.ref.conflict = true; b.ref.conflict = true;
    }
    return { day, items, temps, offIds, keepIds, allOff };
  }
  /* 그 날 이 강좌의 강의실 지정 (roomKey 비면 지정 해제 → 자동) */
  async function setRoomOverride(d, c, roomKey) {
    const cur = entriesOn(d).find(x => typeOf(x) === "배정" && body(x).course_id === c.id);
    if (!roomKey) { if (cur) await remove(cur.id); return; }
    await save({ id: cur ? cur.id : null, d, t: "배정", who: c.teacher, school: c.course_name, subjects: c.subject, slots: "", room: roomKey, memo: "", course_id: c.id });
  }
  /* 그 날 이 강좌 휴강 토글 (강좌 id 로 직접 잡는다) */
  async function setOff(d, c, on) {
    const cur = entriesOn(d).find(x => typeOf(x) === "휴강" && body(x).course_id === c.id);
    if (!on) {   // 잘못 눌러 풀리면 근거 없는 옛 휴강은 다시 못 거니 한 번 더 묻는다
      if (cur && confirm(mdOf(d) + "(" + dowOf(d) + ") " + c.course_name + " 휴강을 풀까요?\n평소대로 수업으로 바뀌고, 다시 휴강으로 하려면 누가 · 언제 · 어떤 말로 정했는지 적어야 합니다.")) await remove(cur.id);
      return;
    }
    if (cur && groundOf(cur).state !== "hold") return;
    openForm(cur || null, d, { t: "휴강", who: c.teacher, school: c.course_name, subjects: c.subject, memo: "전체 일정표에서 지정", course_id: c.id });   // 누가 · 언제 · 들은 말을 적어야 저장된다
  }
  /* 임시 수업(직보 등)의 강의실 지정 */
  async function setTempRoom(id, roomKey) {
    const r = rows.find(x => x.id === id); if (!r) return;
    await save({ id: r.id, d: r.d, t: typeOf(r), who: r.who, school: r.school, subjects: r.subjects, slots: r.slots, room: roomKey || "", memo: body(r).memo, course_id: body(r).course_id, course_ids: body(r).course_ids });
  }

  /* ---------- 저장 ---------- */
  async function load() {
    if (!dep || !dep.sb) { rows = []; return; }
    /* 앞뒤 달까지 읽는다 — TV 내일 보기가 월말에 안 끊기고, admin 진행표 대조(offMismatch)가 다른 달도 본다 */
    const P = period();
    const { data, error } = await dep.sb.from("ops_calendar").select("*").eq("kind", "memo").gte("d", addD(P.start, -35)).lte("d", addD(P.end, 62)).order("d");
    rows = error ? [] : (data || []);
  }
  const needGround = o => o.t === "휴강" || (o.t === "메모" && /전체\s*휴강/.test(o.memo || ""));
  /* 휴강 줄이 가리키는 반과, 그중 들은 말에 없는 학년 반 — 입력 창과 저장이 같이 쓴다. 근거를 보기 전 반을 찾으려고 「보류」로 맞춰 본다 */
  function offTargets(o) {
    const hits = matchedCourses({ d: o.d, who: o.who, school: o.school, subjects: o.subjects, body: JSON.stringify({ t: "보류", course_id: o.course_id, course_ids: o.course_ids }) }).any;
    const sc = G.groundScope((o.ground || {}).quote || "");
    const out = hits.filter(c => !G.inGroundScope(sc, gradeOf(c)));
    const bad = out.length ? "들은 말에 없는 학년이 섞여 저장할 수 없습니다: " + out.map(nameWithGrade).join(" / ")
      : !hits.length && G.scopeText(sc) ? "가리키는 반을 못 찾아 학년을 확인할 수 없습니다 — 반 표기를 고쳐 주세요" : "";
    return { hits, sc, bad };
  }
  function nameWithGrade(c) { return c.course_name + "(" + (gradeOf(c) || "학년 없음") + ")"; }
  const ASK_SURE = "「묻는 말이 아니라 정한 말입니다」에 체크해 주세요 — 여쭤 보기만 한 말이면 저장하지 마세요";
  const same = (a, b) => (a || "") === (b || "");
  function freshOff(o, old) {
    return !(old && needGround({ t: typeOf(old), memo: body(old).memo }) && typeOf(old) === o.t && same(old.d, o.d) && same(old.who, o.who) && same(old.school, o.school) &&
      same(old.subjects, o.subjects) && same(body(old).course_id, o.course_id || body(old).course_id));
  }
  function sameSay(o, old) { const a = old && body(old).ground || {}, b = o.ground || {}; return same(a.who, b.who) && same(a.at, b.at) && same(a.quote, b.quote); }
  /* 새로 정한 것도 아니고 들은 말도 그대로면 「정한 말입니다」 확인을 다시 받지 않는다 */
  function sameOff(o, old) { return !freshOff(o, old) && sameSay(o, old); }
  async function save(o) {
    const old = o.id ? rows.find(x => x.id === o.id) : null, keep = old && typeOf(old) === o.t ? body(old) : {};   // 폼에 없는 값(hideOnTv · teachers)은 고칠 때 지우지 않는다
    const bodyObj = Object.assign({}, keep, { t: o.t, memo: o.memo || "" }); if (o.course_id) bodyObj.course_id = o.course_id;
    if (o.course_ids && o.course_ids.length) bodyObj.course_ids = o.course_ids;
    if (needGround(o)) {
      const g = o.ground || {}, why = G.groundProblem(g, todayISO()); if (why) throw new Error(why);
      if (g.sure === true) bodyObj.ground = { who: g.who, at: g.at, quote: g.quote, sure: true };
      else if (sameOff(o, old)) bodyObj.ground = body(old).ground;   // 이미 저장된 휴강의 강의실만 고칠 때는 근거를 그대로 둔다
      else throw new Error(ASK_SURE);
    }
    const row = { d: o.d, kind: "memo", who: o.who || null, school: o.school || null, subjects: o.subjects || null,
                  slots: o.slots || null, room: o.room || null, body: JSON.stringify(bodyObj) };
    /* 새로 정한 휴강(새 줄 · 메모 → 전체 휴강 · 날짜나 반을 바꿈)만 새 줄로 본다 — 학년 막기를 비껴가지 않게.
       새 규칙 줄(12/28 뒤)에 들은 말을 새로 적어도 새 줄로 본다 — 줄을 만든 뒤에 들은 말이면 계속 「확인 전」으로 남기 때문.
       옛 휴강에 근거를 더 적거나 강의실만 고친 것은 만든 때를 그대로 둬서 이미 알린 휴강이 안 풀린다(어긋나면 날마다 점검에 「학년 다름」으로 뜬다) */
    if (needGround(o)) {
      const fresh = freshOff(o, old), again = fresh || (!sameSay(o, old) && groundOf(old).state !== "legacy");   // again = 새 규칙 줄의 들은 말을 새로 적음
      if (o.t === "휴강" && again) { const x = offTargets(Object.assign({}, o, { course_id: bodyObj.course_id, course_ids: bodyObj.course_ids })); if (x.bad) throw new Error(x.bad); }
      if (again && old) row.created_at = new Date().toISOString();
    }
    if (o.id) { const { error } = await dep.sb.from("ops_calendar").update(row).eq("id", o.id); if (error) throw error; }
    else { const { error } = await dep.sb.from("ops_calendar").insert(row); if (error) throw error; }
    await load(); render(); if (dep.onChange) dep.onChange();
  }
  async function remove(id) {
    const { error } = await dep.sb.from("ops_calendar").delete().eq("id", id); if (error) throw error;
    await load(); render(); if (dep.onChange) dep.onChange();
  }

  /* ---------- CSS ---------- */
  function css() {
    if (document.getElementById("xo-style")) return;
    const s = document.createElement("style"); s.id = "xo-style";
    s.textContent = `
.xo-wrap{overflow:auto}
table.xo{width:100%;border-collapse:collapse;font-size:12.5px}
table.xo th{background:#f7f9fc;font-size:11.5px;font-weight:800;color:#5b7095;padding:8px 10px;text-align:left;border-bottom:1px solid #e6ebf2;white-space:nowrap}
table.xo td{padding:7px 10px;border-bottom:1px solid #f1f4f9;vertical-align:top}
table.xo tr.wk td{background:#fbfbfd}
table.xo tr.holi td:first-child b{color:#b91c1c}
table.xo tr.today td{background:#fdfbf5}
table.xo td.dt{white-space:nowrap;width:92px}
table.xo td.dt b{font-size:13px;color:#31405a}
table.xo td.dt small{display:block;color:#b91c1c;font-weight:700;font-size:10.5px}
table.xo td.dt.sun b{color:#b91c1c}table.xo td.dt.sat b{color:#1d4ed8}
.xo-ex{display:inline-flex;align-items:baseline;gap:3px;font-size:10.5px;font-weight:800;padding:1px 6px;border-radius:5px;margin:1px 3px 1px 0;border:1px solid}
.xo-ex.start{background:#dbeafe;color:#1e3a8a;border-color:#93c5fd}.xo-ex.mid{background:#ffedd5;color:#7c2d12;border-color:#fdba74}
.xo-ex.end{background:#fce7f3;color:#831843;border-color:#f9a8d4}.xo-ex.one{background:#eef2ff;color:#3730a3;border-color:#c7d2fe}
.xo-ex i{font-style:normal;opacity:.85}
.xo-e{display:flex;align-items:flex-start;gap:6px;padding:4px 6px;border-radius:8px;margin:2px 0;background:#fff;border:1px solid #eef0f4}
.xo-e.c{border-color:#fca5a5;background:#fff7f7}
.xo-t{flex:none;font-size:10.5px;font-weight:800;padding:1px 6px;border-radius:6px;background:#fef9c3;color:#713f12;border:1px solid #fde047;margin-top:1px}
.xo-t.t휴강{background:#fee2e2;color:#991b1b;border-color:#fecaca}.xo-t.t정규{background:#ecfdf5;color:#065f46;border-color:#a7f3d0}
.xo-t.t보류{background:#f1f5f9;color:#475569;border-color:#cbd5e1}.xo-t.t메모{background:#f5f3ff;color:#5b21b6;border-color:#ddd6fe}
.xo-t.t배정{background:#e0f2fe;color:#075985;border-color:#bae6fd}
.xo-t.t보강{background:#ffedd5;color:#9a3412;border-color:#fdba74}.xo-t.t행사{background:#fce7f3;color:#9d174d;border-color:#f9a8d4}
.xo-mnav{display:inline-flex;align-items:center;gap:6px}.xo-mnav b{min-width:92px;text-align:center}
.xo-mnav button{border:1px solid #cbd5e1;background:#fff;border-radius:7px;font:inherit;font-size:11.5px;padding:3px 8px;cursor:pointer;color:#31405a}
.xo-mnav button:hover{background:#f7f9fc}
.xo-b{flex:1;min-width:0;line-height:1.4}
.xo-b .rm{font-weight:800;color:#1e3a5f}.xo-b .rm.sg{color:#92400e}
.xo-b .cf{display:block;color:#b91c1c;font-weight:700;font-size:11.5px}
.xo-b .memo{color:#64748b;font-size:11.5px}
.xo-a{flex:none;display:flex;gap:3px}
.xo-a button{border:1px solid #e6ebf2;background:#fff;border-radius:6px;font:inherit;font-size:11px;padding:2px 6px;cursor:pointer;color:#31405a}
.xo-a button:hover{background:#f7f9fc}
.xo-add{border:1px dashed #cbd5e1;background:#fff;border-radius:7px;font:inherit;font-size:11.5px;padding:2px 8px;cursor:pointer;color:#5b7095;margin-top:2px}
.xo-add:hover{background:#f7f9fc;color:#1e3a5f}
.xo-sum{display:flex;gap:14px;flex-wrap:wrap;padding:10px 16px;font-size:12.5px;color:#5b7095;border-bottom:1px solid #eef0f4}
.xo-sum b{color:#1e3a5f}.xo-sum .bad b{color:#b91c1c}
.xo-legend{display:flex;gap:12px;flex-wrap:wrap;padding:8px 16px 12px;font-size:11.5px;color:#5b7095}
.xo-legend span{display:inline-flex;align-items:center;gap:5px}
.xo-back{position:fixed;inset:0;background:rgba(15,20,30,.45);z-index:9500;display:flex;align-items:center;justify-content:center;padding:14px}
.xo-modal{background:#fff;border-radius:16px;width:min(560px,100%);max-height:92dvh;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.25);font-family:inherit}
.xo-modal .hd{padding:14px 18px 10px;border-bottom:1px solid #eef0f4;font-weight:800;font-size:15px;display:flex;justify-content:space-between;align-items:center}
.xo-modal .hd button{border:0;background:none;font-size:18px;cursor:pointer;color:#64748b}
.xo-modal .bd{padding:12px 18px;display:grid;grid-template-columns:1fr 1fr;gap:10px 12px}
.xo-modal label{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:700;color:#5b7095}
.xo-modal label.w{grid-column:1 / -1}
.xo-ground{grid-column:1 / -1;display:grid;grid-template-columns:1fr 1fr;gap:10px 12px;border:1px solid #fecaca;border-radius:9px;padding:10px 12px;font-size:12.5px;color:#1f2937;line-height:1.5}
.xo-ground>div{grid-column:1 / -1}
.xo-modal .xo-ground label.sure{grid-column:1 / -1;flex-direction:row;align-items:center;gap:8px;min-height:36px;font-size:13.5px;color:#1f2937;cursor:pointer}
.xo-modal .xo-ground label.sure input{width:20px;height:20px;margin:0;flex:none}
@media(max-width:760px){.xo-ground{grid-template-columns:1fr}}
.xo-modal input,.xo-modal select,.xo-modal textarea{font:inherit;font-size:13.5px;padding:8px 10px;border:1px solid #dde3ec;border-radius:9px;background:#fff;color:#1f2937}
.xo-modal textarea{min-height:56px;resize:vertical}
.xo-modal .hint{grid-column:1 / -1;font-size:11.5px;color:#64748b;line-height:1.5;background:#f8fafc;border-radius:8px;padding:8px 10px}
.xo-modal .hint.bad{background:#fff1f2;color:#9f1239}
.xo-modal .ft{padding:10px 18px 16px;display:flex;gap:8px;justify-content:flex-end;border-top:1px solid #eef0f4}
.xo-modal .ft button{font:inherit;font-weight:700;border-radius:9px;padding:8px 14px;cursor:pointer;border:1px solid #dde3ec;background:#fff}
.xo-modal .ft button.p{background:#1e3a5f;color:#fff;border-color:#1e3a5f}
.xo-modal .ft button.d{color:#b91c1c;margin-right:auto}
.xo-ban{margin:10px 0 8px;padding:10px 14px;border-radius:12px;background:#fffbeb;border:1px solid #fde68a;font-size:12.5px;color:#713f12}
.xo-ban b{color:#78350f}
.xo-ban .dates{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
.xo-ban .dch{border:1px solid #fcd34d;background:#fff;border-radius:8px;padding:4px 10px;font-size:12px;cursor:pointer;font-weight:700;color:#78350f}
.xo-ban .dch.on{background:#f59e0b;color:#fff;border-color:#d97706}
.xo-ban .dch small{font-weight:600;opacity:.8}
.xo-ban ul{margin:6px 0 0;padding-left:18px;line-height:1.55}
.xo-ban ul .c{color:#b91c1c;font-weight:700}
.rblk.temp{border:2px dashed #d97706!important;background:repeating-linear-gradient(135deg,#fef3c7 0 6px,#fde68a 6px 12px)!important}
.rblk.temp.conflict{border-color:#dc2626!important}
.rblk.off{opacity:.38;filter:grayscale(.6)}
.rblk.off .rt::after{content:" · 휴강";color:#b91c1c;font-weight:900}
@media(max-width:760px){.xo-modal .bd{grid-template-columns:1fr}.xo-modal label.w{grid-column:auto}table.xo{font-size:12px}}
`;
    document.head.appendChild(s);
  }

  /* ---------- 표 ---------- */
  function entryHTML(r, opts) {
    const t = typeOf(r), tm = timeOf(r);
    const rm = r.room || (tm.start != null ? suggestRoom(r, true) : "");
    const cf = rm ? conflictsOf(r, rm) : [];
    const hasTime = tm.start != null;
    const time = hasTime ? fmt(tm.start) + "~" + fmt(tm.end) + (tm.bad ? " (⚠ 종료가 시작보다 빨라 2시간으로 봄)" : (tm.endGuessed ? " (종료 미정·2시간 가정)" : "")) : "";
    const b = body(r);
    const gd = needGround({ t, memo: b.memo }) ? groundOf(r) : null, hold = !!gd && gd.state === "hold";
    const gdHtml = hold ? '<div class="memo" style="color:#b91c1c;font-weight:700">확인 전 — 누가 휴강이라고 했는지 안 적혀 있어 평소대로 수업으로 나갑니다. [수정]에서 적어 주세요.</div>'
      : (gd && b.ground ? '<div class="memo">' + esc(b.ground.who) + ' ' + esc(b.ground.at) + ' 「' + esc(b.ground.quote) + '」</div>' : '');
    const hits = (["휴강", "정규", "보류"].indexOf(t) >= 0 && r.who && !hold) ? matchedCourses(r) : null;
    const hitHtml = hits === null ? "" : (hits.strong.length
      ? '<div class="memo">→ 강좌 ' + hits.strong.length + '개: ' + esc(hits.strong.map(c => c.course_name).join(" / ")) + '</div>'
      : (hits.weak.length
        ? '<div class="memo" style="color:#92400e">→ 학교 혼합반 ' + hits.weak.length + '개: ' + esc(hits.weak.map(c => c.course_name).join(" / ")) + ' <b>(다른 학교 학생은 수업하므로 강의실은 그대로 잡아 둠)</b></div>'
        : '<div class="memo" style="color:#b91c1c;font-weight:700">⚠ 일치하는 강좌 없음 — 반 표기를 확인하세요 (예: 윤슬중3 · 미강고1 · 중3)</div>'));
    return '<div class="xo-e' + (cf.length ? ' c' : '') + '" data-id="' + esc(r.id) + '">' +
      '<span class="xo-t t' + esc(t) + '">' + esc(typeLabel(t)) + '</span>' +
      '<div class="xo-b"><b>' + esc(r.who || "") + '</b> ' + esc(r.school || "") + (r.subjects ? ' <span style="color:#64748b">' + esc(r.subjects) + '</span>' : '') +
      (time ? ' · ' + esc(time) : '') +
      (rm ? ' → <span class="rm' + (r.room ? '' : ' sg') + '">' + esc(roomLabel(rm)) + (r.room ? '' : ' (자동 제안 · 확정 필요)') + '</span>' : (hasTime ? ' → <span class="rm sg">빈 방 없음</span>' : '')) +
      (cf.length ? cf.map(c => '<span class="cf">⚠ 겹침 · ' + esc(c.name) + ' [' + esc(c.teacher) + '] ' + fmt(c.start) + '~' + fmt(c.end) + ' 같은 ' + esc(roomLabel(c.room)) + '</span>').join("") : '') +
      (b.memo ? '<div class="memo">' + esc(b.memo) + '</div>' : '') + gdHtml + hitHtml + '</div>' +
      (opts && opts.noAct ? '' : '<div class="xo-a">' + (rm && !r.room && hasTime ? '<button data-fix="' + esc(r.id) + '" data-room="' + esc(rm) + '" title="제안 강의실을 저장">확정</button>' : '') +
        '<button data-edit="' + esc(r.id) + '">수정</button><button data-del="' + esc(r.id) + '">삭제</button></div>') +
      '</div>';
  }
  function render() {
    if (host) renderTable();
    if (bannerHost) renderBanner();
  }
  function renderTable() {
    const P = period(), t = todayISO();
    const ds = datesIn(P);
    let nE = 0, nC = 0, nS = 0;
    rows.filter(r => r.d >= P.start && r.d <= P.end).forEach(r => { nE++; const rm = r.room || suggestRoom(r, true); if (rm && conflictsOf(r, rm).length) nC++; if (!r.room && timeOf(r).start != null) nS++; });
    let h = '<div class="xo-sum">' + monthNavHTML() +
      '<span>날짜별 일정 <b>' + nE + '건</b></span>' +
      '<span class="' + (nC ? 'bad' : '') + '">강의실 겹침 <b>' + nC + '건</b></span>' +
      '<span class="' + (nS ? 'bad' : '') + '">강의실 미확정 <b>' + nS + '건</b></span>' +
      '<span style="margin-left:auto"><button class="xo-add" data-new="' + esc(t >= P.start && t <= P.end ? t : P.start) + '">+ 일정 추가</button></span></div>';
    h += '<div class="xo-wrap"><table class="xo"><thead><tr><th>날짜</th><th>지필평가</th><th>날짜별 일정 (직전보강·보강·휴강·설명회) → 강의실</th></tr></thead><tbody>';
    ds.forEach(d => {
      const dow = dowOf(d), hn = holidayOf(d), ex = examsOf(d), es = entriesOn(d);
      const cls = [dow === "일" || dow === "토" ? "wk" : "", hn ? "holi" : "", d === t ? "today" : ""].filter(Boolean).join(" ");
      h += '<tr class="' + cls + '"><td class="dt ' + (dow === "일" ? "sun" : (dow === "토" ? "sat" : "")) + '"><b>' + mdOf(d) + ' (' + dow + ')</b>' + (hn ? '<small>' + esc(hn) + '</small>' : '') + (d === t ? '<small style="color:#b45309">오늘</small>' : '') + '</td>';
      h += '<td>' + (ex.length ? ex.map(e => '<span class="xo-ex ' + e.kind + '" title="' + esc(e.subj || "") + '">' + esc(shortSchool(e.school)) + (e.grade && e.grade !== "전체" ? ' ' + esc(e.grade.replace("학년", "")) : '') + ' <i>' + KIND[e.kind] + (e.total > 1 ? ' ' + e.nth + '/' + e.total : '') + '</i></span>').join("") : '<span style="color:#b6c0cf">—</span>') + '</td>';
      h += '<td>' + es.map(r => entryHTML(r)).join("") + '<button class="xo-add" data-new="' + d + '">+ 추가</button></td></tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="xo-legend"><span><i class="xo-ex start" style="padding:0 5px">시작</i>시험 시작일</span><span><i class="xo-ex mid" style="padding:0 5px">시험중</i>시험 중(일찍 하교)</span><span><i class="xo-ex end" style="padding:0 5px">종료</i>시험 종료일</span>' +
      '<span><i class="xo-t" style="padding:0 5px">직전보강</i>시험 전날 보강</span><span><i class="xo-t t보강" style="padding:0 5px">보강</i>쉰 수업을 대신하는 수업</span><span><i class="xo-t t행사" style="padding:0 5px">설명회·행사</i>수업일지에 안 잡힘</span><span><i class="xo-t t휴강" style="padding:0 5px">휴강</i>그 날 그 반 수업 없음</span><span><i class="xo-t t정규" style="padding:0 5px">정규</i>연휴여도 평소대로</span>' +
      '<span>강의실이 <b style="color:#92400e">자동 제안</b>이면 아직 저장 안 된 것 — [확정]을 눌러야 요일 강의실표에 고정됩니다.</span></div>';
    host.innerHTML = h;
  }

  /* ---------- 요일별 탭 배너 ---------- */
  let overlayDate = null;
  function datesOfDow(day) { return datesIn(period()).filter(d => dowOf(d) === day); }
  function renderBanner() {
    const P = period(), day = bannerDay;
    const ds = datesOfDow(day);
    if (!ds.length) { bannerHost.innerHTML = ""; return; }
    if (overlayDate && dowOf(overlayDate) !== day) overlayDate = null;
    let h = '<div class="xo-ban"><b>월간 시간표</b> ' + monthNavHTML() + ' — 이 표는 기본 시간표입니다. ' + day + '요일 날짜를 누르면 그 날 일정(직전보강·보강·휴강)을 아래 표에 덧입혀 보여줍니다. ' +
      '<span style="color:#92400e">빗금 블록 = 추가 수업, 흐린 블록 = 그 날 휴강</span>' +
      '<div class="dates"><span class="dch' + (!overlayDate ? ' on' : '') + '" data-ov="">평소 시간표</span>' +
      ds.map(d => { const n = entriesOn(d).length, hn = holidayOf(d); return '<span class="dch' + (overlayDate === d ? ' on' : '') + '" data-ov="' + d + '">' + mdOf(d) + (hn ? ' <small>' + esc(hn) + '</small>' : '') + (n ? ' <small>일정 ' + n + '</small>' : '') + '</span>'; }).join("") + '</div>';
    if (overlayDate) {
      const es = entriesOn(overlayDate), hn = holidayOf(overlayDate);
      h += '<ul>' + (hn ? '<li class="c">' + esc(hn) + ' — 공휴일. 정규 수업은 원장 지시가 있을 때만(“정규” 항목) 진행합니다.</li>' : '') +
        (es.length ? es.map(r => '<li>' + entryHTML(r, { noAct: true }).replace(/^<div class="xo-e[^>]*>/, '<div class="xo-e" style="border:0;background:none;padding:0;margin:0">') + '</li>').join("") : '<li>이 날 추가 일정 없음 — 평소 시간표대로.</li>') + '</ul>';
    }
    h += '</div>';
    bannerHost.innerHTML = h;
  }

  /* ---------- 입력 폼 ---------- */
  /* p(선택) = 새 항목 미리 채우기 {t, who, school, subjects, slots, memo, course_id, course_ids} — 🔔 목록의 「직보 넣기」가 쓴다 */
  function openForm(r, d, p) {
    p = p || {};
    const b = r ? body(r) : {}; const tm = r ? timeOf(r) : (p.slots ? timeOf(p) : { start: null, end: null });
    const who0 = r ? r.who : p.who, school0 = r ? r.school : p.school, subj0 = r ? r.subjects : p.subjects, memo0 = r ? b.memo : p.memo;
    const teachers = (dep.teachers || []).map(t => t.name), g0 = b.ground || {};
    const roomsOpt = (dep.rooms || []).map(x => '<option value="' + esc(x.key) + '"' + (r && r.room === x.key ? ' selected' : '') + '>' + esc(x.label) + '</option>').join("");
    const back = document.createElement("div"); back.className = "xo-back";
    back.innerHTML = '<div class="xo-modal"><div class="hd"><span>' + (r ? '일정 수정' : '일정 추가') + '</span><button data-x>✕</button></div>' +
      '<div class="bd">' +
      '<label>날짜<input type="date" name="d" value="' + esc(r ? r.d : d) + '"></label>' +
      '<label>종류<select name="t">' + TYPES.map(x => '<option value="' + x + '"' + ((r ? typeOf(r) : (p.t || "직보")) === x ? ' selected' : '') + '>' + typeLabel(x) + '</option>').join("") + '</select></label>' +
      '<label>강사<select name="who"><option value="">(전체/없음)</option>' + teachers.map(n => '<option' + (who0 === n ? ' selected' : '') + '>' + esc(n) + '</option>').join("") + '</select></label>' +
      '<label>수업명 (자유 입력)<input name="school" placeholder="예: 미강중3 영어 보강 · 윤슬중3 · 설명회 1부" value="' + esc(school0 || "") + '"></label>' +
      '<label>과목<input name="subjects" placeholder="예: 국어" value="' + esc(subj0 || "") + '"></label>' +
      '<label>강의실<select name="room"><option value="">자동 제안</option>' + roomsOpt + '</select></label>' +
      '<label>시작<input type="time" name="s" step="600" value="' + (tm.start != null ? fmt(tm.start) : "") + '"></label>' +
      '<label>종료<input type="time" name="e" step="600" value="' + (tm.end != null && !tm.endGuessed ? fmt(tm.end) : "") + '"></label>' +
      '<label class="w">메모<textarea name="memo" placeholder="예: 원장 전달 — 26(토) 정규수업 유지">' + esc(memo0 || "") + '</textarea></label>' +
      '<div class="xo-ground" id="xoGround" style="display:none"><div><b>누가 휴강이라고 했나요?</b> 적은 말에 있는 학년만 휴강합니다. 학생 이름은 빼 주세요.</div>' +
      '<label>말한 사람<input name="g_who" maxlength="20" placeholder="예: 원장님" value="' + esc(g0.who || "") + '"></label>' +
      '<label>말한 날<input type="date" name="g_at" value="' + esc(g0.at || "") + '"></label>' +
      '<label class="w">들은 말 그대로<textarea name="g_quote" maxlength="300" placeholder="예: 25일 26일 휴강은 중등만 해당돼">' + esc(g0.quote || "") + '</textarea></label>' +
      '<label class="sure"><input type="checkbox" name="g_sure">묻는 말이 아니라 정한 말입니다</label></div>' +
      '<div class="hint" id="xoHint"></div>' +
      '</div><div class="ft">' + (r ? '<button class="d" data-del>삭제</button>' : '') + '<button data-x>취소</button><button class="p" data-save>저장</button></div></div>';
    document.body.appendChild(back);
    const q = n => back.querySelector('[name="' + n + '"]');
    const hint = back.querySelector("#xoHint");
    function draft() {
      const s = q("s").value, e = q("e").value;
      return { id: r ? r.id : null, d: q("d").value, t: q("t").value, who: q("who").value, school: q("school").value.trim(), subjects: q("subjects").value.trim(),
               slots: s ? (s + (e ? "-" + e : "")) : "", room: q("room").value, memo: q("memo").value.trim(),
               ground: { who: q("g_who").value.trim(), at: q("g_at").value, quote: q("g_quote").value.trim(), sure: q("g_sure").checked },
               course_id: r ? body(r).course_id : p.course_id, course_ids: r ? body(r).course_ids : p.course_ids };
    }
    if (!r && p.who && p.slots) q("room").value = suggestRoom({ d, who: p.who, slots: p.slots }, true);   // 미리 채운 직보는 빈 방까지 골라 둔다(원장이 바꿀 수 있음)
    /* 휴강이 걸리는 반을 학년과 함께 다 보여 주고, 들은 말에 있는 학년 밖의 반이 하나라도 섞이면 막는다 */
    function offCheck(o) {
      const all = (dep.getCourses ? dep.getCourses() : []) || [];
      const { hits, sc, bad } = o.t === "휴강" ? offTargets(o) : { hits: all, sc: G.groundScope(o.ground.quote), bad: "" };
      const why = G.groundProblem(o.ground, todayISO()) || (o.ground.sure || sameOff(o, r) ? "" : ASK_SURE), nm = nameWithGrade;
      let text = (o.t === "휴강" ? "→ 휴강이 걸리는 반 " + hits.length + "개: " + (hits.map(nm).join(" / ") || "없음 — 반 표기를 확인하세요(예: 윤슬중3 · 중3)") : "→ 전체 휴강") + "\n들은 말에서 읽은 학년: " + (o.ground.quote ? G.scopeText(sc) || "학년 말이 없음" : "아직 안 적음");
      if (bad) text += "\n⚠ " + bad;
      else if (why) text += "\n⚠ " + why;
      return { bad: !!(bad || why), text, hits, sc };
    }
    function refresh() {
      const o = draft();
      back.querySelector("#xoGround").style.display = needGround(o) ? "" : "none";
      if (!o.d) { hint.className = "hint bad"; hint.textContent = "날짜를 고르세요."; return; }
      const hn = holidayOf(o.d); const ex = examsOf(o.d);
      let msg = mdOf(o.d) + "(" + dowOf(o.d) + ")" + (hn ? " · 🔴 " + hn : "") + (ex.length ? " · 시험: " + ex.map(e => shortSchool(e.school) + " " + KIND[e.kind]).join(", ") : "");
      msg += " · " + TYPE_HELP[o.t];
      const P = period();
      if (o.d < P.start || o.d > P.end) msg += "\n다른 달 날짜입니다 — 저장한 뒤 그 달로 넘어가면 보입니다.";
      const s0 = q("s").value, e0 = q("e").value;
      if (s0 && e0 && toMin(e0) <= toMin(s0)) { hint.className = "hint bad"; hint.textContent = msg + "\n⚠ 종료 시각이 시작보다 빠르거나 같습니다."; return; }
      const fake = { id: o.id, d: o.d, who: o.who, school: o.school, subjects: o.subjects, slots: o.slots, room: o.room, body: JSON.stringify({ t: o.t }) };
      if (["휴강", "정규", "보류"].indexOf(o.t) >= 0 && o.who && o.school) {
        if (o.t === "휴강") { const c = offCheck(o); hint.className = c.bad ? "hint bad" : "hint"; hint.textContent = msg + "\n" + c.text; return; }
        const hits = matchedCourses(fake);
        msg += hits.strong.length ? "\n→ 이 항목이 가리키는 강좌 " + hits.strong.length + "개: " + hits.strong.map(c => c.course_name).join(" / ")
             : (hits.weak.length ? "\n→ 학교 혼합반 " + hits.weak.length + "개: " + hits.weak.map(c => c.course_name).join(" / ") + " (다른 학교 학생은 수업하므로 강의실은 그대로 잡아 둡니다)"
             : "\n⚠ 일치하는 강좌 없음 — 반 표기를 확인하세요 (예: 윤슬중3 · 미강고1 · 중3). 이대로 저장하면 휴강이 강의실 계산에 반영되지 않습니다.");
      }
      if (TEMP_TYPES.indexOf(o.t) >= 0 && timeOf(fake).start != null) {
        const rm = o.room || suggestRoom(fake, true);
        const cf = rm ? conflictsOf(fake, rm) : [];
        msg += "\n강의실: " + (rm ? roomLabel(rm) + (o.room ? "" : " (자동 제안)") : "빈 방 없음");
        if (cf.length) { hint.className = "hint bad"; hint.textContent = msg + "\n⚠ 겹침: " + cf.map(c => c.name + " [" + c.teacher + "] " + fmt(c.start) + "~" + fmt(c.end)).join(" / "); return; }
      } else if (["직보", "보강", "행사"].indexOf(o.t) >= 0 && timeOf(fake).start == null) msg += "\n시작 시각을 넣어야 강의실 겹침을 확인할 수 있습니다.";
      hint.className = "hint"; hint.textContent = msg;
    }
    hint.style.whiteSpace = "pre-line";
    back.addEventListener("input", e => {
      if (["g_who", "g_at", "g_quote"].indexOf(e.target.name) >= 0) q("g_sure").checked = false;   // 들은 말을 고치면 다시 확인
      refresh();
    }); back.addEventListener("change", e => {
      if (e.target.name === "who") { const t = (dep.teachers || []).find(x => x.name === e.target.value); if (t && !q("subjects").value) q("subjects").value = t.subject || ""; }
      refresh();
    });
    refresh();
    back.addEventListener("click", async e => {
      if (e.target.closest("[data-x]") || e.target === back) { back.remove(); return; }
      if (e.target.closest("[data-del]")) { if (!confirm("이 임시 일정을 지울까요?")) return; try { await remove(r.id); back.remove(); } catch (err) { alert("삭제 실패: " + err.message); } return; }
      if (e.target.closest("[data-save]")) {
        const o = draft();
        if (!o.d) return alert("날짜를 고르세요.");
        if (["메모", "행사"].indexOf(o.t) < 0 && !o.who) return alert("강사를 고르세요.");
        if (["직보", "보강", "휴강", "정규", "보류", "행사"].indexOf(o.t) >= 0 && !o.school) return alert("수업명을 적어주세요. 예: 윤슬중3 · 설명회 1부");
        if (["직보", "보강", "행사"].indexOf(o.t) >= 0 && !o.slots) return alert(typeLabel(o.t) + "은 시작 시각이 필요합니다.");
        const s1 = q("s").value, e1 = q("e").value;
        if (s1 && e1 && toMin(e1) <= toMin(s1)) return alert("종료 시각이 시작보다 빠르거나 같습니다. 종료 시각을 고쳐주세요.");
        if (o.t === "휴강" && o.who && !matchedCourses({ d: o.d, who: o.who, school: o.school }).any.length &&
            !confirm("'" + o.school + "' 과 일치하는 " + o.who + " 선생님 강좌가 없습니다.\n이대로 저장하면 휴강이 강의실 계산에 반영되지 않습니다. 그래도 저장할까요?")) return;
        if (needGround(o)) {
          const c = offCheck(o); if (c.bad) return alert(c.text);
          if (!confirm(mdOf(o.d) + "(" + dowOf(o.d) + ") 휴강으로 저장할까요?\n" + c.text)) return;
        }
        try { await save(o); back.remove(); } catch (err) { alert("저장 실패: " + err.message); }
      }
    });
  }

  /* ---------- 이벤트 ---------- */
  function wire(el) {
    el.addEventListener("click", async e => {
      const mn = e.target.closest("[data-month]"); if (mn) { const k = +mn.dataset.month; try { await setMonth(k ? shiftYM(period().ym, k) : null); } catch (err) { alert("달을 옮기지 못했습니다: " + err.message); } return; }
      const n = e.target.closest("[data-new]"); if (n) { openForm(null, n.dataset.new); return; }
      const ed = e.target.closest("[data-edit]"); if (ed) { const r = rows.find(x => x.id === ed.dataset.edit); if (r) openForm(r); return; }
      const fx = e.target.closest("[data-fix]"); if (fx) { const r = rows.find(x => x.id === fx.dataset.fix); if (!r) return; try { await save({ id: r.id, d: r.d, t: typeOf(r), who: r.who, school: r.school, subjects: r.subjects, slots: r.slots, room: fx.dataset.room, memo: body(r).memo, course_id: body(r).course_id, course_ids: body(r).course_ids, ground: body(r).ground }); } catch (err) { alert("저장 실패: " + err.message); } return; }
      const dl = e.target.closest("[data-del]"); if (dl) { if (!confirm("이 임시 일정을 지울까요?")) return; try { await remove(dl.dataset.del); } catch (err) { alert("삭제 실패: " + err.message); } return; }
      const ov = e.target.closest("[data-ov]"); if (ov) { overlayDate = ov.dataset.ov || null; renderBanner(); if (dep.onOverlay) dep.onOverlay(overlayDate); return; }
    });
  }

  /* ---------- 진입 ---------- */
  function init(o) { dep = o; css(); }
  async function mountTable(el) {
    if (!el) return; host = el; css();
    if (!booted) { booted = true; host.innerHTML = '<div style="padding:18px;color:#5F6B80;font-size:13px">월간 시간표 불러오는 중…</div>'; await load(); wire(host); }
    renderTable();
  }
  async function mountDayBanner(el, day) {
    if (!el) return; bannerHost = el; bannerDay = day; css();
    if (!booted) { booted = true; await load(); }
    if (!bannerHost._wired) { wire(bannerHost); bannerHost._wired = true; }
    renderBanner();
  }
  return { init, mountTable, mountDayBanner, load, render, period, setView, setMonth, shiftYM, monthNavHTML, typeLabel, clusters, datesIn, entriesOn, blocksFor, offCourseIds, allOffThatDay, keepCourseIds,
           entriesHTML, entryOneHTML, examsOf, holidayOf, conflictsOf, suggestRoom, assignForDate, setRoomOverride, save, setOff, setTempRoom, typeOf, body, openForm, remove, wire,
           get overlayDate() { return overlayDate; }, get rows() { return rows; } };
})();
