// @ts-check
// The validated scores a consultation may use (docs/clinic.md, scores), each as its source defines it: its items, their
// points, its bands and what the source says a band means.  Four kinds: points (items ticked, points summed), levels (a
// level chosen for each component: the Glasgow Coma Scale), likert (each item 0–3: PHQ-9, GAD-7), and tables (values
// measured, each in bands: the Glasgow-Blatchford score).  A score is a number with its source's reading of it; it decides
// nothing, and a score of a drug treatment is the source's words, never a dose.

/** @typedef {{ id: string, zh: string, points: number }} PointItem */
/** @typedef {{ id: string, zh: string, levels: [number, string][] }} LevelItem  a component and its levels, as [points, label] */
/** @typedef {{ id: string, zh: string, unit: string, bands: { sex?: "female" | "male", upTo: number, points: number }[] }} TableItem  a value in bands: upTo exclusive, the last Infinity */
/**
 * @typedef {{ id: string, zh: string, kind: "points" | "levels" | "likert" | "tables", items: (PointItem | LevelItem | TableItem)[],
 *   bands: [number, string][], src: [string, string][], quote: string, scale?: [number, string][] }} Score  `bands`: [from, reading], the highest `from` the total reaches
 */

/** A scale of the likert scores: over the last 2 weeks, how often. */
const OFTEN = /** @type {[number, string][]} */ ([[0, "完全不会"], [1, "有几天"], [2, "一半以上的天数"], [3, "几乎每天"]]);

