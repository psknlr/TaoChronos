// @ts-check
// TaoClin · 临床决策支持 (docs/clinic.md): the decision tables of its pilot — adult knee pain — as data the engine reads.
// Every rule names its source, the place in it and the jurisdiction it was written for; the tables carry one version,
// the day they were last checked against their sources, and the day they must be checked again (six months later): past
// that day every item they decide is held, not shown as advice.  The example pathway follows NICE (England) — a
// deployment needs the sources its own institution approves; where another jurisdiction's guidance may differ (针刺) the
// item says so.  Nothing here is a prescription: the workspace checks what a clinician enters (互联网诊疗监管细则（试行）
// 第十三条、第二十一条) and never writes one.
//
// The Chinese strings are what the page shows (through T, from the dictionaries); herbs, formulas, physicians and books
// are proper nouns, shown in Chinese with their romanisation on a page in another language.

/** @typedef {"present" | "absent" | "unknown" | "conflicting"} State */
/** @typedef {"site" | "course" | "pattern" | "assoc" | "response" | "background" | "none"} Group */
/** @typedef {[string, string]} Ref  a source (SOURCES) and the place in it */
/**
 * What a rule reads: a finding present or absent (an unknown or conflicting one is neither, or — asked whether a rule
 * could hold — either: facts.js), and the medicines current or proposed.
 * @typedef {{ is: (id: string) => boolean, no: (id: string) => boolean, takes: (cls: string) => boolean,
 *   oa: () => boolean, atypical: () => boolean }} Facts
 */
/** @typedef {{ id: string, zh: string, section: string, group: Group, prior: number, decisive?: boolean }} Finding */
/** @typedef {{ id: string, zh: string, act: string, when: (f: Facts) => boolean, raise?: string[], src: Ref[] }} Urgent */
/**
 * @typedef {{ id: string, zh: string, kind: "required" | "optional" | "check", src: Ref[], E: number, A: number, U0: number,
 *   F0: number, fit?: [string, number][], risk: "low" | "moderate" | "high", drug?: boolean,
 *   eligible: (f: Facts) => boolean, trigger?: (f: Facts) => boolean, needs?: string[], contra?: (f: Facts) => boolean,
 *   caution?: (f: Facts) => boolean, with?: string, relevant?: string[], goals: Record<string, number>, tags: string[],
 *   against?: string[], why: string, withdraw: string, review: string }} Action
 */
/** @typedef {{ id: string, zh: string, src: Ref[], unless?: (f: Facts) => boolean, except?: string, differs?: boolean }} DoNot */

export const VERSION = "taoclin-knee/2026-12-15";
/** The day the tables were last checked against their sources, and the day (six months on) they lapse. */
export const REVIEWED = "2026-12-04";
export const REVIEW_BY = "2027-06-04";

/**
 * The sources, as a clinician would look them up (`en`: what a Chinese source is, for a page in another language).
 * @type {Record<string, { cite: string, title: string, en?: string, where: string, url: string }>}
 */
export const SOURCES = {
  ng226: { cite: "NICE NG226", title: "Osteoarthritis in over 16s: diagnosis and management (2022)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng226" },
  ng219: { cite: "NICE NG219", title: "Gout: diagnosis and management (2022)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng219" },
  ng158: { cite: "NICE NG158", title: "Venous thromboembolic diseases: diagnosis, management and thrombophilia testing (2020)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng158" },
  ottawa: { cite: "Stiell IG et al. JAMA 1996;275:611–5", title: "Ottawa knee rule: prospective validation", where: "INT", url: "" },
  falls: { cite: "Montero-Odasso M et al. Age Ageing 2022;51:afac205", title: "World guidelines for falls prevention and management for older adults", where: "INT", url: "" },
  cn_rx: { cite: "互联网诊疗监管细则（试行）", title: "国卫办医发〔2022〕2号，第十三条、第二十一条", en: "Rules for the supervision of internet diagnosis and treatment (trial), Art. 13, 21", where: "CN", url: "" },
  cn_toxic: { cite: "医疗用毒性药品管理办法", title: "国务院令第23号（1988）", en: "Measures for the administration of toxic drugs for medical use (1988)", where: "CN", url: "" },
  cn_tiger: { cite: "国务院关于禁止犀牛角和虎骨贸易的通知", title: "国发〔1993〕39号", en: "State Council notice banning trade in rhinoceros horn and tiger bone (1993)", where: "CN", url: "" },
  hk_aconite: { cite: "香港衞生署中醫藥規管辦公室：安全使用含烏頭類生物鹼中藥材", title: "安全使用含烏頭類生物鹼中藥材", en: "Department of Health, Hong Kong — The safe use of Chinese medicines containing aconitum alkaloids", where: "HK",
    url: "https://www.cmro.gov.hk/html/b5/useful_information/public_health/pamphlet/The_safe_use_of_Chinese_medicines_containing_aconitum_alkaloids.html" },
  cn_pharm: { cite: "中华人民共和国药典 一部", title: "各药【注意】项", en: "Pharmacopoeia of the People's Republic of China, vol. I (cautions)", where: "CN", url: "" },
  cn_bmi: { cite: "WS/T 428—2013", title: "成人体重判定", en: "Criteria of weight for adults (China)", where: "CN", url: "" },
  cn_food: { cite: "按照传统既是食品又是中药材的物质目录", title: "国家卫生健康委", en: "List of substances traditionally both food and Chinese medicinal (NHC)", where: "CN", url: "" },
  label: { cite: "药品说明书", title: "以所用产品为准", en: "Product label (of the product in use)", where: "CN", url: "" },
  nsaid_label: { cite: "NSAID 说明书", title: "药物相互作用项", en: "NSAID labels (drug interactions)", where: "INT", url: "" },
  fda_ibu: { cite: "FDA 2006", title: "Concomitant use of ibuprofen and aspirin", where: "US", url: "" },
  chan2001: { cite: "Chan TY. Ann Pharmacother 2001;35:501–4", title: "Interaction between warfarin and danshen", where: "INT", url: "" },
  page1999: { cite: "Page RL, Lawrence JD. Pharmacotherapy 1999;19:870–6", title: "Potentiation of warfarin by dong quai", where: "INT", url: "" },
  lam2001: { cite: "Lam AY et al. Ann Pharmacother 2001", title: "Possible interaction between warfarin and Lycium barbarum", where: "INT", url: "" },
  izzo2009: { cite: "Izzo AA, Ernst E. Drugs 2009;69:1777–98", title: "Interactions between herbal medicines and prescribed drugs", where: "INT", url: "" },
  nccih_licorice: { cite: "NCCIH: Licorice Root", title: "glycyrrhizin, blood pressure and potassium", where: "US", url: "https://www.nccih.nih.gov/health/licorice-root" },
  nccih_ephedra: { cite: "NCCIH: Ephedra", title: "ephedrine alkaloids: blood pressure, heart rhythm, stroke", where: "US", url: "https://www.nccih.nih.gov/health/ephedra" },
};

/** The sections a clinician fills in, in order. */
export const SECTIONS = [
  ["presentation", "症状与部位"], ["course", "病程与诱因"], ["redflag", "危险信号"], ["function", "功能"],
  ["exam", "查体"], ["tcm", "中医四诊（单独判断）"], ["background", "合并症与背景"], ["response", "既往反应"],
];

/**
 * The findings, each in a section of the form and a group of the case match (cases.js: symptoms and site, course and
 * triggers, pattern findings, associated findings and function, known prior response, background).  `prior` is how
 * often it is present in this clinic before anyone asks — what a question is worth (assess.js) — and `decisive` marks a
 * finding whose disagreement sends a historical case to the comparison panel.
 * @type {Finding[]}
 */
