// @ts-check
// What every consultation is screened for, whatever its specialty (docs/clinic.md, the red flags): the findings that
// call for emergency or urgent care, the rules that read them, and NEWS2 from the vital signs — each with its source,
// checked on the date below.  The rules read findings as the knee pack's do (facts.js: present or absent, an unknown one
// never imputed).  For adults: under 16, and in pregnancy for NEWS2, the page says these are not the standard to use.

/** The tables' version, and the date they are due to be checked again against their sources. */
export const UNIVERSAL_VERSION = "taoclin-universal/2026-12-10";
export const UNIVERSAL_REVIEW_BY = "2027-06-05";

/** @typedef {{ cite: string, title: string, where: string, url: string }} Source */
/**
 * Each source as checked on 2026-12-05 against its official text (NICE's from copies of its own PDFs: its site refused
 * the fetch, so each recommendation is cited by its number as the PDF numbers it).
 * @type {Record<string, Source>}
 */
export const UNIVERSAL_SOURCES = {
  news2: { cite: "RCP NEWS2 (2017)", title: "National Early Warning Score (NEWS) 2: standardising the assessment of acute-illness severity in the NHS", where: "GB", url: "https://www.rcp.ac.uk/resources/national-early-warning-score-news-2/" },
  ng128: { cite: "NICE NG128", title: "Stroke and transient ischaemic attack in over 16s: diagnosis and initial management (2019, updated 2022)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng128" },
  cg95: { cite: "NICE CG95", title: "Recent-onset chest pain of suspected cardiac origin: assessment and diagnosis (2010, updated 2016)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/cg95" },
  rcuk_anaphylaxis: { cite: "Resuscitation Council UK (2021)", title: "Emergency treatment of anaphylaxis: guidelines for healthcare providers", where: "GB", url: "https://www.resus.org.uk/library/additional-guidance/guidance-anaphylaxis/emergency-treatment-anaphylactic-reactions" },
  rcuk_abcde: { cite: "Resuscitation Council UK", title: "The ABCDE approach (updated 2024)", where: "GB", url: "https://www.resus.org.uk/library/abcde-approach" },
  cg150: { cite: "NICE CG150", title: "Headaches in over 12s: diagnosis and management", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/cg150" },
  ng240: { cite: "NICE NG240", title: "Meningitis (bacterial) and meningococcal disease: recognition, diagnosis and management (2024)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng240" },
  ng126: { cite: "NICE NG126", title: "Ectopic pregnancy and miscarriage: diagnosis and initial management (2019)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng126" },
  ng201: { cite: "NICE NG201", title: "Antenatal care (2021)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng201" },
  rcog_gtg63: { cite: "RCOG Green-top 63", title: "Antepartum Haemorrhage (Green-top Guideline No. 63, 2011)", where: "GB", url: "https://www.rcog.org.uk/media/pwdi1tef/gtg_63.pdf" },
  cg141: { cite: "NICE CG141", title: "Acute upper gastrointestinal bleeding in over 16s: management (2012, updated 2016)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/cg141" },
  ng225: { cite: "NICE NG225", title: "Self-harm: assessment, management and preventing recurrence (2022)", where: "GB-ENG", url: "https://www.nice.org.uk/guidance/ng225" },
  girft_ces: { cite: "NHS England GIRFT (2026)", title: "Spinal Surgery: National Suspected Cauda Equina Syndrome (CES) Pathway", where: "GB-ENG", url: "https://gettingitrightfirsttime.co.uk/wp-content/uploads/2026/04/National-Suspected-Cauda-Equina-Pathway-March-2026.pdf" },
};

/**
 * The red-flag findings, by system.  `fever` and `pregnancy` are the knee pack's own findings (knowledge.js: fever
 * ≥ 38 °C; pregnant or possibly pregnant), read the same way here.
 * @type {{ id: string, group: string, zh: string }[]}
 */
export const RED_FLAGS = [
  { id: "face_droop", group: "neuro", zh: "突发口角歪斜或一侧面部下垂" },
  { id: "limb_weakness", group: "neuro", zh: "突发一侧肢体无力或麻木" },
  { id: "speech_disturbance", group: "neuro", zh: "突发言语不清、失语或听不懂话" },
  { id: "thunderclap", group: "neuro", zh: "突发剧烈头痛，5分钟内达到最重" },
  { id: "reduced_consciousness", group: "neuro", zh: "意识水平下降或新发意识模糊" },
  { id: "neck_stiffness", group: "neuro", zh: "颈项强直" },
  { id: "chest_pain_long", group: "cardio", zh: "胸痛（或手臂、背部、下颌痛）持续超过15分钟" },
  { id: "chest_pain_with", group: "cardio", zh: "胸痛伴恶心呕吐、大汗或气促" },
  { id: "haemo_unstable", group: "cardio", zh: "血流动力学不稳定（低血压、晕厥、休克表现）" },
  { id: "abc_threat", group: "cardio", zh: "突发气道、呼吸或循环问题（喉头紧、喘鸣、严重气促、晕倒）" },
  { id: "skin_mucosal", group: "cardio", zh: "皮肤或黏膜改变（风团、潮红、唇舌或咽喉肿胀）" },
  { id: "fever", group: "infection", zh: "" },
  { id: "nonblanching_rash", group: "infection", zh: "压之不褪色的皮疹（瘀点、瘀斑）" },
  { id: "rash_spreading", group: "infection", zh: "不褪色皮疹迅速扩散，或紫癜直径超过2毫米" },
  { id: "haematemesis", group: "gi", zh: "呕血（含咖啡渣样物）" },
  { id: "melaena", group: "gi", zh: "黑便（柏油样便）" },
  { id: "pregnancy", group: "obstetric", zh: "" },
  { id: "pelvic_pain", group: "obstetric", zh: "下腹痛或盆腔痛" },
  { id: "pelvic_tenderness", group: "obstetric", zh: "查体：腹部或盆腔压痛，或宫颈举痛" },
  { id: "vaginal_bleeding", group: "obstetric", zh: "阴道流血" },
  { id: "saddle_anaesthesia", group: "spine", zh: "会阴、肛周或生殖器感觉改变（鞍区麻木）" },
  { id: "bladder_bowel", group: "spine", zh: "新发排尿起始困难或尿流感觉减退，或直肠充盈感消失" },
  { id: "bilateral_leg_deficit", group: "spine", zh: "双下肢严重或进行性神经功能缺损（如无力）" },
  { id: "suicidal_intent", group: "mental", zh: "当前有自杀想法，并有计划或意图" },
  { id: "self_harm", group: "mental", zh: "近期自伤" },
];
/** The groups, in the order the screen shows them. */
export const FLAG_GROUPS = [["neuro", "神经"], ["cardio", "心肺与循环"], ["infection", "感染"], ["gi", "消化"], ["obstetric", "妇产"], ["spine", "脊柱"], ["mental", "精神"]];
/** The red-flag findings the knee pack does not already define. */
export const NEW_FLAG_IDS = RED_FLAGS.filter((f) => f.zh).map((f) => f.id);
export const FLAG_IDS = RED_FLAGS.map((f) => f.id);

/** @typedef {{ is: (id: string) => boolean, no: (id: string) => boolean }} Reads */
/**
 * The universal rules, each as its source says it (the place in brackets): met → emergency or urgent care first, the
 * routine plan suspended, a handoff before signing.  Where a source gives no urgency, the rule says what it does say.
 * @type {{ id: string, zh: string, act: string, level: "emergency" | "urgent", when: (f: Reads) => boolean, src: [string, string][] }[]}
 */
export const UNIVERSAL = [
  { id: "u_stroke", zh: "疑似卒中或短暂性脑缺血发作（FAST 阳性）", level: "emergency", act: "立即按本地卒中急救路径处理（如呼叫120）；记下发病时间；记录交接",
    when: (f) => f.is("face_droop") || f.is("limb_weakness") || f.is("speech_disturbance"), src: [["ng128", "1.1.1"]] },
  { id: "u_acs", zh: "疑似急性冠脉综合征", level: "emergency",
    act: "现有胸痛，或12小时内有胸痛而静息12导联心电图异常或无法做：急诊转诊（120）；其余当日紧急评估；记录交接",
    when: (f) => f.is("chest_pain_long") || f.is("chest_pain_with"), src: [["cg95", "1.2.1.3, 1.2.1.7–1.2.1.8"]] },
  { id: "u_anaphylaxis", zh: "疑似严重过敏反应", level: "emergency", act: "立即呼叫急救（120），按本地过敏反应急救流程处理；记录交接",
    when: (f) => f.is("abc_threat") && f.is("skin_mucosal"), src: [["rcuk_anaphylaxis", "Recognition"]] },
  { id: "u_abc", zh: "危及生命的气道、呼吸或循环问题", level: "emergency", act: "按 ABCDE 先处理危及生命的问题，尽早呼救（如呼叫120）；记录交接",
    when: (f) => f.is("abc_threat") || f.is("haemo_unstable"), src: [["rcuk_abcde", ""]] },
  { id: "u_meningococcal", zh: "强烈怀疑脑膜炎球菌病", level: "emergency", act: "作为急症立即转送医院（120）；记录交接",
    when: (f) => f.is("rash_spreading") || (f.is("nonblanching_rash") && (f.is("fever") || f.is("neck_stiffness") || f.is("reduced_consciousness"))),
    src: [["ng240", "1.1.9, 1.1.13"]] },
  { id: "u_meningitis", zh: "疑似细菌性脑膜炎", level: "emergency", act: "作为急症立即转送医院（120）；记录交接",
    when: (f) => f.is("fever") && (f.is("neck_stiffness") || f.is("reduced_consciousness")), src: [["ng240", "1.1.4–1.1.6"]] },
  { id: "u_thunderclap", zh: "头痛危险信号：雷击样头痛", level: "urgent", act: "当即评估，考虑进一步检查或转诊（须排除蛛网膜下腔出血等）；记录交接",
    when: (f) => f.is("thunderclap"), src: [["cg150", "1.1.1"]] },
  { id: "u_gi_bleed", zh: "疑似急性上消化道出血", level: "urgent",
    act: "送医院评估：首次评估用 Glasgow-Blatchford 评分，仅 0 分者可考虑早期出院；血流动力学不稳者先复苏；记录交接",
    when: (f) => f.is("haematemesis") || f.is("melaena"), src: [["cg141", "1.1.1–1.1.2, 1.3.1"]] },
  { id: "u_ectopic", zh: "妊娠伴腹痛与压痛：须排除异位妊娠", level: "urgent",
    act: "妊娠试验阳性者立即转早孕评估或妇科急诊（未做者先做妊娠试验）；血流动力学不稳者直接送急诊；记录交接",
    when: (f) => f.is("pregnancy") && f.is("pelvic_pain") && f.is("pelvic_tenderness"), src: [["ng126", "1.3.1, 1.3.5, 1.3.7"]] },
  { id: "u_early_bleed", zh: "妊娠出血伴腹痛", level: "urgent",
    act: "孕13周及以内：转早孕评估或妇科，紧急程度视情况而定；13周后：转上级医院产科复查；24+0 周起为产前出血：转至有复苏与急诊手术分娩条件的医院产科；血流动力学不稳者直接送急诊；记录交接",
    when: (f) => f.is("pregnancy") && f.is("vaginal_bleeding") && f.is("pelvic_pain"),
    src: [["ng126", "1.3.1, 1.3.9"], ["ng201", "1.4.17"], ["rcog_gtg63", "sections 1, 6 and 7"]] },
  { id: "u_cauda", zh: "疑似马尾综合征", level: "emergency", act: "伴腰背或腿痛、症状14天内新发或加重：立即转有急诊 MRI 的医院；记录交接",
    when: (f) => f.is("saddle_anaesthesia") || f.is("bladder_bowel") || f.is("bilateral_leg_deficit"), src: [["girft_ces", ""]] },
  { id: "u_suicide", zh: "自伤或自杀意图：须确认当下安全", level: "urgent",
    act: "尽快确认其当下是否安全；优先转介精神卫生专业人员；勿用风险评分工具预测自杀；记录交接",
    when: (f) => f.is("suicidal_intent") || f.is("self_harm"), src: [["ng225", "1.6.1, 1.7.2, 1.7.7"]] },
];

/**
 * NEWS2's chart (RCP 2017), SpO2 on scale 1: for each parameter, its bands as [upper bound inclusive, points], the last
 * band open-ended.  Consciousness: alert 0, new confusion, voice, pain or unresponsive 3.  Supplemental oxygen 2.
 */
export const NEWS2_BANDS = {
  rr: [[8, 3], [11, 1], [20, 0], [24, 2], [Infinity, 3]],
  spo2: [[91, 3], [93, 2], [95, 1], [Infinity, 0]],
  sbp: [[90, 3], [100, 2], [110, 1], [219, 0], [Infinity, 3]],
  hr: [[40, 3], [50, 1], [90, 0], [110, 1], [130, 2], [Infinity, 3]],
  temp: [[35.0, 3], [36.0, 1], [38.0, 0], [39.0, 1], [Infinity, 2]],
};
/** The vital signs NEWS2 reads, with their plausible ranges (a value outside is refused as a typing error). */
export const VITALS = {
  rr: { zh: "呼吸频率（次/分）", min: 1, max: 80 },
  spo2: { zh: "血氧饱和度 SpO₂（%）", min: 50, max: 100 },
  sbp: { zh: "收缩压（mmHg）", min: 40, max: 300 },
  hr: { zh: "心率（次/分）", min: 20, max: 250 },
  temp: { zh: "体温（°C）", min: 30, max: 45 },
};