/** @type {Record<string, Score>} */
export const SCORES = {
  crb65: { id: "crb65", zh: "CRB65（社区获得性肺炎，基层评估）", kind: "points",
    items: [{ id: "confusion", zh: "意识模糊（新出现的对人、地点或时间定向障碍）", points: 1 }, { id: "rr30", zh: "呼吸频率 ≥ 30 次/分", points: 1 },
      { id: "bp", zh: "收缩压 < 90 mmHg 或舒张压 ≤ 60 mmHg", points: 1 }, { id: "age65", zh: "年龄 ≥ 65 岁", points: 1 }],
    bands: [[0, "低风险（30天死亡率 < 1%）"], [1, "中风险（1%–10%）"], [3, "高风险（> 10%）"]], src: [["ng138", "1.1.5"]], quote: "" },
  wells_pe: { id: "wells_pe", zh: "两级 Wells 评分（肺栓塞）", kind: "points",
    items: [{ id: "dvt_signs", zh: "深静脉血栓的临床体征和症状（至少有腿肿与沿深静脉触痛）", points: 3 },
      { id: "alt_less", zh: "其他诊断的可能性小于肺栓塞", points: 3 }, { id: "hr100", zh: "心率 > 100 次/分", points: 1.5 },
      { id: "immobile", zh: "制动超过3天，或4周内做过手术", points: 1.5 }, { id: "prior", zh: "既往深静脉血栓或肺栓塞", points: 1.5 },
      { id: "haemoptysis", zh: "咯血", points: 1 }, { id: "cancer", zh: "恶性肿瘤（正在治疗、6个月内治疗过或姑息治疗）", points: 1 }],
    bands: [[0, "肺栓塞可能性小（≤ 4 分）"], [4.5, "肺栓塞可能（> 4 分）"]], src: [["ng158", "1.1.6"]], quote: "" },
  wells_dvt: { id: "wells_dvt", zh: "两级 Wells 评分（深静脉血栓）", kind: "points",
    items: [{ id: "cancer", zh: "活动性肿瘤（正在治疗、6个月内治疗过或姑息治疗）", points: 1 },
      { id: "paralysis", zh: "下肢瘫痪、轻瘫或近期石膏固定", points: 1 }, { id: "bedridden", zh: "近期卧床3天以上，或12周内在全身或区域麻醉下做过大手术", points: 1 },
      { id: "tenderness", zh: "沿深静脉分布区的局部压痛", points: 1 }, { id: "leg", zh: "整条腿肿胀", points: 1 },
      { id: "calf3", zh: "小腿周径比无症状侧大至少3厘米", points: 1 }, { id: "pitting", zh: "仅限于有症状腿的凹陷性水肿", points: 1 },
      { id: "collateral", zh: "浅静脉侧支（非曲张静脉）", points: 1 }, { id: "prior", zh: "既往确诊的深静脉血栓", points: 1 },
      { id: "alt", zh: "其他诊断的可能性至少与深静脉血栓相当", points: -2 }],
    bands: [[-Infinity, "深静脉血栓可能性小（≤ 1 分）"], [2, "深静脉血栓可能（≥ 2 分）"]], src: [["ng158", "1.1.1"]], quote: "" },
  chads_vasc: { id: "chads_vasc", zh: "CHA₂DS₂-VASc（房颤卒中风险）", kind: "points",
    items: [{ id: "chf", zh: "充血性心力衰竭", points: 1 }, { id: "htn", zh: "高血压", points: 1 }, { id: "age75", zh: "年龄 ≥ 75 岁", points: 2 },
      { id: "dm", zh: "糖尿病", points: 1 }, { id: "stroke", zh: "既往卒中、TIA 或血栓栓塞", points: 2 }, { id: "vascular", zh: "血管疾病（心肌梗死、外周动脉病或主动脉斑块）", points: 1 },
      { id: "age65", zh: "年龄 65–74 岁", points: 1 }, { id: "female", zh: "女性", points: 1 }],
    bands: [[0, "未达抗凝阈值"], [1, "男性 1 分：考虑抗凝（权衡出血风险）"], [2, "≥ 2 分：建议抗凝（权衡出血风险）"]], src: [["ng196", "1.6.1, 1.6.4–1.6.5"]], quote: "" },
  orbit: { id: "orbit", zh: "ORBIT（抗凝出血风险）", kind: "points",
    items: [{ id: "hb", zh: "血红蛋白低（男 < 130 g/L，女 < 120 g/L），或红细胞压积低（男 < 40%，女 < 36%）", points: 2 },
      { id: "age74", zh: "年龄 > 74 岁", points: 1 }, { id: "bleed", zh: "出血史（消化道出血、颅内出血或出血性卒中）", points: 2 },
      { id: "renal", zh: "肾功能受损（eGFR < 60）", points: 1 }, { id: "antiplatelet", zh: "正在使用抗血小板药", points: 1 }],
    bands: [[0, "低出血风险（0–2 分）"], [3, "中出血风险（3 分）"], [4, "高出血风险（4–7 分）"]], src: [["ng196", "1.5.1"]], quote: "" },
  feverpain: { id: "feverpain", zh: "FeverPAIN（咽痛）", kind: "points",
    items: [{ id: "fever", zh: "24小时内发热", points: 1 }, { id: "purulence", zh: "咽或扁桃体脓性渗出", points: 1 }, { id: "attend", zh: "起病3天内就诊", points: 1 },
      { id: "inflamed", zh: "扁桃体明显红肿", points: 1 }, { id: "nocough", zh: "无咳嗽或鼻炎症状", points: 1 }],
    bands: [[0, "0–1 分：链球菌可能性 13%–18%；不宜开抗生素，给予自我护理与何时复诊的建议"],
      [2, "2–3 分：34%–40%；考虑不开抗生素（附建议）或开备用处方"], [4, "4–5 分：62%–65%；考虑立即或备用抗生素处方"]],
    src: [["ng84", "1.1.3, 1.1.6–1.1.11"]], quote: "" },
  centor: { id: "centor", zh: "Centor（咽痛）", kind: "points",
    items: [{ id: "exudate", zh: "扁桃体渗出", points: 1 }, { id: "nodes", zh: "颈前淋巴结肿大或压痛", points: 1 }, { id: "fever", zh: "发热史（> 38 °C）", points: 1 },
      { id: "nocough", zh: "无咳嗽", points: 1 }],
    bands: [[0, "0–2 分：链球菌可能性 3%–17%；不宜开抗生素"], [3, "3–4 分：32%–56%；考虑立即或备用抗生素处方"]], src: [["ng84", "1.1.3, 1.1.6, 1.1.10"]], quote: "" },
  gcs: { id: "gcs", zh: "格拉斯哥昏迷量表（GCS）", kind: "levels",
    items: [{ id: "eye", zh: "睁眼", levels: [[4, "自发睁眼"], [3, "呼唤睁眼"], [2, "压迫刺激睁眼"], [1, "不睁眼"]] },
      { id: "verbal", zh: "言语", levels: [[5, "定向正确"], [4, "言语错乱"], [3, "只能说单词"], [2, "只能发声"], [1, "无言语"]] },
      { id: "motor", zh: "运动", levels: [[6, "遵嘱活动"], [5, "刺痛定位"], [4, "正常屈曲"], [3, "异常屈曲"], [2, "伸展"], [1, "无运动"]] }],
    bands: [[3, "≤ 8 分：重度（颅脑损伤）"], [9, "9–12 分：中度"], [13, "13–15 分：轻度"]], src: [["teasdale", ""], ["ng232", "1.4.4–1.4.6, 1.5.8"]], quote: "" },
  phq9: { id: "phq9", zh: "PHQ-9（抑郁症状，过去2周）", kind: "likert", scale: OFTEN,
    items: [{ id: "q1", zh: "做事时提不起劲或没有兴趣", points: 0 }, { id: "q2", zh: "感到心情低落、沮丧或绝望", points: 0 },
      { id: "q3", zh: "入睡困难、睡不安稳或睡眠过多", points: 0 }, { id: "q4", zh: "感觉疲倦或没有活力", points: 0 }, { id: "q5", zh: "食欲不振或吃太多", points: 0 },
      { id: "q6", zh: "觉得自己很糟，或觉得自己很失败，或让自己或家人失望", points: 0 },
      { id: "q7", zh: "对事物专注有困难，例如阅读报纸或看电视时", points: 0 },
      { id: "q8", zh: "动作或说话速度缓慢到别人已经察觉，或正好相反：烦躁或坐立不安、动来动去的情况比平常多", points: 0 },
      { id: "q9", zh: "有不如死掉或用某种方式伤害自己的念头", points: 0 }],
    bands: [[0, "0–4 分：无或极轻"], [5, "5–9 分：轻度"], [10, "10–14 分：中度"], [15, "15–19 分：中重度"], [20, "20–27 分：重度"]], src: [["phq", ""]], quote: "" },
  gad7: { id: "gad7", zh: "GAD-7（焦虑症状，过去2周）", kind: "likert", scale: OFTEN,
    items: [{ id: "q1", zh: "感觉紧张、焦虑或急切", points: 0 }, { id: "q2", zh: "不能够停止或控制担忧", points: 0 }, { id: "q3", zh: "对各种各样的事情担忧过多", points: 0 },
      { id: "q4", zh: "很难放松下来", points: 0 }, { id: "q5", zh: "由于不安而无法静坐", points: 0 }, { id: "q6", zh: "变得容易烦恼或急躁", points: 0 },
      { id: "q7", zh: "感到似乎将有可怕的事情发生而害怕", points: 0 }],
    bands: [[0, "0–4 分：未达轻度切点"], [5, "5–9 分：轻度"], [10, "10–14 分：中度"], [15, "15–21 分：重度"]], src: [["gad", ""]], quote: "" },
};
SCORES.seven_point = { id: "seven_point", zh: "加权七点检查表（可疑色素性皮损）", kind: "points",
  items: [{ id: "size", zh: "大小改变（主要）", points: 2 }, { id: "shape", zh: "形状不规则（主要）", points: 2 }, { id: "colour", zh: "颜色不规则（主要）", points: 2 },
    { id: "diameter", zh: "最大直径 ≥ 7 毫米（次要）", points: 1 }, { id: "inflammation", zh: "炎症（次要）", points: 1 }, { id: "oozing", zh: "渗出（次要）", points: 1 },
    { id: "sensation", zh: "感觉改变（次要）", points: 1 }],
  bands: [[0, "< 3 分：NG12 未给出解读"], [3, "≥ 3 分：按疑似癌症路径转诊（黑色素瘤）"]], src: [["ng12", "1.7.1"]], quote: "" };