export const FINDINGS = [
  { id: "oa_established", zh: "既往已确诊膝骨关节炎", section: "presentation", group: "none", prior: 0.5 },
  { id: "activity_pain", zh: "活动或负重时疼痛", section: "presentation", group: "site", prior: 0.7 },
  { id: "night_pain", zh: "静息痛或夜间痛", section: "presentation", group: "site", prior: 0.15 },
  { id: "swelling", zh: "膝关节肿胀", section: "presentation", group: "site", prior: 0.3 },
  { id: "bilateral", zh: "双膝受累", section: "presentation", group: "site", prior: 0.4 },
  { id: "locking", zh: "真性交锁（卡住、不能伸直）", section: "presentation", group: "site", prior: 0.05 },
  { id: "giving_way", zh: "打软腿或关节不稳", section: "presentation", group: "site", prior: 0.15 },
  { id: "hip_pain", zh: "髋部或腹股沟痛", section: "presentation", group: "site", prior: 0.1 },
  { id: "other_joints", zh: "其他关节肿痛（如手、腕小关节）", section: "presentation", group: "assoc", prior: 0.1 },
  { id: "chronic", zh: "病程超过3个月", section: "course", group: "course", prior: 0.6 },
  { id: "recurrent", zh: "反复发作", section: "course", group: "course", prior: 0.5 },
  { id: "sudden_onset", zh: "数小时至一夜间突然起病", section: "course", group: "course", prior: 0.1, decisive: true },
  { id: "rapid_worsening", zh: "症状或畸形迅速加重", section: "course", group: "course", prior: 0.05 },
  { id: "recent_trauma", zh: "近期外伤", section: "course", group: "course", prior: 0.1 },
  { id: "migratory", zh: "疼痛游走或左右交替", section: "course", group: "course", prior: 0.1, decisive: true },
  { id: "worse_cold", zh: "遇寒加重、得温痛减", section: "course", group: "course", prior: 0.3, decisive: true },
  { id: "worse_damp", zh: "阴雨潮湿时加重", section: "course", group: "course", prior: 0.3 },
  { id: "hot_joint", zh: "关节发热或发红", section: "redflag", group: "assoc", prior: 0.05, decisive: true },
  { id: "fever", zh: "发热（≥38 ℃）", section: "redflag", group: "assoc", prior: 0.03 },
  { id: "cannot_bear_weight", zh: "不能负重（走不了4步）", section: "redflag", group: "assoc", prior: 0.03 },
  { id: "calf_swelling", zh: "单侧小腿肿胀或压痛", section: "redflag", group: "assoc", prior: 0.02 },
  { id: "weight_loss", zh: "不明原因体重下降", section: "redflag", group: "background", prior: 0.03 },
  { id: "morning_stiff_long", zh: "晨僵超过30分钟", section: "redflag", group: "course", prior: 0.15 },
  { id: "walk_difficulty", zh: "步行困难，走不到想去的地方", section: "function", group: "assoc", prior: 0.5 },
  { id: "stairs_difficulty", zh: "上下楼困难", section: "function", group: "assoc", prior: 0.5 },
  { id: "falls", zh: "近一年跌倒或害怕跌倒", section: "function", group: "assoc", prior: 0.2 },
  { id: "severe_qol", zh: "症状严重影响生活质量", section: "function", group: "assoc", prior: 0.2 },
  { id: "nonsurg_failed", zh: "规范的非手术治疗无效", section: "function", group: "none", prior: 0.1 },
  { id: "effusion", zh: "关节积液", section: "exam", group: "assoc", prior: 0.2 },
  { id: "crepitus", zh: "骨擦感", section: "exam", group: "assoc", prior: 0.5 },
  { id: "bony_enlargement", zh: "骨性膨大", section: "exam", group: "assoc", prior: 0.3 },
  { id: "muscle_wasting", zh: "腿部肌肉萎缩", section: "exam", group: "assoc", prior: 0.2 },
  { id: "fixed_pain", zh: "痛处固定", section: "tcm", group: "pattern", prior: 0.5, decisive: true },
  { id: "heaviness", zh: "肢体沉重或麻木", section: "tcm", group: "pattern", prior: 0.3 },
  // what the readings of the 痹 passages turn on (approaches.js): weakness that outlasts the pain — not limited movement
  // for the pain, and asked whether it is new or progressive first —, and the lower back
  { id: "knee_weakness", zh: "疼痛缓解后仍觉腿膝无力", section: "tcm", group: "pattern", prior: 0.25 },
  { id: "back_weak", zh: "腰膝酸软或腰痛", section: "tcm", group: "pattern", prior: 0.3 },
  { id: "chest_symptoms", zh: "胸腹症状（胸闷、腹鸣上冲）", section: "tcm", group: "pattern", prior: 0.05 },
  { id: "phlegm_signs", zh: "痰多、呕恶或头眩", section: "tcm", group: "pattern", prior: 0.1 },
  { id: "fatigue_poor_appetite", zh: "倦怠乏力或纳少", section: "tcm", group: "pattern", prior: 0.3 },
  { id: "deficiency_heat", zh: "午后潮热、口干", section: "tcm", group: "pattern", prior: 0.1 },
  { id: "tongue_pale", zh: "舌淡苔白", section: "tcm", group: "pattern", prior: 0.3 },
  { id: "tongue_red_yellow", zh: "舌红苔黄", section: "tcm", group: "pattern", prior: 0.2 },
  { id: "tongue_greasy", zh: "苔腻", section: "tcm", group: "pattern", prior: 0.3 },
  { id: "pulse_tight", zh: "脉弦紧", section: "tcm", group: "pattern", prior: 0.2 },
  { id: "pulse_slippery", zh: "脉滑或濡", section: "tcm", group: "pattern", prior: 0.3 },
  { id: "pulse_rapid", zh: "脉数", section: "tcm", group: "pattern", prior: 0.1 },
  { id: "age_45", zh: "年龄≥45岁", section: "background", group: "background", prior: 0.8 },
  { id: "female", zh: "女性", section: "background", group: "background", prior: 0.6 },
  { id: "overweight", zh: "超重或肥胖（中国成人 BMI≥24）", section: "background", group: "background", prior: 0.5 },
  { id: "hypertension", zh: "高血压", section: "background", group: "background", prior: 0.4 },
  { id: "ckd", zh: "肾功能下降（eGFR<60 或慢性肾病）", section: "background", group: "background", prior: 0.1 },
  { id: "gi_bleed_history", zh: "消化性溃疡或消化道出血史", section: "background", group: "background", prior: 0.1 },
  { id: "cv_disease", zh: "心血管病（冠心病、心衰或卒中）", section: "background", group: "background", prior: 0.15 },
  { id: "pregnancy", zh: "妊娠或可能妊娠", section: "background", group: "none", prior: 0.02 },
  { id: "immunosuppressed", zh: "免疫抑制（如长期用激素、化疗）", section: "background", group: "background", prior: 0.05 },
  { id: "prosthesis", zh: "患膝曾行关节置换", section: "background", group: "background", prior: 0.05 },
  { id: "cancer_history", zh: "恶性肿瘤史", section: "background", group: "background", prior: 0.05 },
  { id: "gout_history", zh: "痛风史或高尿酸血症", section: "background", group: "background", prior: 0.1 },
  { id: "allergy_nsaid", zh: "NSAID 或阿司匹林过敏（含诱发哮喘）", section: "background", group: "none", prior: 0.03 },
  { id: "meds_reconciled", zh: "已核对全部自行用药（含中成药、外用药、保健品、药膳）", section: "background", group: "none", prior: 0.3 },
  { id: "heat_response", zh: "热敷后疼痛加重或转移", section: "response", group: "response", prior: 0.1, decisive: true },
  { id: "responded_exercise", zh: "既往运动治疗有效", section: "response", group: "response", prior: 0.4 },
  { id: "responded_nsaid", zh: "既往 NSAID 有效", section: "response", group: "response", prior: 0.5 },
];
export const FINDING = Object.fromEntries(FINDINGS.map((x) => [x.id, x]));
/** Findings the form derives (from age, sex, BMI): shown, not chosen, while their measure is given. */
export const DERIVED = ["age_45", "female", "overweight"];

/**
 * What a next visit carries of these findings when present (record.js nextVisit, the review's E01): a lasting condition,
 * a history, a diagnosis made — a history does not go away.  Every negative, every symptom, sign, red flag and finding
 * of the examination, the pregnancy and the medicines' reconciliation are asked again at each visit: a negative is only
 * as current as the visit that asked it.  The known prior responses (RESPONSES) are carried as answered.
 */
export const LASTING = ["oa_established", "chronic", "recurrent",
  ...FINDINGS.filter((f) => f.section === "background" && !DERIVED.includes(f.id) && f.id !== "pregnancy" && f.id !== "meds_reconciled").map((f) => f.id)];
/** How the patient responded before: carried to the next visit as answered.  */
export const RESPONSES = FINDINGS.filter((f) => f.section === "response").map((f) => f.id);

/** The patient's goals, which the plan is measured against (rank.js: P and G). */
export const GOALS = [
  ["walk", "能独立走到想去的地方（如附近市场）"], ["pain", "减轻疼痛"], ["stairs", "上下楼"], ["sleep", "睡得好"],
  ["work", "继续工作或做家务"], ["weight", "控制体重"], ["understand", "了解病情与预后"],
];

/**
 * Urgent rules: they bypass every ranking, interrupt the routine options and never wait for anything else.  One that is
 * neither met nor ruled out (a finding it reads is unknown) puts its questions first (assess.js).
 * @type {Urgent[]}
 */
export const URGENT = [
  { id: "septic", zh: "疑似化脓性关节炎（热肿关节）", act: "立即按本地急诊路径评估，记录交接；暂停常规方案",
    when: (f) => (f.is("hot_joint") && f.is("swelling")) || (f.is("fever") && (f.is("hot_joint") || f.is("swelling") || f.is("effusion"))),
    raise: ["immunosuppressed", "prosthesis"], src: [["ng219", "1.1.3–1.1.4"], ["ng226", "Terms: atypical features"]] },
  { id: "fracture", zh: "外伤后不能负重：疑似骨折或韧带损伤", act: "当日评估，按 Ottawa 膝关节规则决定是否摄片",
    when: (f) => f.is("recent_trauma") && f.is("cannot_bear_weight"), src: [["ng226", "Terms: atypical features"], ["ottawa", ""]] },
  { id: "dvt", zh: "单侧小腿肿胀或压痛：疑似深静脉血栓", act: "当日按本地路径评估深静脉血栓",
    when: (f) => f.is("calf_swelling"), src: [["ng158", ""]] },
  { id: "malignancy", zh: "夜间痛伴体重下降或肿瘤史：需排除肿瘤", act: "尽快按本地疑似肿瘤路径评估",
    when: (f) => (f.is("night_pain") && (f.is("weight_loss") || f.is("cancer_history"))) || (f.is("weight_loss") && f.is("cancer_history")),
    src: [["ng226", "Terms: atypical features"]] },
];

/** The clinical diagnosis of osteoarthritis without imaging (NG226 1.1.1), or one already made. */
export const oaCriteria = (/** @type {Facts} */ f) => f.is("oa_established") || (f.is("age_45") && f.is("activity_pain") && f.no("morning_stiff_long"));
/** Atypical features (NG226 1.1.2 and its terms): another or an additional diagnosis to consider; imaging may then help. */
export const atypicalFeatures = (/** @type {Facts} */ f) => f.is("recent_trauma") || f.is("morning_stiff_long") || f.is("rapid_worsening")
  || (f.is("hot_joint") && f.is("swelling")) || f.is("fever") || f.is("weight_loss") || f.is("cancer_history");
export const ATYPICAL_SRC = /** @type {Ref[]} */ ([["ng226", "1.1.2; Terms"]]);

/** The alternatives to compare when indicated: what supports and argues against each, the finding that tells it apart, a test only where its result could change care. */
export const DIFFERENTIALS = [
  { id: "oa", zh: "膝骨关节炎", support: ["oa_established", "age_45", "activity_pain", "crepitus", "bony_enlargement", "chronic"],
    against: ["morning_stiff_long", "hot_joint", "sudden_onset", "fever"], key: "morning_stiff_long", test: "", src: /** @type {Ref[]} */ ([["ng226", "1.1.1"]]) },
  { id: "crystal", zh: "晶体性关节炎（痛风或焦磷酸钙沉积）", support: ["sudden_onset", "hot_joint", "swelling", "gout_history", "effusion"],
    against: [], key: "sudden_onset", test: "血尿酸（≥360 µmol/L 支持痛风；发作时偏低者缓解≥2周后复查）；仍不确定时考虑关节穿刺镜检",
    src: /** @type {Ref[]} */ ([["ng219", "1.1.2, 1.1.7–1.1.8"]]) },
  { id: "septic", zh: "化脓性关节炎", support: ["fever", "hot_joint", "swelling", "immunosuppressed", "prosthesis"], against: [], key: "hot_joint",
    test: "立即按本地急诊路径评估", src: /** @type {Ref[]} */ ([["ng219", "1.1.3–1.1.4"]]) },
  { id: "inflammatory", zh: "炎症性关节炎", support: ["morning_stiff_long", "other_joints", "effusion"], against: [], key: "morning_stiff_long",
    test: "按本地路径请风湿科评估", src: /** @type {Ref[]} */ ([["ng219", "1.1.3"]]) },
  { id: "mechanical", zh: "机械性病变（如半月板损伤）", support: ["locking", "giving_way", "recent_trauma"], against: [], key: "locking",
    test: "仅在结果会改变处理时考虑影像或骨科评估", src: /** @type {Ref[]} */ ([["ng226", "1.1.2"]]) },
  { id: "hip", zh: "髋关节病变引起的牵涉痛", support: ["hip_pain"], against: [], key: "hip_pain", test: "检查髋关节活动与疼痛",
    src: /** @type {Ref[]} */ ([["ng226", "1.1.2"]]) },
  { id: "malignancy", zh: "肿瘤", support: ["night_pain", "weight_loss", "cancer_history"], against: [], key: "weight_loss",
    test: "尽快按本地疑似肿瘤路径评估", src: /** @type {Ref[]} */ ([["ng226", "Terms: atypical features"]]) },
  { id: "vascular", zh: "深静脉血栓或腘窝囊肿破裂", support: ["calf_swelling"], against: [], key: "calf_swelling",
    test: "当日按本地路径评估", src: /** @type {Ref[]} */ ([["ng158", ""]]) },
];

