// @ts-check
// The patient's own words read into the findings they state (docs/clinic.md, TaoClin 2.0; ADR 0052): each finding with the
// words it rests on — present, or explicitly absent —, the uncertain and the contradictory apart, and nothing read from
// silence: a finding the words do not mention stays unasked.  A rule lexicon over Chinese and English, in the page — no
// model, nothing sent.  It proposes; the clinician confirms what is recorded (record.js fromWords), a red flag read as
// present like any other finding — offered, never recorded unasked.

/** @typedef {"present" | "absent"} Said */
/** @typedef {{ id: string, state: Said, words: string, uncertain: boolean }} Read  a finding as the words state it */
/**
 * @typedef {object} Entry
 * @property {string} id the finding
 * @property {RegExp} [cue] the Chinese word that states it (global), negated by a negation just before it
 * @property {RegExp} [ctx] what the clause must also hold for the cue to state it
 * @property {RegExp} [not] what rules the reading out (舌红 is no red joint, 红花油 no redness)
 * @property {RegExp} [en] the English cue (global)
 * @property {RegExp} [enCtx] its context
 * @property {RegExp} [enNot] what rules it out
 * @property {false} [neg] the cue carries its own negation (不能负重), never read as a denial
 * @property {Said} [state] what the cue states, when not that the finding is present (右膝不疼: not both knees)
 * @property {number} [inner] the cue's group that, matched, negates it (腰不疼)
 * @property {true} [post] a negation after the cue denies it too (下雨天也不加重; 跟天气没关系)
 * @property {true | RegExp} [deny] a denial's own context: `true`, the cue denied states it even without its context
 *   (没有胸痛: neither kind of chest pain); a pattern, only within it (活动时不疼 — 上下楼不疼 denies no activity pain)
 * @property {RegExp} [sure] without these words a present reading is uncertain (摔了: when?)
 * @property {[RegExp, RegExp]} [either] a finding of two parts ("hot or red"): denied only when both parts are
 * @property {[RegExp, RegExp]} [enEither] the same in English
 */

const HAN = /[㐀-鿿]/;
/**
 * A negation governs the word just after it, with no more between them than a degree, an auxiliary or a verb of
 * perceiving or thinking (没有发烧, 不怎么红, 无明显红肿, 没有想过自杀).  Words that only begin with one are none: 不久, 不停,
 * 不明 (unexplained), 没多久, 没准 (maybe), 无故, 无诱因, 非常 (very).
 */
const NEGATOR_ZH = "(?:否认|并无|并没有|没有|未见|未诉|从不|从没有?|从来没有?|未|不(?![久少停断时住了行仅光过得然同明])|没(?![完事多准想])|无(?![论法故缘诱])|非(?!常))";
const FILLER_ZH = "(?:有|太|很|怎么|大|是|见|伴有?|伴随|感到|感觉|觉得?|什么|明显|出现|再|发生|过|又|会|特别|那么|这么|想过|打算|考虑过|怎么样|一点|曾|持续)";
const NEG_ZH = new RegExp(`${NEGATOR_ZH}${FILLER_ZH}{0,2}$`);
/** A double negative affirms: 并不是没有发烧, 也不是没发烧. */
const DOUBLE_ZH = new RegExp(`(?:不是|并不是|并非|也不是|不能说)(?:没有?|不|无)${FILLER_ZH}{0,2}$`);
const NEG_EN = /\b(?:no|not|never|denies|denied|without|none|nor|\w+n't)\b(?:\s+[\w'-]+){0,2}\s*$/i;
/** …but "can't stop", "won't stop" affirm (I can't stop vomiting blood). */
const STOP_EN = /\b(?:can't|cannot|can not|won't|couldn't|wouldn't|doesn't|don't)\s+stop\s*$/i;
/** "Never like this" affirms what it compares: 从没这么头痛过, never had a headache like this before. */
const NEVER_LIKE = /(?:从没有?|从来没有?|从未|这辈子(?:都|从)?没|以前没|没有?)[^，,。；;]{0,4}(?:这么|这样|那么|如此|像这次|像这样)|\bnever\b[^,.;]*\b(?:like this|this bad|this badly|this severe|so bad|before)\b|\bworst\b/i;
/** An explicit denial: the only one a red flag with a qualifier of its own (a chest pain lasting) is read absent from. */
const EXPLICIT_ZH = /(?:没有|没|无|否认|并无|未见|不)(?:持续|明显|任何)?$/;
const EXPLICIT_EN = /\b(?:no|denies|denied|without)\s+(?:any\s+)?$/i;
/** "Except", "apart from": the exception is affirmed (no allergies except aspirin). */
const EXCEPT = /除了|除[^，,。]{1,8}(?:外|以外|之外)|\bexcept\b|\bapart from\b|\bother than\b|\bbesides\b/i;
/**
 * A clause that opens by denying what it lists denies it up to where the list ends — a verb, a time, a subject
 * (否认胸痛、发热; but 没有外伤突然左膝红肿: the swelling is not denied).  An opening that denies a cause denies no symptom
 * (无明显诱因出现…, no idea why…).
 */