SCORES.gbs = { id: "gbs", zh: "Glasgow-Blatchford 评分（急性上消化道出血，内镜前）", kind: "tables",
  items: [{ id: "urea", zh: "血尿素（mmol/L）", unit: "mmol/L", bands: [{ upTo: 6.5, points: 0 }, { upTo: 8, points: 2 }, { upTo: 10, points: 3 }, { upTo: 25, points: 4 }, { upTo: Infinity, points: 6 }] },
    { id: "hb", zh: "血红蛋白（g/L）", unit: "g/L", bands: [{ sex: "male", upTo: 100, points: 6 }, { sex: "male", upTo: 120, points: 3 }, { sex: "male", upTo: 130, points: 1 },
      { sex: "male", upTo: Infinity, points: 0 }, { sex: "female", upTo: 100, points: 6 }, { sex: "female", upTo: 120, points: 1 }, { sex: "female", upTo: Infinity, points: 0 }] },
    { id: "sbp", zh: "收缩压（mmHg）", unit: "mmHg", bands: [{ upTo: 90, points: 3 }, { upTo: 100, points: 2 }, { upTo: 110, points: 1 }, { upTo: Infinity, points: 0 }] },
    { id: "pulse", zh: "脉搏 ≥ 100 次/分", points: 1 }, { id: "melaena", zh: "以黑便就诊", points: 1 }, { id: "syncope", zh: "以晕厥就诊", points: 2 },
    { id: "hepatic", zh: "肝病", points: 2 }, { id: "cardiac", zh: "心力衰竭", points: 2 }],
  bands: [[0, "0 分：可考虑早期出院（NICE 以 0 分为界）"], [1, "> 0 分：可能需要干预"]], src: [["cg141", "1.1.1–1.1.2; full guideline 5.2.1.2, table 9"]], quote: "" };