/**
 * The questions a clinician may ask next; assess.js weighs each by how much its answer could change care (urgency
 * first), less its burden, and offers at most two.
 */
export const QUESTIONS = [
  { id: "q_weak", zh: "疼痛缓解时，腿还觉得无力吗？", findings: ["knee_weakness"], burden: 0.05 },
  { id: "q_back", zh: "腰部是否经常酸软或疼痛？", findings: ["back_weak"], burden: 0.05 },
  { id: "q_hot", zh: "膝关节最近是否突然发热或肿胀？", findings: ["hot_joint", "swelling"], burden: 0.05 },
  { id: "q_bear", zh: "现在能否负重行走（至少4步）？", findings: ["cannot_bear_weight"], burden: 0.05 },
  { id: "q_trauma", zh: "最近是否受过外伤？", findings: ["recent_trauma"], burden: 0.05 },
  { id: "q_fever", zh: "是否发热？", findings: ["fever"], burden: 0.05 },
  { id: "q_calf", zh: "小腿是否单侧肿胀或压痛？", findings: ["calf_swelling"], burden: 0.05 },
  { id: "q_cancer", zh: "是否有不明原因的体重下降、夜间痛或肿瘤史？", findings: ["weight_loss", "night_pain", "cancer_history"], burden: 0.1 },
  { id: "q_walk", zh: "现在能走多远？能否自己走到想去的地方？", findings: ["walk_difficulty"], burden: 0.05 },
  { id: "q_stiff", zh: "早晨关节僵硬持续多久？", findings: ["morning_stiff_long"], burden: 0.05 },
  { id: "q_weight", zh: "身高、体重是多少（BMI）？", findings: ["overweight"], burden: 0.05 },
  { id: "q_hip", zh: "髋部或腹股沟是否也痛？", findings: ["hip_pain"], burden: 0.05 },
  { id: "q_meds", zh: "是否还在用其他止痛药、中成药、外用药、保健品或药膳？（具体产品、用法、用量）", findings: ["meds_reconciled"], burden: 0.1 },
  { id: "q_kidney", zh: "肾功能如何（近期 eGFR 或慢性肾病史）？", findings: ["ckd"], burden: 0.15 },
  { id: "q_gi", zh: "是否有胃溃疡或消化道出血史？", findings: ["gi_bleed_history"], burden: 0.05 },
  { id: "q_heart", zh: "是否有冠心病、心衰或卒中？", findings: ["cv_disease"], burden: 0.05 },
  { id: "q_allergy", zh: "是否对 NSAID 或阿司匹林过敏？", findings: ["allergy_nsaid"], burden: 0.05 },
  { id: "q_falls", zh: "近一年是否跌倒过，或害怕跌倒？", findings: ["falls"], burden: 0.05 },
];

/**
 * The actions of the pathway.  E (directness of the evidence), A (feasibility) and U0 (the uncertainty left when every
 * fact it reads is known) are anchored ratings to be replaced by double expert annotation; F starts at F0 and moves with
 * the patient's findings; the goals are how far each action serves each goal (0–1).  `needs`: facts that must be known
 * before the action is shown (never imputed); `contra`: what prohibits it for this patient; `caution`: what holds it
 * for the clinician to weigh; `with`: an action it may only accompany.
 * @type {Action[]}
 */
export const ACTIONS = [
  { id: "education", zh: "解释病情与自我管理（临床诊断，通常无需影像；核心是运动与体重管理）", kind: "required", src: [["ng226", "1.2.2"]],
    E: 0.8, A: 0.95, U0: 0.05, F0: 0.9, risk: "low", eligible: (f) => f.oa(), goals: { understand: 1, pain: 0.2, walk: 0.1 },
    tags: ["information", "self_management"], why: "骨关节炎的核心治疗之一", withdraw: "出现非典型特征或诊断改变时重新解释", review: "复诊时确认理解与自我管理的执行" },
  { id: "exercise", zh: "个体化治疗性运动（局部肌力训练与有氧训练）", kind: "required", src: [["ng226", "1.3.1, 1.3.3"]],
    E: 0.9, A: 0.8, U0: 0.1, F0: 0.8, fit: [["walk_difficulty", 0.1]], risk: "low", eligible: (f) => f.oa(), relevant: ["falls", "cv_disease"],
    goals: { walk: 0.4, pain: 0.4, stairs: 0.5, work: 0.3, weight: 0.3 }, tags: ["exercise", "strength", "mobility"],
    why: "所有骨关节炎患者都应提供", withdraw: "开始运动时疼痛可能暂时加重；持续明显加重时调整强度并复评", review: "约定时间复评疼痛、功能与执行情况" },
  { id: "weight", zh: "体重管理（减重10%通常优于5%）", kind: "required", src: [["ng226", "1.3.5"], ["cn_bmi", ""]],
    E: 0.85, A: 0.6, U0: 0.1, F0: 0.8, risk: "low", eligible: (f) => f.oa() && f.is("overweight"), needs: ["overweight"],
    // its withdrawal condition as a rule, not text alone: unexplained weight loss is clarified before any weight reduction
    contra: (f) => f.is("weight_loss"),
    goals: { weight: 1, pain: 0.4, walk: 0.3, stairs: 0.3 }, tags: ["weight", "nutrition", "lifestyle"],
    why: "超重或肥胖的骨关节炎患者", withdraw: "体重过低、近期非意愿体重下降或进食障碍时不适用", review: "复诊记录体重、目标与支持需要" },
  { id: "walking_aid", zh: "评估助行器（如手杖）", kind: "optional", src: [["ng226", "1.3.10"]],
    E: 0.8, A: 0.8, U0: 0.1, F0: 0.5, fit: [["walk_difficulty", 0.4], ["falls", 0.1]], risk: "low", eligible: (f) => f.oa(),
    trigger: (f) => f.is("walk_difficulty"), relevant: ["falls"], goals: { walk: 0.9, stairs: 0.3, pain: 0.2 }, tags: ["mobility", "device", "gait"],
    against: ["other_joints"], why: "下肢骨关节炎伴步行困难，目标是独立步行", withdraw: "已评估、患者不愿使用或上肢无法使用时撤回",
    review: "复诊比较步行距离、疼痛、实际使用与耐受" },
  { id: "supervised_exercise", zh: "有监督的运动训练（如康复科或物理治疗）", kind: "optional", src: [["ng226", "1.3.2"]],
    E: 0.7, A: 0.6, U0: 0.15, F0: 0.6, fit: [["walk_difficulty", 0.2], ["falls", 0.1]], risk: "low", eligible: (f) => f.oa(),
    trigger: (f) => f.is("walk_difficulty") || f.is("falls") || f.is("stairs_difficulty"), goals: { walk: 0.5, pain: 0.4, stairs: 0.5 },
    tags: ["exercise", "supervised", "mobility"], why: "功能受限、需要指导", withdraw: "无法前往或已能独立规范运动时撤回", review: "疗程结束时复评功能" },
  { id: "falls", zh: "跌倒风险评估（平衡与肌力）", kind: "optional", src: [["falls", ""]],
    E: 0.7, A: 0.7, U0: 0.15, F0: 0.5, fit: [["falls", 0.4]], risk: "low", eligible: (f) => f.oa(), trigger: (f) => f.is("falls"),
    goals: { walk: 0.5, stairs: 0.3 }, tags: ["falls", "balance", "mobility"], why: "近一年跌倒或害怕跌倒", withdraw: "已完成评估时撤回",
    review: "按评估结果安排干预与复评" },
  { id: "topical_nsaid", zh: "外用 NSAID（膝骨关节炎首选药物）", kind: "optional", src: [["ng226", "1.4.1–1.4.2"]],
    E: 0.8, A: 0.9, U0: 0.1, F0: 0.8, risk: "low", drug: true, eligible: (f) => f.oa(), needs: ["meds_reconciled", "allergy_nsaid"],
    contra: (f) => f.is("allergy_nsaid"), goals: { pain: 0.7, walk: 0.2, sleep: 0.3 }, tags: ["drug", "nsaid", "topical", "analgesia"],
    why: "需要药物时，与非药物治疗同用", withdraw: "皮肤反应或无效时停用", review: "复诊评估疗效与是否继续（NG226 1.4.8）" },
  { id: "oral_nsaid", zh: "口服 NSAID（外用无效或不适用时；最低有效剂量、最短疗程，合用胃黏膜保护剂）", kind: "optional",
    src: [["ng226", "1.4.4"]], E: 0.7, A: 0.8, U0: 0.2, F0: 0.6, risk: "moderate", drug: true, eligible: (f) => f.oa(),
    needs: ["ckd", "gi_bleed_history", "cv_disease", "allergy_nsaid", "meds_reconciled"], contra: (f) => f.is("allergy_nsaid") || f.is("pregnancy"),
    caution: (f) => f.is("ckd") || f.is("gi_bleed_history") || f.is("cv_disease") || f.takes("anticoagulant") || f.takes("antiplatelet")
      || f.takes("ssri") || f.takes("corticosteroid") || (f.takes("diuretic") && (f.takes("acei") || f.takes("arb"))),
    goals: { pain: 0.8, sleep: 0.3, walk: 0.3 }, tags: ["drug", "nsaid", "oral", "analgesia"], against: ["hypertension"],
    why: "外用药物无效或不适用时", withdraw: "出现胃肠、肾脏或心血管不良反应时停用", review: "短期使用后复评是否继续（NG226 1.4.8）" },
  { id: "ia_steroid", zh: "关节腔注射糖皮质激素（短期缓解2–10周，可辅助运动）", kind: "optional", src: [["ng226", "1.4.10"]],
    E: 0.6, A: 0.5, U0: 0.2, F0: 0.5, risk: "moderate", eligible: (f) => f.oa(), needs: ["hot_joint", "fever"],
    contra: (f) => f.is("hot_joint") || f.is("fever"), goals: { pain: 0.6 }, tags: ["injection", "steroid", "analgesia"],
    why: "其他药物无效或不适用，或用于辅助运动", withdraw: "怀疑感染时禁止", review: "说明疗效只维持2–10周；复诊评估" },
  { id: "manual_therapy", zh: "手法治疗（仅与运动治疗合用）", kind: "optional", src: [["ng226", "1.3.6–1.3.7"]],
    E: 0.5, A: 0.6, U0: 0.2, F0: 0.5, risk: "low", eligible: (f) => f.oa(), with: "exercise", goals: { pain: 0.3, walk: 0.2 },
    tags: ["manual", "physical_therapy"], why: "与运动治疗合用", withdraw: "未同时进行运动治疗时不用", review: "疗程结束时复评" },
  { id: "brace", zh: "支具、鞋垫或护膝（有关节不稳且单靠运动不足时）", kind: "optional", src: [["ng226", "1.3.11"]],
    E: 0.5, A: 0.7, U0: 0.2, F0: 0.5, risk: "low", eligible: (f) => f.oa() && f.is("giving_way"), trigger: (f) => f.is("giving_way"),
    goals: { walk: 0.3, stairs: 0.2 }, tags: ["device", "brace"], why: "关节不稳或负重异常", withdraw: "未能改善活动与功能时停用", review: "复诊评估功能与皮肤情况" },
  { id: "referral_surgery", zh: "评估是否转诊关节置换", kind: "optional", src: [["ng226", "1.6.1–1.6.2"]],
    E: 0.7, A: 0.5, U0: 0.2, F0: 0.5, risk: "moderate", eligible: (f) => f.oa(), trigger: (f) => f.is("severe_qol") && f.is("nonsurg_failed"),
    goals: { walk: 0.6, pain: 0.6, stairs: 0.5 }, tags: ["referral", "surgery"], why: "症状严重影响生活质量且非手术治疗无效",
    withdraw: "患者不考虑手术时记录并继续非手术治疗", review: "按转诊结果安排" },
  { id: "review", zh: "约定复诊或患者自主复诊；说明何时提前就诊", kind: "required", src: [["ng226", "1.5.1–1.5.3"]],
    E: 0.7, A: 1, U0: 0.05, F0: 0.9, risk: "low", eligible: (f) => f.oa(), goals: { understand: 0.3, pain: 0.1, walk: 0.1 }, tags: ["follow_up"],
    why: "所有骨关节炎患者", withdraw: "转入其他路径时由新路径接管", review: "约定的时间或症状变化时" },
  { id: "reassess_dx", zh: "存在非典型特征：重新考虑诊断，必要时影像检查", kind: "check", src: [["ng226", "1.1.2; Terms"]],
    E: 0.8, A: 0.8, U0: 0.1, F0: 0.9, risk: "low", eligible: (f) => f.atypical(), goals: { understand: 0.5 }, tags: ["diagnosis", "imaging"],
    why: "非典型特征提示其他或附加诊断", withdraw: "非典型特征经核实不存在时撤回", review: "按检查结果调整诊断与计划" },
  { id: "hip_exam", zh: "检查髋关节（排除牵涉痛）", kind: "check", src: [["ng226", "1.1.2"]],
    E: 0.7, A: 0.95, U0: 0.05, F0: 0.9, risk: "low", eligible: (f) => f.is("hip_pain"), goals: { understand: 0.3 }, tags: ["examination", "hip"],
    why: "髋部或腹股沟痛", withdraw: "髋关节检查正常时撤回", review: "按检查结果调整" },
  { id: "urate", zh: "查血尿酸", kind: "check", src: [["ng219", "1.1.7"]],
    E: 0.8, A: 0.9, U0: 0.1, F0: 0.8, risk: "low", eligible: (f) => f.is("sudden_onset") || f.is("gout_history"), goals: { understand: 0.4 },
    tags: ["test", "urate"], why: "急性起病或痛风史，需与痛风鉴别", withdraw: "已确诊其他原因时撤回", review: "发作时偏低者缓解≥2周后复查" },
  { id: "med_reconcile", zh: "核对全部用药（含中成药、外用药、保健品与药膳）", kind: "check", src: [["ng226", "1.4.4"]],
    E: 0.8, A: 0.95, U0: 0.05, F0: 0.9, risk: "low", eligible: (f) => !f.is("meds_reconciled"), goals: { understand: 0.2 }, tags: ["medication"],
    why: "用药清单未核实前，药物建议都要暂缓", withdraw: "核对完成后撤回", review: "每次加药或换药时再核对" },
];
export const ACTION = Object.fromEntries(ACTIONS.map((x) => [x.id, x]));