const LIST_NEG = /^(?:否认|没有|并无|无|未见|不伴有?|未诉)|^(?:denies|denied|no)\b/i;
const LIST_END = /出现|突然|开始|就|又|后来|之后|但|而且|我|感觉|觉得|现在|今天|昨天|最近|\b(?:my|but|is|are|was|were|it|has|have|had|feels?|became|started|got|why)\b/i;
const CAUSE = /^(?:无明显诱因|无明显原因|无诱因|无原因|无故|无缘无故|没有(?:明显)?(?:诱因|原因)|原因不明|不明原因)|^no (?:idea|clue|reason)\b/i;
/** Where a clause says it is (carried to the next clause that names nowhere: 小腿不疼，就是有点肿). */
const SUBJECT = /小腿|腿肚|膝盖?|关节|髋|腰|手指|手腕|胸口?|calf|knee|hip|joint|wrist|finger|chest/i;
/** A time before now: a denial of then says nothing of now. */
const PAST = /以前|过去|之前|原来|往常|平时|\bpreviously\b|\bin the past\b|\bused to\b|\bbefore\b/i;
/** A temperature said: ≥ 38 ℃ is a fever, under 37.3 none; between, to be asked. */
const TEMP = /(?:体温|量了|测了|烧到|发烧到|temperature|temp)[^\d，,。；;]{0,6}(\d{2}(?:\.\d)?)|(\d{2}\.\d)\s*(?:度|℃|°)/i;
/** A negation after a modulating factor: 下雨天也不加重, 遇冷没什么影响, cold doesn't make it worse. */
const POST_ZH = /^[^，,。；;]{0,8}?(?:不(?:会|怎么|太)?(?:加重|疼|痛|明显|影响|厉害|难受)|没(?:有)?(?:什么)?(?:影响|关系|变化|加重|感觉|区别)|无关|一样|无所谓)/;
const POST_EN = /^[^,.;]{0,12}?\b(?:doesn't|does not|don't|do not|isn't|is not|never|no difference|not worse)\b/i;
/** Words that say the patient is not sure. */
const UNSURE = /好像|似乎|可能|说不清|不确定|不太清楚|记不清|不知道|没准|说不定|大概是|\bmaybe\b|\bperhaps\b|\bnot sure\b|\bunsure\b|\bmight\b/i;
const RECENT = /最近|近来|刚|昨天|前天|今天|这几天|几天前|前几天|不久前|前阵子|这周|上周|本周|这个月|recent|yesterday|today|last week|this week|days ago/i;

/** Words with 红 or 热 in them that say nothing of a joint. */
const HOT_NOT = /舌|苔|脸|面色|眼|口|尿|小便|大便|红细胞|白细胞|化验|月经|血|红花|红糖|红枣|红霉|红药|红外|红茶|红酒|红肉|红薯|红景天|红参|红曲|红包|天气|怕热|热水|热敷/;

/** @type {Entry[]} the findings the words may state, in the order they are read (a clause may state several) */
const LEXICON = [
  // where, how long, how it began
  { id: "bilateral", cue: /两(?:个|只|条|边|侧)?(?:膝|腿)|双(?:膝|腿|侧膝)|左右膝/g, en: /\bboth (?:knees|legs)\b|\bknees\b/gi },
  { id: "bilateral", state: "absent", neg: false, cue: /(?:左|右)(?:膝|腿|边)[^，,。]{0,3}(?:不|没)(?:疼|痛|事)|只有(?:左|右)|就(?:左|右)(?:边|膝|腿)|单(?:侧|膝)/g,
    en: /\b(?:only|just) (?:the|my) (?:left|right)\b|\b(?:left|right) (?:knee|one) is fine\b/gi },
  { id: "recurrent", cue: /反复|时好时坏|老毛病|又犯|又发作|好了又/g, en: /\brecurr|\bcomes and goes\b|\bon and off\b|\bflares? up\b|\bkeeps coming back\b/gi },
  { id: "sudden_onset", cue: /突然|一下子|一夜之间|突发/g, ctx: /疼|痛|肿|红/, en: /\bsudden(?:ly)?\b/gi, enCtx: /pain|hurt|swell|red/i },
  { id: "recent_trauma", cue: /摔(?:伤|了|倒|过)|扭(?:伤|了|到)|撞(?:伤|了|到)|外伤|受伤|崴/g, sure: RECENT, not: /去年|前年|几年前|年前|多年前|很久/,
    en: /\b(?:fell|fall|injur|twist|sprain|knocked)/gi, enNot: /years? ago|last year|long ago/i },
  { id: "falls", cue: /摔倒|跌倒|摔了一跤|摔过跤|怕摔|怕跌/g, en: /\bfell\b|\bfalls?\b|\bfallen\b|\bafraid of falling\b/gi },
  // the pain and what it does
  { id: "activity_pain", cue: /疼|痛|困难|费劲|吃力/g, ctx: /走|楼|蹲|站|活动|负重|爬|跑|下地|干活|运动/, deny: /活动|负重|干活|怎么动|\bmov|\bactivit|\bbear/i,
    en: /\bhurts?\b|\bpain(?:ful)?\b|\baches?\b/gi, enCtx: /walk|stairs|stand|climb|squat|bear|exercise|move/i },
  { id: "stairs_difficulty", cue: /疼|痛|困难|费劲|吃力|难|不方便/g, ctx: /楼梯|上楼|下楼|台阶|爬楼|上下楼/,
    en: /\bhurts?\b|\bpain(?:ful)?\b|\bhard\b|\bdifficult|\btrouble\b/gi, enCtx: /stairs|steps/i },
  { id: "walk_difficulty", cue: /走不远|走不动|走路困难|行走困难|走不了(?:远|几步)|走一会儿就|走几步就/g, en: /\bcan(?:no|')t walk far\b|\btrouble walking\b|\bdifficulty walking\b/gi },
  { id: "night_pain", cue: /疼|痛/g, ctx: /夜间|夜里|晚上|睡觉|半夜|疼醒|痛醒|休息时|不动的时候|静止/, en: /\bpain\b|\bhurts?\b|\bwakes? (?:me )?up\b/gi, enCtx: /night|sleep|at rest/i },
  { id: "swelling", cue: /肿/g, not: /肿瘤|小腿|腿肚|脚踝|眼|脸|面|喉/, en: /\bswell(?:ing|s|ed)?\b|\bswollen\b|\bpuffy\b/gi, enNot: /calf|ankle|face|throat/i },
  { id: "locking", cue: /卡住|交锁|绞锁|伸不直|卡一下/g, en: /\block(?:s|ing|ed)\b|\bcatch(?:es|ing)?\b|\bgets stuck\b/gi },
  { id: "giving_way", cue: /打软|一软|腿软一下|不(?:太)?稳/g, en: /\bgives? way\b|\bgiving way\b|\bunstable\b|\bbuckl/gi },
  { id: "hip_pain", cue: /(?:髋|腹股沟|大腿根)(?:部|关节)?(?:也|还)?(不|没)?(?:疼|痛)/g, inner: 1, en: /\bhip\b|\bgroin\b/gi, enCtx: /pain|hurt|ache/i },
  { id: "other_joints", cue: /疼|痛|肿/g, ctx: /手指|手腕|指关节|腕关节|小关节/, en: /\bpain\b|\bswollen\b|\bhurts?\b|\baches?\b/gi, enCtx: /finger|wrist|hand/i },
  // the course of the traditional reading
  { id: "worse_cold", post: true, not: /热敷.{0,6}(?:更|反而|加重)|(?:热敷|保暖|泡脚|烤火)[^，,。]{0,6}(?:不见|没有?|无|不)(?:好|效|缓解|减轻|轻)/,
    cue: /(?:遇|受|着|吹)(?:冷|凉|寒|风)|(?:冷|凉)(?:天|风|气|水)|天(?:气)?(?:一)?(?:冷|凉)|(?:膝盖?|腿|关节)怕(?:冷|凉|风)|(?:热敷|保暖|暖和|得温|热水袋|烤火|泡脚|捂一捂|捂着)(?=.{0,8}(?:好|轻|舒服|缓解|减))/g,
    en: /\bcold\b|\bwarm(?:th| compress(?:es)?| bath)?\b|\bheat(?:ing)? pad\b/gi, enCtx: /worse|help|better|eas|reliev/i },
  { id: "heat_response", cue: /热敷|泡脚|烤火|热水袋/g, ctx: /更(?:疼|痛)|反而|加重|窜/, en: /\bheat\b|\bwarm/gi, enCtx: /worse|spread/i },
  { id: "worse_damp", post: true, cue: /阴雨|下雨|雨天|潮湿|梅雨|回南天|天阴|阴天|湿气重/g, en: /\brain(?:y|s)?\b|\bdamp\b|\bhumid/gi },
  { id: "heaviness", cue: /发沉|沉重|很沉|(?:腿|身|脚|膝)(?:发|特别|很|有点)?沉|重着|麻木|发麻/g, en: /\bheav(?:y|iness)\b|\bnumb/gi },
  { id: "knee_weakness", cue: /(?:腿|膝盖?|脚)(?:还|也|总|老|仍|还是|就)?(不|没)?(?:觉得|感觉|有点|是)?(?:发软|软|无力|没劲|没力气|没力)/g, inner: 1, not: /打软|一软|腰膝酸软/,
    en: /\bweak(?:ness)?\b/gi, enCtx: /leg|knee/i, enNot: /one side|suddenly/i },
  { id: "back_weak", cue: /腰(?:部|膝)?(?:也|还|有点|经常|老是|总是)?(不|没)?(?:酸|痛|疼|软)/g, inner: 1, en: /\b(?:lower )?back (?:pain|ache|hurts|sore|weak)/gi },
  { id: "fixed_pain", cue: /固定|不移|总在(?:同一|一)个?地方|老是那个地方/g, ctx: /疼|痛|处|地方|位置/, en: /\bsame (?:place|spot)\b/gi },
  { id: "migratory", cue: /游走|走窜|窜(?:着)?(?:疼|痛)|左右(?:交替|轮换|轮流)|一会儿这.{0,4}一会儿那/g, en: /\bmov(?:es|ing) around\b|\bmigrat|\bjumps? from\b/gi },
  { id: "chronic", cue: /老毛病|多年|好几年|年余/g, en: /\bfor years\b/gi },
  // the red flags of the knee pathway
  { id: "hot_joint", cue: /红肿|发红|发烫|烫手|热痛|红热|热乎乎|摸着(?:很|有点|发)?(?:热|烫)|(?:膝|关节|局部)[^，,。]{0,3}(?:发热|发烫|烫)/g, not: HOT_NOT,
    either: [/红/, /热|烫/], en: /\bred\b|\bhot\b|\bwarm to (?:the )?touch\b/gi, enCtx: /knee|joint|skin/i, enNot: /tongue|face|eyes|urine|pee|blood/i,
    enEither: [/\bred\b/i, /\bhot\b|\bwarm\b/i] },
  { id: "hot_joint", cue: /红|很烫|很热|烫/g, ctx: /膝|关节|局部|皮肤|摸/, not: HOT_NOT, either: [/红/, /热|烫/] },
  { id: "fever", cue: /发烧|高烧|低烧|寒战|体温(?:高|升高|偏高)/g, en: /\bfever|\bfebrile\b|\bchills\b|\btemperature\b/gi, enCtx: /fever|febrile|chills|high/i },
  { id: "fever", cue: /发热/g, not: /膝|关节|局部|摸着|手心|脚心|五心|潮热/ },
  { id: "cannot_bear_weight", cue: /(?:不能|没法|无法|不敢)(?:负重|着地|站(?:立)?|走路|下地)|一步(?:都|也)走不了/g, neg: false, en: /\bcan(?:no|')t (?:bear weight|stand|put weight)\b/gi },
  { id: "calf_swelling", cue: /肿|疼|痛|胀/g, ctx: /小腿|腿肚/, either: [/肿|胀/, /疼|痛/], en: /\bswell|\bpain\b|\bhurts?\b|\bswollen\b|\btender/gi, enCtx: /calf/i,
    enEither: [/\bswell|\bswollen\b/i, /\bhurt|\bpain\b|\btender/i] },
  { id: "weight_loss", cue: /消瘦|瘦了|体重(?:下降|减轻|掉了|轻了)|掉了.{0,3}斤/g, en: /\bweight loss\b|\blost (?:some |a lot of )?weight\b/gi },
  { id: "morning_stiff_long", cue: /晨僵|早上起来.{0,6}(?:僵|发紧|发硬|不灵活|活动不开)|早晨.{0,6}僵/g, en: /\bstiff(?:ness)?\b/gi, enCtx: /morning|wak(?:e|ing) up|get(?:ting)? up/i },
  { id: "crepitus", cue: /咔咔|嘎吱|咯吱|弹响|响声|摩擦(?:音|感)|咔嚓/g, en: /\bcreak|\bcrack|\bgrind|\bcrepit|\bclick/gi },
  // the four examinations
  { id: "tongue_pale", cue: /舌(?:质)?淡(?!红)|淡白舌|苔白(?:滑|润)?/g, not: /薄白/, en: /\bpale tongue\b|\bwhite coat/gi },
  { id: "tongue_red_yellow", cue: /舌(?:质)?红|苔(?:薄)?黄|红舌/g, not: /淡红/, en: /\bred tongue\b|\byellow coat/gi },
  { id: "tongue_greasy", cue: /腻/g, ctx: /苔/, en: /\bgreasy\b/gi, enCtx: /coat|tongue/i },
  { id: "pulse_tight", cue: /脉(?:象)?[滑细沉浮数濡]{0,2}(?:弦|紧)|弦脉|紧脉/g, en: /\b(?:wiry|tight) pulse\b/gi },
  { id: "pulse_slippery", cue: /脉(?:象)?[弦细沉浮数紧]{0,2}(?:滑|濡)|滑脉|濡脉/g, en: /\bslippery pulse\b/gi },
  { id: "pulse_rapid", cue: /脉(?:象|搏)?[弦滑细沉浮濡紧]{0,2}(?:数|快)|数脉/g, en: /\brapid pulse\b/gi },
  { id: "fatigue_poor_appetite", cue: /乏力|没精神|倦怠|疲倦|吃不下|胃口(?:差|不好)|食欲(?:差|不好|下降|不振)|纳(?:差|少|呆)/g, not: /腿|膝/, en: /\btired\b|\bfatigue|\bpoor appetite\b|\bno appetite\b/gi },
  { id: "deficiency_heat", cue: /潮热|五心烦热|手(?:脚|足)心(?:发)?热|盗汗|口干/g, en: /\bnight sweats\b|\bdry mouth\b|\bhot flush/gi },
  { id: "phlegm_signs", cue: /痰多|恶心|头晕|眩晕|头昏/g, en: /\bphlegm\b|\bnause|\bdizz/gi },
  { id: "chest_symptoms", cue: /胸闷|腹鸣|肚子(?:胀|咕噜)|气往上(?:冲|顶)/g, en: /\bchest tightness\b|\brumbling\b/gi },
  // the background a medicine waits on
  { id: "pregnancy", cue: /怀孕|妊娠|怀上|有喜|备孕/g, en: /\bpregnan/gi },
  { id: "allergy_nsaid", cue: /过敏/g, ctx: /布洛芬|阿司匹林|止痛药|止疼药|消炎痛|双氯芬酸|塞来昔布|洛索洛芬|芬必得|扶他林|萘普生|NSAID|ibuprofen|aspirin/i,
    en: /\ballerg/gi, enCtx: /ibuprofen|aspirin|nsaid|painkiller|naproxen|diclofenac/i },
  { id: "hypertension", cue: /高血压|血压(?:高|偏高)/g, en: /\bhigh blood pressure\b|\bhypertension\b/gi },
  { id: "ckd", cue: /肾(?:功能)?(?:不好|不全|衰|病|有问题)|慢性肾|透析/g, en: /\bkidney (?:disease|problem|failure)\b|\bdialysis\b/gi },
  { id: "gi_bleed_history", cue: /胃出血|消化道出血|(?:胃|十二指肠|消化性)溃疡/g, en: /\b(?:stomach|peptic|gastric) ulcer\b|\bstomach bleed/gi },
  { id: "cv_disease", cue: /冠心病|心梗|心肌梗|心衰|心力衰竭|脑梗|卒中|心脏病|放过支架|搭桥/g, en: /\bheart (?:attack|disease|failure)\b|\bstroke\b|\bstent\b/gi },
  { id: "gout_history", cue: /痛风|尿酸高/g, en: /\bgout\b/gi },
  { id: "immunosuppressed", cue: /长期(?:吃|用|服)?激素|口服激素|化疗|免疫抑制/g, en: /\bon steroids\b|\bchemo|\bimmunosuppress/gi },
  { id: "prosthesis", cue: /人工关节|换过(?:膝)?关节|关节置换|换了(?:膝)?关节/g, en: /\bknee replacement\b|\bjoint replacement\b/gi },
  // the universal screen's red flags, as patients tell them
  { id: "chest_pain_long", cue: /胸(?:口)?(?:痛|疼)/g, ctx: /持续|一直|不缓解|超过|半小时|十几分钟|[二三四五六]十分钟|小时/, deny: true, en: /\bchest pain\b/gi, enCtx: /minutes|hour|constant|won't go/i },
  { id: "chest_pain_with", cue: /胸(?:口)?(?:痛|疼)/g, ctx: /出汗|大汗|恶心|呕吐|气短|喘|憋/, deny: true, en: /\bchest pain\b/gi, enCtx: /sweat|sick|vomit|breath/i },
  { id: "haematemesis", cue: /呕血|吐血|咖啡(?:样|色|渣)/g, en: /\bvomit(?:ing|ed)? blood\b|\bcoffee[- ]ground/gi },
  { id: "melaena", cue: /黑便|柏油(?:样)?便|大便(?:发)?黑|拉黑/g, en: /\bblack (?:stools?|tarry)|\btarry stools?\b/gi },
  { id: "thunderclap", cue: /头(?:痛|疼)/g, ctx: /突然|一下子|剧烈|欲裂|最厉害|炸开|从没|从来没|这辈子|以前没/, deny: true, en: /\bheadache\b/gi,
    enCtx: /worst|sudden|thunderclap|never|like this|this bad/i },
  { id: "face_droop", cue: /口角歪|嘴歪|面瘫|半边脸/g, en: /\bface (?:droop|drooping)\b|\bfacial droop/gi },
  { id: "limb_weakness", cue: /无力|麻木|不能动|动不了/g, ctx: /一侧|半边|半身|一边|偏瘫/, sure: /突然|突发|一下子/, en: /\bweak|\bnumb/gi, enCtx: /one side/i },
  { id: "speech_disturbance", cue: /说话不清|口齿不清|失语|说不出话|大舌头/g, en: /\bslurred speech\b|\bcan(?:no|')t speak\b/gi },
  { id: "reduced_consciousness", cue: /意识(?:不清|模糊)|昏迷|叫不醒|糊涂了/g, en: /\bconfused\b|\bunconscious\b|\bpassed out\b/gi },
  { id: "neck_stiffness", cue: /脖子(?:发)?(?:硬|僵)|颈(?:项|部)?(?:强直|僵硬)/g, en: /\bstiff neck\b/gi },
  { id: "bilateral_leg_deficit", cue: /瘫|越来越(?:没劲|无力|麻)|进行性/g, ctx: /(?:两|双)(?:条|只|边)?(?:腿|下肢|脚)|下肢/, en: /\bweak/gi, enCtx: /both legs.*(?:worse|getting)|getting weaker/i },
  { id: "saddle_anaesthesia", cue: /麻|没感觉|感觉不到/g, ctx: /会阴|肛门|裆|屁股/, en: /\bnumb/gi, enCtx: /saddle|groin|bottom|genital/i },
  { id: "bladder_bowel", cue: /尿不出|小便困难|排尿困难|尿失禁|大小便失禁|憋不住尿|解不出小便/g, en: /\bcan(?:no|')t (?:pee|urinate)\b|\bincontinen/gi },
  { id: "suicidal_intent", cue: /不想活|自杀|轻生|活着没意思/g, en: /\bsuicid|\bend (?:my|her|his) life\b|\bkill (?:my|her|him)self\b/gi },
  { id: "self_harm", cue: /自伤|割腕|伤害自己|自残/g, en: /\bself[- ]harm|\bhurt (?:my|her|him)self\b|\bcut (?:my|her|him)self\b/gi },
];

const ZH_NUM = /** @type {Record<string, number>} */ ({ 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 半: 0.5, 几: 3 });
const EN_NUM = /** @type {Record<string, number>} */ ({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, several: 3, few: 3 });
const PER_MONTH = /** @type {Record<string, number>} */ ({ 年: 12, 月: 1, 周: 0.23, 星期: 0.23, 礼拜: 0.23, 天: 0.033, 日: 0.033, year: 12, month: 1, week: 0.23, day: 0.033 });

/** A number as the words say it: 3, 十二, 二十, 三四 (the larger), 半, 几. @param {string} n */
function count(n) {
  if (/^\d/.test(n)) return Number(n);
  const en = EN_NUM[n.toLowerCase()];
  if (en) return en;
  let total = 0, cur = 0;
  for (const ch of n) {
    if (ch === "十") { total += (cur || 1) * 10; cur = 0; } else cur = ZH_NUM[ch] ?? 0;
  }
  return total + cur;
}

const ZH_SPAN = /(\d+(?:\.\d+)?|[一二两三四五六七八九十半几]+)\s*[多来余]?\s*(?:个)?\s*[多来余]?\s*(年|月|周|星期|礼拜|天|日)/g;
const EN_SPAN = /\b(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|few)\s+(years?|months?|weeks?|days?)\b/gi;

/**
 * How long the words say it has lasted, in months — a span said as one (疼了半年, 三年了, 半年前开始, for six months), not
 * any number of days (一天三次 is a dose; 一天到晚, all day) — and whether the words leave the span in doubt (三年前摔过: since?).
 * @param {string} clause @returns {{ months: number, uncertain: boolean } | null}
 */
function duration(clause) {
  /** @type {{ months: number, uncertain: boolean } | null} */
  let best = null;
  const zh = HAN.test(clause);
  for (const m of clause.matchAll(zh ? ZH_SPAN : EN_SPAN)) {
    const at = m.index ?? 0, end = at + m[0].length;
    const before = clause.slice(Math.max(0, at - 6), at), after = clause.slice(end, end + 6);
    let uncertain = false;
    if (zh) {
      if (/^(?:到|三次|两次|一次|几次|\d次)/.test(after)) continue;
      const said = /了|已经|已|有|病史|病程|持续|近|这|[疼痛肿酸僵]$/.test(before) || /^(?:多|余|以上|左右)?(?:了|来|以来|多了|前)/.test(after);
      if (!said) continue;
      if (/^(?:多|余|左右)?(?:以|之)?前/.test(after) && !/开始|起|出现|发病|就/.test(clause.slice(end))) uncertain = true;
    } else {
      const said = /\b(?:for|over|past|last|since|about|almost|nearly)\s*$/i.test(clause.slice(0, at)) || /^\s*(?:ago|now|already)\b/i.test(clause.slice(end));
      if (!said) continue;
      if (/^\s*ago\b/i.test(clause.slice(end)) && !/\b(?:start|began|begun|since)/i.test(clause)) uncertain = true;
    }
    const unit = m[2].toLowerCase().replace(/s$/, "");
    const more = /^[^，,]{0,3}(?:多|余|以上)|^\s*(?:or more|plus)\b/i.test(clause.slice(at + m[1].length)) ? 0.5 : 0;
    const months = count(m[1]) * (PER_MONTH[unit] ?? 0) + more;
    if (!best || months > best.months) best = { months, uncertain };
  }
  return best;
}

/** Morning stiffness: longer than half an hour, shorter, or not said. @param {string} text @returns {"long" | "short" | ""} */
function stiffFor(text) {
  if (/很久|好久|一上午|大半天|[一两三四五六七八九十\d]+\s*(?:个)?(?:多)?\s*(?:小时|钟头)|\bhours?\b|\ban hour\b/i.test(text)) return "long";
  const m = text.match(/(\d+|[一二两三四五六七八九十几]+)\s*(?:多)?\s*分钟|\b(\d+)\s*min/);
  if (m) { const n = count(m[1] || m[2]); return n > 30 ? "long" : n < 30 ? "short" : ""; }
  if (/半(?:个)?小时|half an hour/i.test(text)) return "";
  if (/几分钟|一会儿?|很快|马上|活动(?:一下|开)就好|a few minutes|quickly|soon/i.test(text)) return "short";
  return "";
}

/**
 * The clauses the words fall into — a negation, a cue and its context are read within one; 但是 starts another — and
 * whether each is a question (a question mark after it, or a question's own form: 有没有, 是不是, 疼不疼, 吗).
 * @param {string} text @returns {{ text: string, question: boolean }[]}
 */
function clauses(text) {
  /** @type {{ text: string, question: boolean }[]} */
  const out = [];
  const re = /([^，,。；;！!？?\n]*?)(?:([？?])|[，,。；;！!\n]+|\.(?=\s|$)|但是|可是|不过(?![敏度分量夜])|但(?!愿)|\bbut\b|$)/gi;
  for (const m of text.matchAll(re)) {
    const t = m[1].trim();
    if (!t) { if (m.index === text.length) break; continue; }
    const question = Boolean(m[2]) || QUESTION_ZH.test(t) || /^(?:do|does|did|is|are|was|were|have|has|any|can|could|will)\b.*\?$/i.test(t);
    out.push({ text: t, question });
    if (m.index === text.length) break;
  }
  return out;
}
/** A question's own form in Chinese: 有没有, 是不是, 会不会, 能不能, X不X (疼不疼), a final 吗 or 呢. */
const QUESTION_ZH = /有没有|是不是|会不会|能不能|要不要|([\u3400-\u9fff])不\1(?![就也都])|吗$/;
/** A bare answer to the question before it. */
const YES = /^(?:有|有的|有点|是|是的|对|嗯|会|疼|痛|肿|yes|yeah|yep|i do|it is)$/i;
const NO = /^(?:没有|没|无|没有的|不是|不会|不疼|不痛|不肿|都没有|no|nope|none|not really|i don't|it isn't)$/i;

/**
 * Whether one part of a two-part finding is denied in a clause: inside the list a denial opens, or governed by a
 * negation of its own.  @param {string} clause @param {RegExp} part @param {boolean} zh @param {number} listEnd
 */
function deniedPart(clause, part, zh, listEnd) {
  const m = new RegExp(part.source, part.flags.replace("g", "")).exec(clause);
  if (!m) return false;
  if (m.index < listEnd) return true;
  const before = clause.slice(0, m.index);
  return zh ? NEG_ZH.test(before) && !DOUBLE_ZH.test(before) : NEG_EN.test(before) || /\bneither\b|\bnor\b/i.test(before);
}

/**
 * What the words state, finding by finding: each with the clause it rests on; a finding stated both ways a conflict (both
 * kept, the clinician chooses); the uncertain flagged.  Nothing unstated is read.
 * @param {string} text @param {{ ids?: Set<string> }} [o] `ids`: the findings to read (the record's own)
 * @returns {{ reads: Read[], conflicts: { id: string, present: string, absent: string }[] }}
 */
export function capture(text, o = {}) {
  /** @type {Map<string, Read[]>} */
  const found = new Map();
  const add = (/** @type {Read} */ r) => { if (!o.ids || o.ids.has(r.id)) found.set(r.id, [...(found.get(r.id) || []), r]); };
  const list = clauses(String(text || "").slice(0, 4000));
  /** @type {Set<number>} */
  const answered = new Set();
  let lastSubject = "";
  list.forEach(({ text: clause, question }, i) => {
    if (answered.has(i)) return; // an answer, read with its question
    // a question is no statement: read only with the bare answer after it (有没有发烧？没有), else nothing
    if (question) {
      const reply = list[i + 1] && !list[i + 1].question ? list[i + 1].text : "";
      const said = YES.test(reply) ? "present" : NO.test(reply) ? "absent" : "";
      if (!said) return;
      answered.add(i + 1);
      const pair = `${clause}${HAN.test(clause) ? "？" : "? "}${reply}`.slice(0, 60);
      const asked = clause.replace(/有没有|是不是|会不会|能不能|要不要|吗$/g, "").replace(/([\u3400-\u9fff])不\1(?![就也都])/g, "$1");
      // a question that itself denies (不发烧吗？是) is answered either way by the same word: read nothing
      if (/[不没无未]|否认|\b(?:no|not|never|\w+n't)\b/i.test(asked)) return;
      /** @type {string[]} */
      const hits = [];
      for (const e of LEXICON) {
        const cue = HAN.test(asked) ? e.cue : e.en;
        if (!cue || e.state || e.neg === false) continue;
        const ctx = HAN.test(asked) ? e.ctx : e.enCtx, not = HAN.test(asked) ? e.not : e.enNot;
        if ((not && not.test(asked)) || (ctx && !ctx.test(asked))) continue;
        cue.lastIndex = 0;
        if (cue.test(asked) && !hits.includes(e.id)) hits.push(e.id);
      }
      // a yes to "A or B?" says one of them, not which: each to confirm; a no denies them all
      for (const id of hits) add({ id, state: said, words: pair, uncertain: said === "present" && hits.length > 1 });
      return;
    }
    const zh = HAN.test(clause);
    const unsure = UNSURE.test(clause);
    // where it is: said here, or carried from the clause before (小腿不疼，就是有点肿 — the swelling is the calf's)
    const own = clause.match(SUBJECT)?.[0] || "";
    const scope = own ? clause : `${clause} ${lastSubject}`;
    lastSubject = own || lastSubject;
    // the list an opening denial reaches, up to where it ends; a denied cause denies no symptom
    const opener = CAUSE.test(clause) ? null : LIST_NEG.exec(clause);
    const listEnd = opener ? (() => { const rest = clause.slice(opener[0].length); const end = LIST_END.exec(rest); return opener[0].length + (end ? end.index : rest.length); })() : 0;
    const neverLike = NEVER_LIKE.test(clause);
    const except = EXCEPT.exec(clause);
    const words = clause.slice(0, 60);
    /** @type {Set<string>} */
    const seen = new Set(); // one reading of a finding per clause
    for (const e of LEXICON) {
      const cue = zh ? e.cue : e.en;
      if (!cue || seen.has(e.id)) continue;
      const not = zh ? e.not : e.enNot;
      if (not && not.test(scope)) continue;
      cue.lastIndex = 0;
      const m = cue.exec(clause);
      if (!m) continue;
      const at = m.index, before = clause.slice(0, at), after = clause.slice(at + m[0].length);
      const governed = zh ? NEG_ZH.test(before) && !DOUBLE_ZH.test(before) : NEG_EN.test(before) && !STOP_EN.test(before);
      let negated = e.neg !== false && ((opener !== null && at < listEnd) || governed || Boolean(e.inner && m[e.inner]) ||
        Boolean(e.post && (zh ? POST_ZH : POST_EN).test(after)));
      let uncertain = unsure || Boolean(e.sure && !e.sure.test(clause));
      if (negated && neverLike) negated = false; // never like this: affirmed
      if (negated && PAST.test(before)) continue; // denied of the past (以前没有胸痛): nothing of now
      const ctx = zh ? e.ctx : e.enCtx;
      if (negated && except) {
        // the exception is affirmed, to be confirmed (no allergies except aspirin)
        const where = ctx ? clause.search(ctx) : at;
        if (where > except.index) { negated = false; uncertain = true; }
      }
      if (negated && e.deny === true) {
        // a red flag with a qualifier of its own is denied only explicitly (没有胸痛), whatever its qualifier
        if (!((opener !== null && at < listEnd) || (zh ? EXPLICIT_ZH : EXPLICIT_EN).test(before))) continue;
      } else if (ctx && !ctx.test(scope)) continue;
      if (negated && e.deny instanceof RegExp && !e.deny.test(clause)) continue;
      // a finding of two parts ("hot or red") is denied only when both are
      const parts = zh ? e.either : e.enEither;
      if (negated && parts && !parts.every((part) => deniedPart(clause, part, zh, opener ? listEnd : 0))) continue;
      seen.add(e.id);
      add({ id: e.id, state: e.state || (negated ? "absent" : "present"), words, uncertain: uncertain && !negated ? true : unsure });
    }
    // a temperature said: a fever at 38 ℃ or more, none under 37.3; between, to be asked
    const temp = TEMP.exec(clause);
    if (temp && !seen.has("fever")) {
      const v = Number(temp[1] || temp[2]);
      if (v >= 34 && v <= 43) { seen.add("fever"); add({ id: "fever", state: v >= 38 ? "present" : "absent", words, uncertain: unsure || (v >= 37.3 && v < 38) }); }
    }
    // how long, said of the complaint: over three months is a chronic course, under it is not
    if (!seen.has("chronic") && /疼|痛|肿|膝|腿|pain|hurt|ache|knee|leg/i.test(clause)) {
      const d = duration(clause);
      if (d) add({ id: "chronic", state: d.months >= 3 ? "present" : "absent", words, uncertain: unsure || d.uncertain });
    }
    // morning stiffness: over half an hour or not, as these words or the next say; unsaid, to be asked
    const stiff = (found.get("morning_stiff_long") || []).at(-1);
    if (stiff && stiff.words === words && stiff.state === "present") {
      const span = stiffFor(clause) || stiffFor(list[i + 1]?.text || "");
      if (span === "short") stiff.state = "absent";
      else if (!span) stiff.uncertain = true;
    }
  });
  /** @type {Read[]} */
  const reads = [];
  /** @type {{ id: string, present: string, absent: string }[]} */
  const conflicts = [];
  for (const [id, rs] of found) {
    const yes = rs.find((r) => r.state === "present"), no = rs.find((r) => r.state === "absent");
    if (yes && no) conflicts.push({ id, present: yes.words, absent: no.words });
    else reads.push({ ...rs[0], uncertain: rs.every((r) => r.uncertain) });
  }
  return { reads, conflicts };
}

/**
 * How what the words state stands against what is recorded: new (unrecorded), the same, or contradicting the record —
 * a contradiction never replaces the record unasked (the review's V02).
 * @param {Read[]} reads @param {Record<string, { state: string }>} findings
 * @returns {{ fresh: Read[], same: Read[], differs: (Read & { was: string })[] }}
 */
export function againstRecord(reads, findings) {
  /** @type {Read[]} */
  const fresh = [], same = [];
  /** @type {(Read & { was: string })[]} */
  const differs = [];
  for (const r of reads) {
    const was = findings[r.id]?.state;
    if (!was || was === "unknown") fresh.push(r);
    else if (was === r.state) same.push(r);
    else differs.push({ ...r, was });
  }
  return { fresh, same, differs };
}

/** Every finding the lexicon may read (a test holds each to the record's findings). */
export const CAPTURED = [...new Set(LEXICON.map((e) => e.id).concat("chronic"))];