export const SCORE_IDS = Object.keys(SCORES);

/**
 * A score on the values recorded: its total, the band it reaches, how many items are answered.  Points and levels:
 * an item not ticked counts 0 (a level not chosen leaves the total incomplete); likert: each item 0–3.
 * @param {Score} sc @param {Record<string, number | boolean>} values
 */
export function scoreOf(sc, values, who = { sex: /** @type {"female" | "male" | null} */ (null) }) {
  let total = 0, answered = 0, measured = 0, measures = 0;
  for (const it of sc.items) {
    const v = values[it.id];
    if ("unit" in it) {
      // a measured value in its bands — by sex where the bands are, so unknown while the sex is
      measures++;
      const bands = it.bands.filter((b) => !b.sex || b.sex === who.sex);
      const band = typeof v === "number" ? bands.find((b) => v < b.upTo) : undefined;
      if (band) { total += band.points; answered++; measured++; }
    } else if (sc.kind === "points" || sc.kind === "tables") { if (v === true) total += /** @type {PointItem} */ (it).points; answered++; }
    else if (sc.kind === "levels" || sc.kind === "likert") { if (typeof v === "number") { total += v; answered++; } }
  }
  const complete = sc.kind === "points" || (sc.kind === "tables" ? measured === measures : answered === sc.items.length);
  const band = complete ? [...sc.bands].reverse().find(([from]) => total >= from)?.[1] || "" : "";
  // PHQ-9's ninth item: any answer above "not at all" asks for the self-harm questions now (the universal screen)
  const ask = sc.id === "phq9" && typeof values.q9 === "number" && values.q9 > 0 ? ["suicidal_intent", "self_harm"] : [];
  return { total, complete, answered, band, ask };
}

/** Whether recorded values fit a score's items (for an import validated whole).  @param {string} id @param {any} values */
export function valuesOk(id, values) {
  const sc = SCORES[id];
  if (!sc || !values || typeof values !== "object" || Array.isArray(values)) return false;
  return Object.entries(values).every(([k, v]) => {
    const it = sc.items.find((x) => x.id === k);
    if (!it) return false;
    if ("unit" in it) return typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1000;
    if (sc.kind === "points" || sc.kind === "tables") return typeof v === "boolean";
    if (sc.kind === "levels") return /** @type {LevelItem} */ (it).levels.some(([p]) => p === v);
    if (sc.kind === "likert") return [0, 1, 2, 3].includes(/** @type {number} */ (v));
    return typeof v === "number" && Number.isFinite(v);
  });
}