/** What the pathway does not offer for osteoarthritis — offered by a plan, it is listed with its reason, not refused. */
/** @type {DoNot[]} */
export const DO_NOT = [
  { id: "imaging", zh: "膝关节影像检查（X 线、MRI）", src: [["ng226", "1.1.2, 1.5.4"]], unless: (f) => f.atypical(), except: "存在非典型特征时不在此列" },
  { id: "acupuncture", zh: "针刺或干针", src: [["ng226", "1.3.8"]], differs: true },
  { id: "electrotherapy", zh: "电疗（TENS、超声、干扰电、激光、短波、神经肌肉电刺激）", src: [["ng226", "1.3.9"]] },
  { id: "glucosamine", zh: "氨基葡萄糖", src: [["ng226", "1.4.6–1.4.7"]] },
  { id: "strong_opioid", zh: "强阿片类药物", src: [["ng226", "1.4.6–1.4.7"]] },
  { id: "paracetamol_routine", zh: "常规使用对乙酰氨基酚或弱阿片类", src: [["ng226", "1.4.5"]], except: "仅偶尔短期使用、且其他药物禁忌、不耐受或无效时除外" },
  { id: "hyaluronan", zh: "关节腔注射透明质酸", src: [["ng226", "1.4.9"]] },
  { id: "arthroscopy", zh: "关节镜灌洗或清理", src: [["ng226", "1.7.1"]] },
];
export const DONOT = Object.fromEntries(DO_NOT.map((x) => [x.id, x]));

/**
 * The patterns of the traditional reading, judged apart from the biomedical assessment and never turned into a
 * prescription: what the observations support, what they argue against, and the passage the reading rests on.
 */
export const PATTERNS = [
  { id: "wind", zh: "行痹（风气胜）", support: ["migratory", "heat_response"], against: ["fixed_pain"],
    pid: "leijing.017.01037", quote: "其風氣勝者為行痺" },
  { id: "cold", zh: "痛痹（寒气胜）", support: ["worse_cold", "fixed_pain", "pulse_tight", "tongue_pale"], against: ["hot_joint", "tongue_red_yellow", "pulse_rapid"],
    pid: "leijing.017.01037", quote: "寒氣勝者為痛痺" },
  { id: "damp", zh: "着痹（湿气胜）", support: ["heaviness", "worse_damp", "tongue_greasy", "pulse_slippery"], against: [],
    pid: "leijing.017.01037", quote: "濕氣勝者為著痺也" },
  { id: "heat", zh: "痹热（热痹）", support: ["hot_joint", "tongue_red_yellow", "pulse_rapid"], against: ["worse_cold", "tongue_pale"],
    pid: "cm_suwen_gucongde.05138", quote: "陽遭隂故為痺熱" },
  { id: "phlegm", zh: "痰随气动（痰湿）", support: ["phlegm_signs", "chest_symptoms", "tongue_greasy", "pulse_slippery"], against: [],
    pid: "cm_gujin_yian_an.01434", quote: "痰隨氣動，所以升降作痛也" },
  { id: "deficiency", zh: "足三阴亏损（虚证）", support: ["fatigue_poor_appetite", "deficiency_heat", "muscle_wasting", "chronic", "knee_weakness", "back_weak"], against: [],
    pid: "cm_gujin_yian_an.01437", quote: "鶴膝風乃足三陰經虧損" },
];

/**
 * Options found only in historical records: shown in the scholarly view, never as a clinical action.
 * @type {Record<string, { zh: string, flags: string[] }>}
 */
export const HISTORICAL = {
  emesis: { zh: "涌吐法", flags: [] },
  scallion: { zh: "葱熨法（局部温熨）", flags: [] },
  liujunzi: { zh: "六君子汤加炮姜", flags: [] },
  buzhong: { zh: "补中益气汤加蔓荆子", flags: [] },
  dafangfeng: { zh: "大防风汤", flags: [] },
  liuwei: { zh: "六味地黄丸", flags: [] },
  niantong: { zh: "当归拈痛汤", flags: [] },
  bloodletting: { zh: "三棱针刺络出血", flags: [] },
  zhishi: { zh: "枳实大黄汤", flags: [] },
  gansui: { zh: "甘遂、木鳖子末纳猪腰煨服", flags: ["toxic"] },
  purge: { zh: "泻下法", flags: ["harm"] },
  shiquan: { zh: "十全大补汤加味", flags: [] },
  tigerbone: { zh: "六味地黄丸加虎胫骨等", flags: ["banned"] },
};
/** @type {Record<string, string>} */
export const FLAGS = {
  toxic: "含医疗用毒性药品（生甘遂）：现代使用须遵守管理规定",
  banned: "虎骨已禁止贸易与药用（国发〔1993〕39号）",
  harm: "原文记载用后死亡",
  redflag: "红肿热痛：现代就诊须先排除感染与痛风",
};

/**
 * Physicians, compilers and commentators, as the sources name them; `id`s shared with domains/classics/physicians.yaml.
 * @type {Record<string, { zh: string, latin: string, era: string }>}
 */
export const PEOPLE = {
  xu_keyu: { zh: "徐可豫", latin: "Xu Keyu", era: "明" },
  xue_ji: { zh: "薛己（立斋）", latin: "Xue Ji", era: "明" },
  li_gao: { zh: "李杲（东垣）", latin: "Li Gao", era: "金元" },
  zhang_congzheng: { zh: "张从正（戴人）", latin: "Zhang Congzheng", era: "金" },
  zhao_liangren: { zh: "赵良仁", latin: "Zhao Liangren", era: "元末明初" },
  xu_gutang: { zh: "徐古塘", latin: "Xu Gutang", era: "明" },
  yu_zhen: { zh: "俞震", latin: "Yu Zhen", era: "清" },
  jiang_yingsu: { zh: "江应宿", latin: "Jiang Yingsu", era: "明" },
  yan_yonghe: { zh: "严用和", latin: "Yan Yonghe", era: "宋" },
  chen_ziming: { zh: "陈自明", latin: "Chen Ziming", era: "宋" },
  cheng_guopeng: { zh: "程国彭", latin: "Cheng Guopeng", era: "清" },
};
/** @type {Record<string, { zh: string, latin: string, year: number, compiler: string }>} */
export const BOOKS = {
  cm_gujin_yian_an: { zh: "古今医案按", latin: "Gujin Yi'an An", year: 1778, compiler: "yu_zhen" },
  cm_mingyi_leian: { zh: "名医类案", latin: "Mingyi Lei'an", year: 1591, compiler: "jiang_yingsu" },
  leijing: { zh: "类经", latin: "Leijing", year: 1624, compiler: "" },
  cm_suwen_gucongde: { zh: "素问", latin: "Suwen", year: 0, compiler: "" },
  jinkui_yaolue: { zh: "金匮要略", latin: "Jingui Yaolüe", year: 0, compiler: "" },
  qianjin_yaofang: { zh: "备急千金要方", latin: "Beiji Qianjin Yaofang", year: 652, compiler: "" },
  jc_o038: { zh: "明医指掌", latin: "Mingyi Zhizhang", year: 1556, compiler: "" },
  jisheng_fang: { zh: "济生方", latin: "Jisheng Fang", year: 1253, compiler: "yan_yonghe" },
  jc_i001: { zh: "立斋外科发挥", latin: "Lizhai Waike Fahui", year: 1528, compiler: "xue_ji" },
  yizong_jinjian: { zh: "医宗金鉴", latin: "Yizong Jinjian", year: 1742, compiler: "" },
  jc_p0008a: { zh: "医宗金鉴·妇科心法要诀", latin: "Yizong Jinjian: Fuke Xinfa Yaojue", year: 1742, compiler: "" },
  // named by the historical readings as material to verify (approaches.js TO_VERIFY): held in part, the passage not found
  furen_daquan: { zh: "妇人大全良方", latin: "Furen Daquan Liangfang", year: 1237, compiler: "chen_ziming" },
  jc_o071: { zh: "医学心悟", latin: "Yixue Xinwu", year: 1732, compiler: "cheng_guopeng" },
};

/**
 * @typedef {{ id: string, cluster: string[], comment?: string, book: string, volume: string, section: string, page: string,
 *   who: string, attribution: number, site: "knee" | "leg", features: Record<string, "present" | "absent">, quote: string,
 *   reading: string, readingQuote: string, regimen: string, options: string[], outcome: "recovered" | "died" | "unknown", course: string,
 *   approach: string, flags: string[], disagree?: { pid: string, quote: string, who: string } }} HistCase
 */
/**
 * Knee and leg cases of 《古今医案按》 卷七 (膝痛, 鹤膝风, 脚气), each with the retelling 《名医类案》 gives of it in one
 * source cluster.  The features are what the passage records before treatment, nothing inferred from the outcome; a
 * response counts only where the text observed one (徐可豫's patient, warmed).  Every quotation occurs in its passage
 * character for character (tests/test_clinic.py).
 * @type {HistCase[]}
 */
export const CASES = [
  { id: "xu_keyu", cluster: ["cm_gujin_yian_an.01433", "cm_mingyi_leian.01233"], comment: "cm_gujin_yian_an.01434", book: "cm_gujin_yian_an",
    volume: "卷七", section: "膝痛", page: "525", who: "xu_keyu", attribution: 1, site: "knee",
    features: { swelling: "present", bilateral: "present", migratory: "present", fixed_pain: "absent", heat_response: "present", chest_symptoms: "present", night_pain: "present", female: "present" },
    quote: "以熱熨則攻左。熨左攻右", reading: "湿淫所中，继以惊伤胆；按语：痰随气动，升降作痛", readingQuote: "是濕淫所中，繼復驚傷膽",
    regimen: "卽令以帛纒胸少間。探咽喉間，涌青白涎沫幾斗許", options: ["emesis"], outcome: "recovered", course: "涌吐后发作渐止，三日不复作而愈", approach: "gongxie", flags: [] },
  { id: "zhang_tianze", cluster: ["cm_gujin_yian_an.01435", "cm_mingyi_leian.01234"], comment: "cm_gujin_yian_an.01437", book: "cm_gujin_yian_an",
    volume: "卷七", section: "鹤膝风", page: "526", who: "xue_ji", attribution: 0.8, site: "knee",
    features: { swelling: "present", bilateral: "absent", chest_symptoms: "present", phlegm_signs: "present", fatigue_poor_appetite: "present" },
    quote: "左膝腫痛。胸膈痞滿。飲食少思", reading: "按语：鹤膝风乃足三阴经亏损，寒湿乘虚而入", readingQuote: "鶴膝風乃足三陰經虧損",
    regimen: "用蔥熨法。及六君加炮薑。諸證頓退。飲食稍進。用補中益氣加蔓荆子。頭目清爽。肢體康徤。間與大防風湯十餘劑。補中益氣三十餘劑。而消。", options: ["scallion", "liujunzi", "buzhong", "dafangfeng"], outcome: "recovered", course: "温熨与补益后诸症渐退，约四十余剂而消", approach: "bu", flags: [] },
  { id: "woman_liuwei", cluster: ["cm_gujin_yian_an.01436", "cm_mingyi_leian.01235"], comment: "cm_gujin_yian_an.01437", book: "cm_gujin_yian_an",
    volume: "卷七", section: "鹤膝风", page: "526", who: "xue_ji", attribution: 0.8, site: "knee",
    features: { swelling: "present", bilateral: "present", deficiency_heat: "present", fatigue_poor_appetite: "present", chronic: "present", female: "present" },
    quote: "一婦人發熱口乾。月經不調", reading: "足三阴血虚火燥", readingQuote: "作足三陰血虚火燥治之",
    regimen: "用六味地黄丸。兩月餘。形體漸徤。飲食漸進。膝腫漸消。半載而痊。", options: ["liuwei"], outcome: "recovered", course: "两月余渐健，半年而愈", approach: "bu", flags: [] },
  { id: "li_gao", cluster: ["cm_gujin_yian_an.01438"], book: "cm_gujin_yian_an", volume: "卷七", section: "脚气", page: "527", who: "li_gao",
    attribution: 1, site: "leg", features: { hot_joint: "present", swelling: "present", overweight: "present", age_45: "absent" },
    quote: "足脛赤腫，痛不可忍", reading: "饮酒伤脾，湿热下流", readingQuote: "飲食下流之所致",
    regimen: "投以當歸拈痛湯一兩二錢，其痛减半。再服。腫悉除。只有右手指末微赤腫，以三稜針刺指爪甲端，多出黑血，赤腫全去。數日後，因食濕麵，肢體覺痛，再以枳實五分，大黄酒煨三錢，當歸一錢，羌活一錢五分。名曰枳實大黄湯。利兩行而痛止。", options: ["niantong", "bloodletting", "zhishi"], outcome: "recovered", course: "服药后痛减肿除；食湿面后复痛，再服而止", approach: "qingre", flags: ["redflag"] },
  { id: "zhang_congzheng", cluster: ["cm_gujin_yian_an.01439"], book: "cm_gujin_yian_an", volume: "卷七", section: "脚气", page: "528",
    who: "zhang_congzheng", attribution: 1, site: "knee",
    features: { swelling: "present", sudden_onset: "present", bilateral: "absent", cannot_bear_weight: "present" },
    quote: "忽一足發腫如瓠", reading: "肾脏风攻注脚膝", readingQuote: "此腎臟風攻注脚膝也",
    regimen: "乃以甘遂一兩木鱉子二箇，一雄一雌爲末，獖猪腰子二箇，批開，藥末一錢糝勻，濕紙裹數重，慢火煨熟，五更初細嚼，米飲下。", options: ["gansui"], outcome: "recovered", course: "泻下脓水后痛止，外敷而愈", approach: "gongxie", flags: ["toxic"],
    disagree: { pid: "cm_gujin_yian_an.01446", quote: "戴人項公之治法，殊可不必", who: "yu_zhen" } },
  { id: "zhao_liangren", cluster: ["cm_gujin_yian_an.01442"], book: "cm_gujin_yian_an", volume: "卷七", section: "脚气", page: "529",
    who: "zhao_liangren", attribution: 0.7, site: "leg",
    features: { bilateral: "present", heaviness: "present", walk_difficulty: "present", swelling: "present", recurrent: "present", overweight: "present" },
    quote: "一醫用北法瀉之，卽死於溺器上", reading: "精血不足于下，湿热太盛于上", readingQuote: "精血不足，濕熱太盛",
    regimen: "因用益精血於其下，清濕熱於其上。二方與之。", options: ["purge"], outcome: "died", course: "拒服补益之方；他医泻下后死亡", approach: "xia", flags: ["harm"] },
  { id: "xu_gutang", cluster: ["cm_gujin_yian_an.01445"], book: "cm_gujin_yian_an", volume: "卷七", section: "脚气", page: "529", who: "xu_gutang",
    attribution: 0.9, site: "leg", features: { age_45: "present", walk_difficulty: "present", cannot_bear_weight: "present", muscle_wasting: "present", chronic: "present" },
    quote: "患脚痛，卧不能起。年餘，脛與腿肉俱消", reading: "久痹致虚，先清后补", readingQuote: "初用當歸拈痛湯",
    regimen: "初用當歸拈痛湯，二服效，次用十全大補湯加枸杞子、防己、牛膝、萆薢，朝用六味地黄丸加虎脛骨、牛膝、川萆薢、鹿角膠。服三年矍鑠如初。", options: ["niantong", "shiquan", "tigerbone"], outcome: "recovered", course: "先清后补，服三年而康健", approach: "bu", flags: ["banned"] },
];
/**
 * Formulas recorded for the patterns of the traditional reading: candidates a physician may select once their own plan
 * is frozen — never a prescription, never with an amount (互联网诊疗监管细则（试行）第二十一条: a prescription is the
 * physician's own).  Each names the product it is entered as (PRODUCTS: its composition as its source gives it), the
 * patterns it is recorded for, the book and passage it rests on (its quotation the corpus's own text, tests/clinic), the
 * findings that passage describes (a closer fit), the passages its composition is taken from (each medicinal named there,
 * tests/clinic), and what to know before it (CAUTIONS).  Their evidence is classical:
 * modern trials for knee osteoarthritis are few and of low quality, and the page says so.  A pattern with no formula
 * whose source the corpus holds has none here (痰湿).
 * @typedef {{ id: string, product: string, patterns: string[], book: string, pid: string, place: string, quote: string,
 *   composition: string[], fit: string[], cautions: string[], dosage: [string, string][] }} Formula  `composition`: the passages its
 *   composition is taken from; `dosage`: the amounts and the use its source records, verbatim, passage by passage — history in
 *   old units, shown as such, never a modern dose
 * @type {Formula[]}
 */
export const FORMULAS = [
  { id: "fangfeng_tang", product: "fangfeng_tang", patterns: ["wind"], book: "jc_o038", pid: "jc_o038.02085", place: "卷七 痹证",
    quote: "防風湯治風痹、血痹", composition: ["jc_o038.02086"], fit: ["migratory"], cautions: [], dosage: [["jc_o038.02086", "防風（一錢半）　當歸（一錢）　赤茯苓（八分）　秦艽（八分）　赤芍藥（八分）　黃芩（八分）　獨活（八分）　桂心（五分）　杏仁（十四粒）　甘草（五分）"], ["jc_o038.02087", "薑水煎服。"]] },
  { id: "wutou_tang", product: "wutou_tang", patterns: ["cold"], book: "jinkui_yaolue", pid: "jinkui_yaolue.001.00142", place: "中风历节病",
    quote: "歷節不可屈伸疼痛烏頭湯主之", composition: ["jinkui_yaolue.001.00143"], fit: ["worse_cold", "pulse_tight"], cautions: ["aconite", "ephedra"], dosage: [["jinkui_yaolue.001.00143", "麻黄　芍藥　黄氐（各三两）　甘草　川烏（五枚㕮咀以蜜二升煎取一升即出烏豆）　右五味㕮咀四味以水三升煮取一升去滓内蜜煎中更煎之服七合不知盡服之"]] },
  { id: "juanbi_tang", product: "juanbi_tang", patterns: ["cold"], book: "jc_o038", pid: "jc_o038.02104", place: "卷七 痹证",
    quote: "蠲痹湯治寒痹", composition: ["jc_o038.02105"], fit: ["worse_cold", "heaviness"], cautions: [], dosage: [["jc_o038.02105", "當歸（一錢半）　芍藥（一錢半）　黃　（一錢半）　羌活（一錢半）　甘草（一錢）　片子薑黃（一錢半）"], ["jc_o038.02106", "薑、棗煎服。"]] },
  { id: "yiyiren_tang", product: "yiyiren_tang", patterns: ["damp"], book: "jc_o038", pid: "jc_o038.02103", place: "卷七 痹证",
    quote: "寒濕痹痛，薏苡仁湯", composition: ["jc_o038.02111", "jc_o038.02112"], fit: ["worse_damp", "worse_cold"], cautions: ["ephedra"], dosage: [["jc_o038.02111", "當歸（一兩）　芍藥（炒，一兩）　薏苡仁（一兩）　麻黃（一兩）　肉桂（一兩）　甘草（炙，一兩）"], ["jc_o038.02112", "蒼朮（米泔浸，炒，四兩）"], ["jc_o038.02113", "上銼，每服七錢，生薑三片，煎服。"], ["jc_o038.02114", "自汗減麻黃，熱減桂。"]] },
  { id: "fuling_chuanxiong", product: "fuling_chuanxiong", patterns: ["damp"], book: "jc_o038", pid: "jc_o038.02095", place: "卷七 痹证",
    quote: "濕勝，脈沉緩，留住不去，四肢麻木拘急，浮腫，茯苓川芎湯", composition: ["jc_o038.02096", "jc_o038.02097"], fit: ["heaviness", "swelling", "pulse_slippery"],
    cautions: ["ephedra"], dosage: [["jc_o038.02096", "赤茯苓（一兩）　桑白皮（一兩）　防風（半兩）　肉桂（半兩）　麻黃（去節，半兩）　川芎（半兩）"], ["jc_o038.02097", "芍藥（半兩）　當歸（半兩）　甘草（半兩）"], ["jc_o038.02098", "每用五錢，薑、棗煎服。"]] },
  // the source treats warm malaria (heat without cold, aching joints, a pulse "as normal"); later teaching applies it to heat bi
  { id: "baihu_guizhi", product: "baihu_guizhi", patterns: ["heat"], book: "jinkui_yaolue", pid: "jinkui_yaolue.001.00124", place: "疟病",
    quote: "身無寒但熱骨節疼煩時嘔白虎加桂枝湯主之", composition: ["jinkui_yaolue.001.00125"], fit: [], cautions: ["extended", "redflag"], dosage: [["jinkui_yaolue.001.00125", "知毋（六两）甘草（二两炙）石膏（一斤）粳米（二合）桂（去皮三两）　右剉每五錢水一盞半煎至八分去滓温服汗出即愈"]] },
  { id: "duhuo_jisheng", product: "duhuo_jisheng", patterns: ["deficiency"], book: "qianjin_yaofang", pid: "qianjin_yaofang.027.02084", place: "",
    quote: "喜流入脚膝為偏枯冷痺緩弱疼重", composition: ["qianjin_yaofang.027.02084"], fit: ["chronic", "worse_cold", "worse_damp"], cautions: [], dosage: [["qianjin_yaofang.027.02084", "獨活（三兩）　寄生（古今録驗用續斷）　杜仲　牛膝　細辛　秦芃　茯苓　桂心　防風　芎藭　乾地黄　人參　甘草　當歸　芍藥（各二兩）　右十五味㕮咀以水一斗煮取三升分三服温身勿冷"]] },
  { id: "sanbi_tang", product: "sanbi_tang", patterns: ["deficiency"], book: "jc_o038", pid: "jc_o038.02088", place: "卷七 痹证",
    quote: "三痹湯治風、寒、濕痹", composition: ["jc_o038.02089"], fit: ["chronic", "knee_weakness", "worse_cold", "worse_damp"], cautions: [],
    dosage: [["jc_o038.02089", "川續斷（錢半）　杜仲（薑炒，錢半）　防風（錢半，去蘆）　桂心（錢半）　細辛（錢半）　人參（錢半，去蘆）　白茯苓（錢半）　當歸（酒浸，錢半）　甘草（錢半）　白芍藥（錢半）　生地黃（一錢）　秦艽（一錢，去蘆）　川芎（一錢）　獨活（一錢，去蘆）　牛膝（酒浸，去蘆，一錢）　黃　（一錢）"], ["jc_o038.02090", "每服七錢，薑三片，棗二枚，水煎服。"]] },
  { id: "dafangfeng_tang", product: "dafangfeng_tang", patterns: ["deficiency"], book: "jc_i001", pid: "jc_i001.00465", place: "卷三",
    quote: "此鶴膝風也。與大防風湯", composition: ["yizong_jinjian.070.34782"], fit: ["swelling", "worse_cold"], cautions: ["aconite"], dosage: [["yizong_jinjian.070.34782", "人參（二錢）　防風　白术（土炒）　黄耆　牛膝　杜仲　當歸　熟地　白芍（酒炒）　川芎　羌活　甘草　附子（各一錢製）"], ["yizong_jinjian.070.34783", "生薑三片水二鍾煎八分食前服"]] },
  { id: "liuwei_dihuang", product: "liuwei_dihuang", patterns: ["deficiency"], book: "cm_gujin_yian_an", pid: "cm_gujin_yian_an.01436", place: "卷七 鹤膝风",
    quote: "作足三陰血虚火燥治之。用六味地黄丸", composition: ["jc_p0008a.00211"], fit: ["deficiency_heat", "fatigue_poor_appetite"], cautions: [], dosage: [["jc_p0008a.00211", "熟地 (蒸曬九次) 八兩　山藥四兩　茯苓 ( 乳拌 ) 三兩　山萸肉 (酒浸) 四兩　丹皮三兩　澤瀉三兩煉蜜為丸，如梧桐子大，每服三錢。"]] },
];
export const FORMULA = Object.fromEntries(FORMULAS.map((x) => [x.id, x]));
/** What to know before a formula is selected. */
export const CAUTIONS = {
  aconite: "含乌头类：有毒，须炮制、先煎久煎，按药典核对用量",
  ephedra: "含麻黄：可升高血压、加快心率",
  redflag: "红肿热痛：现代就诊须先排除感染与痛风",
  extended: "原文主治温疟；后世用于热痹",
};
/** The products a physician may enter for a medicine of the pathway (recommend.js). */
export const ACTION_PRODUCTS = { topical_nsaid: ["diclofenac_gel", "flurbiprofen_patch"], oral_nsaid: ["ibuprofen", "loxoprofen", "celecoxib"] };

/**
 * How each case treats: the reading of its approach, for diversity and for the comparison of disagreements.
 * @type {Record<string, string>}
 */
export const APPROACHES = { gongxie: "攻邪", bu: "补益", qingre: "清热利湿", xia: "泻下" };

// ------------------------------------------------------------------ medicines, herbs and foods

/**
 * Ingredients and their classes.  `herb` marks a Chinese medicinal (a proper noun, with its pinyin); `max` an adult
 * daily maximum by route (mg) from its label; `food` the key of the same substance in the diet's foods (药食同源).
 * @typedef {{ zh: string, cls: string[], herb?: string, max?: Record<string, number>, food?: string }} Ingredient
 * @type {Record<string, Ingredient>}
 */
export const INGREDIENTS = {
  paracetamol: { zh: "对乙酰氨基酚", cls: ["analgesic"], max: { oral: 4000 } },
  ibuprofen: { zh: "布洛芬", cls: ["nsaid"] },
  diclofenac: { zh: "双氯芬酸", cls: ["nsaid"] },
  flurbiprofen: { zh: "氟比洛芬", cls: ["nsaid"] },
  loxoprofen: { zh: "洛索洛芬", cls: ["nsaid"] },
  naproxen: { zh: "萘普生", cls: ["nsaid"] },
  meloxicam: { zh: "美洛昔康", cls: ["nsaid"] },
  celecoxib: { zh: "塞来昔布", cls: ["nsaid", "coxib"] },
  etoricoxib: { zh: "依托考昔", cls: ["nsaid", "coxib"] },
  aspirin: { zh: "阿司匹林（镇痛剂量）", cls: ["nsaid"] },
  aspirin_low: { zh: "阿司匹林（小剂量）", cls: ["antiplatelet"] },
  clopidogrel: { zh: "氯吡格雷", cls: ["antiplatelet"] },
  warfarin: { zh: "华法林", cls: ["anticoagulant", "vka"] },
  rivaroxaban: { zh: "利伐沙班", cls: ["anticoagulant"] },
  sertraline: { zh: "舍曲林", cls: ["ssri"] },
  prednisone: { zh: "泼尼松", cls: ["corticosteroid"] },
  benazepril: { zh: "贝那普利", cls: ["acei"] },
  valsartan: { zh: "缬沙坦", cls: ["arb"] },
  hctz: { zh: "氢氯噻嗪", cls: ["diuretic"] },
  furosemide: { zh: "呋塞米", cls: ["diuretic"] },
  omeprazole: { zh: "奥美拉唑", cls: ["ppi"] },
  tramadol: { zh: "曲马多", cls: ["opioid_weak"] },
  glucosamine: { zh: "氨基葡萄糖", cls: ["glucosamine"] },
  // Chinese medicinals: proper nouns
  danshen: { zh: "丹参", cls: ["herb"], herb: "Danshen" },
  danggui: { zh: "当归", cls: ["herb"], herb: "Danggui", food: "danggui" },
  ginkgo: { zh: "银杏叶", cls: ["herb"], herb: "Yinxingye" },
  gancao: { zh: "甘草", cls: ["herb", "glycyrrhizin"], herb: "Gancao" },
  huangqi: { zh: "黄芪", cls: ["herb"], herb: "Huangqi", food: "huangqi" },
  gouqi: { zh: "枸杞子", cls: ["herb"], herb: "Gouqizi", food: "goji" },
  chenpi: { zh: "陈皮", cls: ["herb"], herb: "Chenpi", food: "chenpi" },
  juhua: { zh: "菊花", cls: ["herb"], herb: "Juhua", food: "chrysanthemum" },
  shanzha: { zh: "山楂", cls: ["herb"], herb: "Shanzha", food: "hawthorn" },
  yuzhu: { zh: "玉竹", cls: ["herb"], herb: "Yuzhu", food: "yuzhu" },
  fuling: { zh: "茯苓", cls: ["herb"], herb: "Fuling", food: "poria" },
  fuzi: { zh: "附子（制）", cls: ["herb", "aconite"], herb: "Fuzi" },
  zhichuanwu: { zh: "制川乌", cls: ["herb", "aconite"], herb: "Zhichuanwu" },
  zhicaowu: { zh: "制草乌", cls: ["herb", "aconite"], herb: "Zhicaowu" },
  shengchuanwu: { zh: "生川乌", cls: ["herb", "aconite", "toxic"], herb: "Shengchuanwu" },
  gansui: { zh: "甘遂", cls: ["herb", "toxic"], herb: "Gansui" },
  maqianzi: { zh: "生马钱子", cls: ["herb", "toxic"], herb: "Shengmaqianzi" },
  banxia: { zh: "半夏", cls: ["herb"], herb: "Banxia" },
  beimu: { zh: "贝母", cls: ["herb"], herb: "Beimu" },
  gualou: { zh: "瓜蒌", cls: ["herb"], herb: "Gualou" },
  lilu: { zh: "藜芦", cls: ["herb"], herb: "Lilu" },
  xixin: { zh: "细辛", cls: ["herb"], herb: "Xixin" },
  shaoyao: { zh: "芍药", cls: ["herb"], herb: "Shaoyao" },
  renshen: { zh: "人参", cls: ["herb"], herb: "Renshen" },
  haizao: { zh: "海藻", cls: ["herb"], herb: "Haizao" },
  duhuo: { zh: "独活", cls: ["herb"], herb: "Duhuo" },
  sangjisheng: { zh: "桑寄生", cls: ["herb"], herb: "Sangjisheng" },
  xuduan: { zh: "续断", cls: ["herb"], herb: "Xuduan" },
  duzhong: { zh: "杜仲", cls: ["herb"], herb: "Duzhong" },
  niuxi: { zh: "牛膝", cls: ["herb"], herb: "Niuxi" },
  qinjiao: { zh: "秦艽", cls: ["herb"], herb: "Qinjiao" },
  rougui: { zh: "肉桂", cls: ["herb"], herb: "Rougui" },
  fangfeng: { zh: "防风", cls: ["herb"], herb: "Fangfeng" },
  chuanxiong: { zh: "川芎", cls: ["herb"], herb: "Chuanxiong" },
  dihuang: { zh: "地黄", cls: ["herb"], herb: "Dihuang" },
  shudihuang: { zh: "熟地黄", cls: ["herb"], herb: "Shudihuang" },
  shanzhuyu: { zh: "山茱萸", cls: ["herb"], herb: "Shanzhuyu" },
  shanyao: { zh: "山药", cls: ["herb"], herb: "Shanyao", food: "yam" },
  zexie: { zh: "泽泻", cls: ["herb"], herb: "Zexie" },
  mudanpi: { zh: "牡丹皮", cls: ["herb"], herb: "Mudanpi" },
  dannanxing: { zh: "胆南星", cls: ["herb"], herb: "Dannanxing" },
  dilong: { zh: "地龙", cls: ["herb"], herb: "Dilong" },
  ruxiang: { zh: "乳香", cls: ["herb"], herb: "Ruxiang" },
  moyao: { zh: "没药", cls: ["herb"], herb: "Moyao" },
  hugu: { zh: "虎骨", cls: ["herb", "banned"], herb: "Hugu" },
  huangqin: { zh: "黄芩", cls: ["herb"], herb: "Huangqin" },
  xingren: { zh: "苦杏仁", cls: ["herb"], herb: "Kuxingren" },
  mahuang: { zh: "麻黄", cls: ["herb", "ephedra"], herb: "Mahuang" },
  qianghuo: { zh: "羌活", cls: ["herb"], herb: "Qianghuo" },
  jianghuang: { zh: "姜黄", cls: ["herb"], herb: "Jianghuang" },
  yiyiren: { zh: "薏苡仁", cls: ["herb"], herb: "Yiyiren", food: "coix" },
  cangzhu: { zh: "苍术", cls: ["herb"], herb: "Cangzhu" },
  baizhu: { zh: "白术", cls: ["herb"], herb: "Baizhu" },
  sangbaipi: { zh: "桑白皮", cls: ["herb"], herb: "Sangbaipi" },
  zhimu: { zh: "知母", cls: ["herb"], herb: "Zhimu" },
  shigao: { zh: "石膏", cls: ["herb"], herb: "Shigao" },
  guizhi: { zh: "桂枝", cls: ["herb"], herb: "Guizhi" },
  jingmi: { zh: "粳米", cls: ["herb"], herb: "Jingmi", food: "rice" },
  fengmi: { zh: "蜂蜜", cls: ["herb"], herb: "Fengmi", food: "honey" },
};

/**
 * Products a clinician picks from: what they contain.  A strength is the clinician's to enter from the label in hand —
 * a template names no amount, so two products that share an ingredient are summed only once both amounts are known
 * (medication.js).  `formula`: a classical formula or Chinese patent medicine (a proper noun, with its pinyin).
 * @typedef {{ id: string, zh: string, items: string[], route: "oral" | "topical", formula?: string, verify?: boolean }} Product
 * @type {Product[]}
 */
export const PRODUCTS = [
  { id: "ibuprofen", zh: "布洛芬（缓释胶囊等）", items: ["ibuprofen"], route: "oral" },
  { id: "loxoprofen", zh: "洛索洛芬钠片", items: ["loxoprofen"], route: "oral" },
  { id: "celecoxib", zh: "塞来昔布胶囊", items: ["celecoxib"], route: "oral" },
  { id: "diclofenac_gel", zh: "双氯芬酸（外用凝胶或乳胶剂）", items: ["diclofenac"], route: "topical" },
  { id: "flurbiprofen_patch", zh: "氟比洛芬凝胶贴膏（外用）", items: ["flurbiprofen"], route: "topical" },
  { id: "paracetamol", zh: "对乙酰氨基酚片", items: ["paracetamol"], route: "oral" },
  { id: "cold_combo", zh: "含对乙酰氨基酚的复方感冒药（成分以说明书为准）", items: ["paracetamol"], route: "oral", verify: true },
  { id: "aspirin_low", zh: "阿司匹林肠溶片（小剂量）", items: ["aspirin_low"], route: "oral" },
  { id: "clopidogrel", zh: "氯吡格雷片", items: ["clopidogrel"], route: "oral" },
  { id: "warfarin", zh: "华法林钠片", items: ["warfarin"], route: "oral" },
  { id: "rivaroxaban", zh: "利伐沙班片", items: ["rivaroxaban"], route: "oral" },
  { id: "valsartan", zh: "缬沙坦胶囊", items: ["valsartan"], route: "oral" },
  { id: "benazepril", zh: "贝那普利片", items: ["benazepril"], route: "oral" },
  { id: "hctz", zh: "氢氯噻嗪片", items: ["hctz"], route: "oral" },
  { id: "furosemide", zh: "呋塞米片", items: ["furosemide"], route: "oral" },
  { id: "sertraline", zh: "舍曲林片", items: ["sertraline"], route: "oral" },
  { id: "prednisone", zh: "泼尼松片", items: ["prednisone"], route: "oral" },
  { id: "omeprazole", zh: "奥美拉唑肠溶胶囊", items: ["omeprazole"], route: "oral" },
  { id: "tramadol", zh: "曲马多（缓释片等）", items: ["tramadol"], route: "oral" },
  { id: "glucosamine", zh: "氨基葡萄糖（药品或保健品）", items: ["glucosamine"], route: "oral" },
  { id: "ginkgo", zh: "银杏叶制剂", items: ["ginkgo"], route: "oral", verify: true },
  { id: "danshen", zh: "丹参制剂", items: ["danshen"], route: "oral", verify: true },
  { id: "sanbi_tang", zh: "三痹汤", formula: "Sanbi Tang", route: "oral",
    items: ["xuduan", "duzhong", "fangfeng", "rougui", "xixin", "renshen", "fuling", "danggui", "gancao", "shaoyao", "dihuang", "qinjiao", "chuanxiong", "duhuo", "niuxi", "huangqi"] },
  { id: "duhuo_jisheng", zh: "独活寄生汤", formula: "Duhuo Jisheng Tang", route: "oral",
    items: ["duhuo", "sangjisheng", "duzhong", "niuxi", "xixin", "qinjiao", "fuling", "rougui", "fangfeng", "chuanxiong", "renshen", "gancao", "danggui", "shaoyao", "dihuang"] },
  { id: "liuwei_dihuang", zh: "六味地黄丸", formula: "Liuwei Dihuang Wan", route: "oral", items: ["shudihuang", "shanzhuyu", "shanyao", "zexie", "mudanpi", "fuling"] },
  { id: "xiao_huoluo", zh: "小活络丸", formula: "Xiao Huoluo Wan", route: "oral", items: ["dannanxing", "zhichuanwu", "zhicaowu", "dilong", "ruxiang", "moyao"], verify: true },
  { id: "fangfeng_tang", zh: "防风汤", formula: "Fangfeng Tang", route: "oral",
    items: ["fangfeng", "danggui", "fuling", "qinjiao", "shaoyao", "huangqin", "duhuo", "rougui", "xingren", "gancao"] },
  { id: "wutou_tang", zh: "乌头汤", formula: "Wutou Tang", route: "oral", items: ["mahuang", "shaoyao", "huangqi", "gancao", "shengchuanwu", "fengmi"] },
  { id: "juanbi_tang", zh: "蠲痹汤", formula: "Juanbi Tang", route: "oral", items: ["danggui", "shaoyao", "huangqi", "qianghuo", "gancao", "jianghuang"] },
  { id: "yiyiren_tang", zh: "薏苡仁汤", formula: "Yiyiren Tang", route: "oral", items: ["danggui", "shaoyao", "yiyiren", "mahuang", "rougui", "gancao", "cangzhu"] },
  { id: "fuling_chuanxiong", zh: "茯苓川芎汤", formula: "Fuling Chuanxiong Tang", route: "oral",
    items: ["fuling", "sangbaipi", "fangfeng", "rougui", "mahuang", "chuanxiong", "shaoyao", "danggui", "gancao"] },
  { id: "baihu_guizhi", zh: "白虎加桂枝汤", formula: "Baihu jia Guizhi Tang", route: "oral", items: ["zhimu", "gancao", "shigao", "jingmi", "guizhi"] },
  { id: "dafangfeng_tang", zh: "大防风汤", formula: "Da Fangfeng Tang", route: "oral",
    items: ["renshen", "fangfeng", "baizhu", "huangqi", "niuxi", "duzhong", "danggui", "shudihuang", "shaoyao", "chuanxiong", "qianghuo", "gancao", "fuzi"] },
];
export const PRODUCT = Object.fromEntries(PRODUCTS.map((x) => [x.id, x]));

/** 十八反: pairs the pharmacopoeia says not to use together (each medicinal's 【注意】). */
export const INCOMPATIBLE = [
  ["gancao", ["gansui", "haizao"]],
  ["zhichuanwu", ["banxia", "beimu", "gualou"]], ["zhicaowu", ["banxia", "beimu", "gualou"]], ["fuzi", ["banxia", "beimu", "gualou"]],
  ["shengchuanwu", ["banxia", "beimu", "gualou"]],
  ["lilu", ["renshen", "danshen", "xixin", "shaoyao"]],
];

/**
 * Interactions between classes (or a class and a finding): severity `block` (not together), `hold` (held until a
 * clinician or pharmacist resolves it), `caution` (to weigh and monitor), `info`.
 * @typedef {{ id: string, zh: string, sev: "block" | "hold" | "caution" | "info", a: string, b?: string, finding?: string, src: Ref[] }} Interaction
 * @type {Interaction[]}
 */
export const INTERACTIONS = [
  { id: "nsaid_anticoagulant", zh: "NSAID 与抗凝药合用：出血风险增加", sev: "hold", a: "nsaid", b: "anticoagulant", src: [["nsaid_label", ""]] },
  { id: "nsaid_antiplatelet", zh: "NSAID 与抗血小板药合用：胃肠出血风险增加；布洛芬可能减弱小剂量阿司匹林的抗血小板作用", sev: "caution", a: "nsaid", b: "antiplatelet", src: [["nsaid_label", ""], ["fda_ibu", ""]] },
  { id: "nsaid_ssri", zh: "NSAID 与 SSRI 合用：胃肠出血风险增加", sev: "caution", a: "nsaid", b: "ssri", src: [["nsaid_label", ""]] },
  { id: "nsaid_steroid", zh: "NSAID 与口服糖皮质激素合用：胃肠溃疡与出血风险增加", sev: "caution", a: "nsaid", b: "corticosteroid", src: [["nsaid_label", ""]] },
  { id: "nsaid_acei", zh: "NSAID 可减弱降压药作用并影响肾功能：监测血压与肾功能", sev: "caution", a: "nsaid", b: "acei", src: [["nsaid_label", ""]] },
  { id: "nsaid_arb", zh: "NSAID 可减弱降压药作用并影响肾功能：监测血压与肾功能", sev: "caution", a: "nsaid", b: "arb", src: [["nsaid_label", ""]] },
  { id: "nsaid_diuretic", zh: "NSAID 可减弱利尿剂作用并影响肾功能", sev: "caution", a: "nsaid", b: "diuretic", src: [["nsaid_label", ""]] },
  { id: "nsaid_ckd", zh: "肾功能下降者使用 NSAID：需权衡肾脏风险", sev: "hold", a: "nsaid", finding: "ckd", src: [["ng226", "1.4.4"]] },
  { id: "nsaid_gi", zh: "消化性溃疡或出血史者使用 NSAID：需权衡胃肠风险", sev: "hold", a: "nsaid", finding: "gi_bleed_history", src: [["ng226", "1.4.4"]] },
  { id: "nsaid_cv", zh: "心血管病患者使用 NSAID：需权衡心血管风险", sev: "caution", a: "nsaid", finding: "cv_disease", src: [["ng226", "1.4.4"]] },
  { id: "nsaid_allergy", zh: "NSAID 或阿司匹林过敏：不能使用 NSAID", sev: "block", a: "nsaid", finding: "allergy_nsaid", src: [["nsaid_label", ""]] },
  { id: "aspirin_allergy", zh: "NSAID 或阿司匹林过敏：不能使用阿司匹林（含小剂量）", sev: "block", a: "i:aspirin_low", finding: "allergy_nsaid", src: [["nsaid_label", ""]] },
  { id: "nsaid_pregnancy", zh: "妊娠或可能妊娠：NSAID 须按说明书与专科意见", sev: "hold", a: "nsaid", finding: "pregnancy", src: [["nsaid_label", ""]] },
  { id: "warfarin_danshen", zh: "华法林与丹参合用：抗凝作用增强（INR 升高）", sev: "hold", a: "vka", b: "i:danshen", src: [["chan2001", ""]] },
  { id: "warfarin_danggui", zh: "华法林与当归合用：抗凝作用增强（INR 升高）", sev: "hold", a: "vka", b: "i:danggui", src: [["page1999", ""]] },
  { id: "warfarin_goji", zh: "华法林与枸杞子合用：抗凝作用增强（INR 升高）", sev: "hold", a: "vka", b: "i:gouqi", src: [["lam2001", ""]] },
  { id: "warfarin_ginkgo", zh: "华法林与银杏合用：出血风险", sev: "hold", a: "vka", b: "i:ginkgo", src: [["izzo2009", ""]] },
  { id: "antiplatelet_ginkgo", zh: "抗血小板药与银杏合用：出血风险", sev: "caution", a: "antiplatelet", b: "i:ginkgo", src: [["izzo2009", ""]] },
  { id: "licorice_diuretic", zh: "甘草与利尿剂合用：低钾风险", sev: "caution", a: "glycyrrhizin", b: "diuretic", src: [["nccih_licorice", ""]] },
  { id: "licorice_steroid", zh: "甘草与糖皮质激素合用：低钾风险", sev: "caution", a: "glycyrrhizin", b: "corticosteroid", src: [["nccih_licorice", ""]] },
  { id: "licorice_htn", zh: "甘草（甘草酸）可升高血压、致水钠潴留", sev: "caution", a: "glycyrrhizin", finding: "hypertension", src: [["nccih_licorice", ""]] },
  // a contraindication of the medicine itself, whatever the pathway or specialty: 孕婦禁用 (the Department of Health)
  { id: "aconite_pregnancy", zh: "妊娠或可能妊娠：乌头类（川乌、草乌、附子）孕妇禁用", sev: "block", a: "aconite", finding: "pregnancy", src: [["hk_aconite", "使用注意"]] },
  { id: "aconite", zh: "乌头类有毒：须先煎、久煎，按药典核对用量", sev: "caution", a: "aconite", src: [["cn_pharm", ""]] },
  { id: "ephedra_htn", zh: "麻黄（含麻黄碱）可升高血压、加快心率：高血压者须权衡", sev: "caution", a: "ephedra", finding: "hypertension", src: [["nccih_ephedra", ""]] },
  { id: "ephedra_cv", zh: "麻黄（含麻黄碱）与心血管病：可致心律失常、心肌梗死或卒中", sev: "hold", a: "ephedra", finding: "cv_disease", src: [["nccih_ephedra", ""]] },
  { id: "toxic", zh: "医疗用毒性药品：须核对品种、炮制与用量，由药师审核", sev: "hold", a: "toxic", src: [["cn_toxic", ""]] },
  { id: "banned", zh: "禁止药用（虎骨）", sev: "block", a: "banned", src: [["cn_tiger", ""]] },
  { id: "glucosamine", zh: "不推荐氨基葡萄糖用于骨关节炎", sev: "info", a: "glucosamine", src: [["ng226", "1.4.6"]] },
];

/** What the medication review checks, named when it finds nothing. */
export const CHECKED = [
  "同一成分的重复与每日总量（仅在成分、单位、途径可比时相加）", "全身用 NSAID 的重复", "NSAID 与抗凝、抗血小板、SSRI、激素、降压药、利尿剂",
  "NSAID 与肾功能、消化道出血史、心血管病、过敏、妊娠", "华法林与丹参、当归、枸杞子、银杏", "甘草与利尿剂、激素、高血压",
  "十八反", "医疗用毒性药品与乌头类", "禁止药用的物质", "药膳中的药食同源物质与方药成分的重叠",
  "麻黄与高血压、心血管病", "妊娠或可能妊娠时的中药方剂",
];
/** What it does not check, said with every review. */
export const NOT_CHECKED = "不核对：剂量是否适合本人（肝肾功能、体重、年龄的调整）、个体过敏史以外的不良反应、产品真伪与质量。处方由医师本人开具，本工作区不生成处方。";

// ------------------------------------------------------------------ the local frequency of an action, and the synthetic denominators

/**
 * Synthetic denominators (documented, eligible) for synthetic encounters: illustrative, not anyone's practice.
 * @type {Record<string, number[]>}
 */
export const SYNTHETIC_COUNTS = {
  walking_aid: [4, 120], supervised_exercise: [31, 120], falls: [9, 120], weight: [52, 120], exercise: [88, 120], education: [101, 120],
  review: [97, 120], topical_nsaid: [64, 120], oral_nsaid: [40, 120], ia_steroid: [6, 120], referral_surgery: [5, 120],
  manual_therapy: [11, 120], brace: [7, 120],
};
/**
 * The same as a sparse record (0 of 8), to show a reminder abstain.
 * @type {Record<string, number[]>}
 */
export const SPARSE_COUNTS = { walking_aid: [0, 8] };
