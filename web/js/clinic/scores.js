// @ts-check
// The validated scores a consultation may use (docs/clinic.md, scores), each as its source defines it: its items, their
// points, its bands and what the source says a band means.  Four kinds: points (items ticked, points summed), levels (a
// level chosen for each component: the Glasgow Coma Scale), likert (each item 0–3: PHQ-9, GAD-7), and tables (values
// measured, each in bands: the Glasgow-Blatchford score).  A score is a number with its source's reading of it; it decides
// nothing, and a score of a drug treatment is the source's words, never a dose.

/**
 * @typedef {{ sex?: "female" | "male", age?: [number, number], finding?: string, alert?: boolean, vital?: [string, number, (">=" | ">" | "<")?], only?: boolean }} From
 *   what the record gives an item: the sex, an age range [from, below), a finding of the screen (present: yes, absent: no) — or, with
 *   `alert`, a level of consciousness below Alert on ACVPU —, a vital sign against a value (at or above it unless the comparison says
 *   otherwise); `only`: it gives a yes, never a no (CRB65's low blood pressure: the diastolic pressure is not recorded)
 */
/**
 * @typedef {{ id: string, zh: string, points: number, from?: From, excl?: string }} PointItem
 *   `from`: taken from the record when it is recorded there (shown so, not ticked); `excl`: items of one group, only one
 *   of which can hold (CHA₂DS₂-VASc's two age bands)
 */
/** @typedef {{ sex?: string | null, age?: number | null, st?: Record<string, string>, vitals?: Record<string, any> | null }} Who  the record's facts a score reads */
/** @typedef {{ id: string, zh: string, levels: [number, string][] }} LevelItem  a component and its levels, as [points, label] */
/**
 * @typedef {{ id: string, zh: string, unit: string, bands: { sex?: "female" | "male", upTo: number, points: number }[], vital?: string }} TableItem
 *   a value in bands: upTo exclusive, the last Infinity; `vital`: the vital sign it is, taken from the record when recorded
 */
/**
 * @typedef {{ id: string, zh: string, kind: "points" | "levels" | "likert" | "tables", items: (PointItem | LevelItem | TableItem)[],
 *   bands: [number, string][], src: [string, string][], quote: string, scale?: [number, string][], note?: string }} Score  `bands`: [from, reading], the highest
 *   `from` the total reaches; `note`: how the source says the score is (not) to be used, whatever the total
 */

/** A scale of the likert scores: over the last 2 weeks, how often. */
const OFTEN = /** @type {[number, string][]} */ ([[0, "完全不会"], [1, "有几天"], [2, "一半以上的天数"], [3, "几乎每天"]]);

/** @type {Record<string, Score>} */
export const SCORES = Object.assign(Object.create(null), {
  crb65: { id: "crb65", zh: "CRB65（社区获得性肺炎，基层评估）", kind: "points",
    items: [{ id: "confusion", zh: "意识模糊（简易智力测试评分 ≤ 8 分，或新出现的对人、地点或时间定向障碍）", points: 1, from: { finding: "reduced_consciousness", alert: true } },
      { id: "rr30", zh: "呼吸频率 ≥ 30 次/分", points: 1, from: { vital: ["rr", 30] } },
      { id: "bp", zh: "收缩压 < 90 mmHg 或舒张压 ≤ 60 mmHg", points: 1, from: { vital: ["sbp", 90, "<"], only: true } }, { id: "age65", zh: "年龄 ≥ 65 岁", points: 1, from: { age: [65, Infinity] } }],
    bands: [[0, "0 分：低风险（30天死亡率 < 1%）；考虑基层诊疗，并告知何时复诊"],
      [1, "1 分：中风险（1%–10%）；考虑基层诊疗并告知何时复诊，或转至虚拟病房、当日急诊（SDEC）、居家医院或医院"],
      [2, "2 分：中风险（1%–10%）；考虑转诊至医院"], [3, "3–4 分：高风险（> 10%）；考虑转诊至医院"]],
    note: "任何分值：症状或体征提示更严重的疾病（如心肺衰竭或脓毒症）时，转诊至医院。",
    src: [["ng250", "1.2.1, box 1, 1.2.3, 1.2.4"]], quote: "CRB65 score is calculated by giving 1 point for each of the following prognostic features: confusion (abbreviated Mental Test score 8 or less, or new disorientation in person, place or time) … raised respiratory rate (30 breaths per minute or more); low blood pressure (diastolic 60 mmHg or less, or systolic less than 90 mmHg); age 65 years or more. Adults are stratified for risk of death (within 30 days) as follows: 0: low risk (less than 1% mortality risk); 1 or 2: intermediate risk (1% to 10% mortality risk); 3 or 4: high risk (more than 10% mortality risk). … Consider: referral to hospital for adults with a CRB65 score of 2 or more; one of the following options for adults with a CRB65 score of 1: primary care-led services with safety netting advice or referral to: a virtual ward or same-day emergency care (SDEC) unit or hospital at home service or hospital; primary care-led services with safety netting advice for adults with a CRB65 score of 0." },
  wells_pe: { id: "wells_pe", zh: "两级 Wells 评分（肺栓塞）", kind: "points",
    items: [{ id: "dvt_signs", zh: "深静脉血栓的临床体征和症状（至少有腿肿与沿深静脉触痛）", points: 3 },
      { id: "alt_less", zh: "其他诊断的可能性小于肺栓塞", points: 3 }, { id: "hr100", zh: "心率 > 100 次/分", points: 1.5, from: { vital: ["hr", 100, ">"] } },
      { id: "immobile", zh: "制动超过3天，或4周内做过手术", points: 1.5 }, { id: "prior", zh: "既往深静脉血栓或肺栓塞", points: 1.5 },
      { id: "haemoptysis", zh: "咯血", points: 1 }, { id: "cancer", zh: "恶性肿瘤（正在治疗、6个月内治疗过或姑息治疗）", points: 1 }],
    bands: [[0, "≤ 4 分：肺栓塞可能性小——查 D-二聚体（尽量4小时内出结果）；阳性按“可能”处理，阴性则考虑其他诊断"],
      [4.5, "> 4 分：肺栓塞可能——尽可能立即做 CTPA；不能立即做影像时，给予过渡性治疗性抗凝"]],
    src: [["ng158", "1.1.17, table 2, 1.1.18, 1.1.21"]], quote: "If PE is suspected, use the 2‑level PE Wells score (table 2) to estimate the clinical probability of PE. … Table 2 Two-level PE Wells score [table cells:] Clinical feature | Points | Clinical signs and symptoms of DVT (minimum of leg swelling and pain with palpation of the deep veins) | 3 | An alternative diagnosis is less likely than PE | 3 | Heart rate more than 100 beats per minute | 1.5 | Immobilisation for more than 3 days or surgery in the previous 4 weeks | 1.5 | Previous DVT/PE | 1.5 | Haemoptysis | 1 | Malignancy (on treatment, treated in the last 6 months, or palliative) | 1 | Clinical probability simplified score | Points | PE likely | More than 4 points | PE unlikely | 4 points or less … Adapted with permission from Wells et al. (2000)" },
  wells_dvt: { id: "wells_dvt", zh: "两级 Wells 评分（深静脉血栓）", kind: "points",
    items: [{ id: "cancer", zh: "活动性肿瘤（正在治疗、6个月内治疗过或姑息治疗）", points: 1 },
      { id: "paralysis", zh: "下肢瘫痪、轻瘫或近期石膏固定", points: 1 }, { id: "bedridden", zh: "近期卧床3天以上，或12周内在全身或区域麻醉下做过大手术", points: 1 },
      { id: "tenderness", zh: "沿深静脉分布区的局部压痛", points: 1 }, { id: "leg", zh: "整条腿肿胀", points: 1 },
      { id: "calf3", zh: "小腿周径比无症状侧大至少3厘米", points: 1 }, { id: "pitting", zh: "仅限于有症状腿的凹陷性水肿", points: 1 },
      { id: "collateral", zh: "浅静脉侧支（非曲张静脉）", points: 1 }, { id: "prior", zh: "既往确诊的深静脉血栓", points: 1 },
      { id: "alt", zh: "其他诊断的可能性至少与深静脉血栓相当", points: -2 }],
    bands: [[-Infinity, "≤ 1 分：深静脉血栓可能性小——查 D-二聚体（尽量4小时内出结果）；阳性则做近端下肢静脉超声"],
      [2, "≥ 2 分：深静脉血栓可能——近端下肢静脉超声（尽量4小时内出结果）；4小时内做不了时，先查 D-二聚体并过渡性抗凝，24小时内完成超声"]],
    src: [["ng158", "1.1.2, table 1, 1.1.3–1.1.4, 1.1.8–1.1.10"]], quote: "If DVT is suspected, use the 2‑level DVT Wells score (table 1) to estimate the clinical probability of DVT. … Table 1 Two-level DVT Wells score [table cells:] Clinical feature | Points | Active cancer (treatment ongoing, within 6 months, or palliative) | 1 | Paralysis, paresis or recent plaster immobilisation of the lower extremities | 1 | Recently bedridden for 3 days or more, or major surgery within 12 weeks requiring general or regional anaesthesia | 1 | Localised tenderness along the distribution of the deep venous system | 1 | Entire leg swollen | 1 | Calf swelling at least 3 cm larger than asymptomatic side | 1 | Pitting oedema confined to the symptomatic leg | 1 | Collateral superficial veins (non-varicose) | 1 | Previously documented DVT | 1 | An alternative diagnosis is at least as likely as DVT | -2 | Clinical probability simplified score | Points | DVT likely | 2 points or more | DVT unlikely | 1 point or less … Adapted with permission from Wells et al. (2003)" },
  chads_vasc: { id: "chads_vasc", zh: "CHA₂DS₂-VASc（房颤卒中风险）", kind: "points",
    items: [{ id: "chf", zh: "充血性心力衰竭", points: 1 }, { id: "htn", zh: "高血压", points: 1 }, { id: "age75", zh: "年龄 ≥ 75 岁", points: 2, from: { age: [75, Infinity] }, excl: "age" },
      { id: "dm", zh: "糖尿病", points: 1 }, { id: "stroke", zh: "既往卒中、TIA 或血栓栓塞", points: 2 }, { id: "vascular", zh: "血管疾病（心肌梗死、外周动脉病或主动脉斑块）", points: 1 },
      { id: "age65", zh: "年龄 65–74 岁", points: 1, from: { age: [65, 75] }, excl: "age" }, { id: "female", zh: "女性", points: 1, from: { sex: "female" } }],
    bands: [[0, "0 分：卒中风险极低，不予抗凝"], [1, "1 分：男性考虑直接口服抗凝药（权衡出血风险）；女性（仅性别得分、年龄 < 65 岁）卒中风险极低，不予抗凝"],
      [2, "≥ 2 分：给予直接口服抗凝药（权衡出血风险）"]],
    note: "NICE NG196 用 CHA₂DS₂-VASc；2024 年 ESC 房颤指南改用不计性别的 CHA₂DS₂-VA。",
    src: [["ng196", "1.2.1, 1.6.3, 1.6.4, 1.6.7"]], quote: "Use the CHA2DS2-VASc stroke risk score to assess stroke risk in people with any of the following: symptomatic or asymptomatic paroxysmal, persistent or permanent atrial fibrillation; atrial flutter; a continuing risk of arrhythmia recurrence after cardioversion back to sinus rhythm or catheter ablation. … Offer anticoagulation with a direct‑acting oral anticoagulant to people with atrial fibrillation and a CHA2DS2‑VASc score of 2 or above, taking into account the risk of bleeding. … Consider anticoagulation with a direct‑acting oral anticoagulant for men with atrial fibrillation and a CHA2DS2‑VASc score of 1, taking into account the risk of bleeding. … Do not offer stroke prevention therapy with anticoagulation to people aged under 65 years with atrial fibrillation and no risk factors other than their sex (that is, very low risk of stroke equating to a CHA2DS2‑VASc score of 0 for men or 1 for women)." },
  orbit: { id: "orbit", zh: "ORBIT（抗凝出血风险）", kind: "points",
    items: [{ id: "hb", zh: "血红蛋白低（男 < 130 g/L，女 < 120 g/L），或红细胞压积低（男 < 40%，女 < 36%）", points: 2 },
      { id: "age74", zh: "年龄 ≥ 75 岁", points: 1, from: { age: [75, Infinity] } }, { id: "bleed", zh: "出血史（消化道出血、颅内出血或出血性卒中）", points: 2 },
      { id: "renal", zh: "肾功能受损（eGFR < 60）", points: 1 }, { id: "antiplatelet", zh: "正在使用抗血小板药", points: 1 }],
    bands: [[0, "0–2 分：低出血风险"], [3, "3 分：中出血风险"], [4, "≥ 4 分：高出血风险"]],
    note: "用于估计与讨论出血风险、纠正可改变的危险因素；不作为决定是否抗凝的界值。停用抗凝须重新评估 CHA₂DS₂-VASc 与 ORBIT，并结合患者意愿。",
    src: [["ng196", "1.2.2, 1.11.2"]], quote: "Use the ORBIT bleeding risk score because evidence shows that it has a higher accuracy in predicting absolute bleeding risk than other bleeding risk tools. … a bleeding risk tool should not be used to provide a cut off for determining who should have anticoagulation. … Base decisions to stop anticoagulation on a reassessment of stroke and bleeding risk using CHA2DS2‑VASc and ORBIT and a discussion of the person's preferences." },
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
});
SCORES.seven_point = { id: "seven_point", zh: "加权七点检查表（可疑色素性皮损）", kind: "points",
  items: [{ id: "size", zh: "大小改变（主要）", points: 2 }, { id: "shape", zh: "形状不规则（主要）", points: 2 }, { id: "colour", zh: "颜色不规则（主要）", points: 2 },
    { id: "diameter", zh: "最大直径 ≥ 7 毫米（次要）", points: 1 }, { id: "inflammation", zh: "炎症（次要）", points: 1 }, { id: "oozing", zh: "渗出（次要）", points: 1 },
    { id: "sensation", zh: "感觉改变（次要）", points: 1 }],
  bands: [[0, "< 3 分：NG12 未给出解读"], [3, "≥ 3 分：按疑似癌症路径转诊（黑色素瘤）"]], src: [["ng12", "1.7.1"]], quote: "" };
SCORES.gbs = { id: "gbs", zh: "Glasgow-Blatchford 评分（急性上消化道出血，内镜前）", kind: "tables",
  items: [{ id: "urea", zh: "血尿素（mmol/L）", unit: "mmol/L", bands: [{ upTo: 6.5, points: 0 }, { upTo: 8, points: 2 }, { upTo: 10, points: 3 }, { upTo: 25, points: 4 }, { upTo: Infinity, points: 6 }] },
    { id: "hb", zh: "血红蛋白（g/L）", unit: "g/L", bands: [{ sex: "male", upTo: 100, points: 6 }, { sex: "male", upTo: 120, points: 3 }, { sex: "male", upTo: 130, points: 1 },
      { sex: "male", upTo: Infinity, points: 0 }, { sex: "female", upTo: 100, points: 6 }, { sex: "female", upTo: 120, points: 1 }, { sex: "female", upTo: Infinity, points: 0 }] },
    { id: "sbp", zh: "收缩压（mmHg）", unit: "mmHg", vital: "sbp", bands: [{ upTo: 90, points: 3 }, { upTo: 100, points: 2 }, { upTo: 110, points: 1 }, { upTo: Infinity, points: 0 }] },
    { id: "pulse", zh: "脉搏 ≥ 100 次/分", points: 1, from: { vital: ["hr", 100] } }, { id: "melaena", zh: "以黑便就诊", points: 1, from: { finding: "melaena" } }, { id: "syncope", zh: "以晕厥就诊", points: 2 },
    { id: "hepatic", zh: "肝病", points: 2 }, { id: "cardiac", zh: "心力衰竭", points: 2 }],
  bands: [[0, "0 分：可考虑早期出院（NICE 以 0 分为界）"], [1, "> 0 分：可能需要干预"]], src: [["cg141", "1.1.1–1.1.2; full guideline 5.2.1.2, table 9"]], quote: "" };
export const SCORE_IDS = Object.keys(SCORES);

/**
 * A score on the values recorded.  Complete only when every item is answered — ticked yes or no, a level or a 0–3 chosen,
 * a value measured — or given by the record (the review's B01–B03: one tick is not a score); until then its subtotal,
 * the range the unanswered items leave (lower and upper bounds) and which they are, and no category: the source's
 * reading of a total is said only of a whole one.
 * @param {Score} sc @param {Record<string, number | boolean>} values @param {Who} [who]
 * @returns {{ total: number, complete: boolean, answered: number, band: string, ask: string[], derived: Record<string, boolean | number>,
 *   low: number, high: number, missing: string[] }}
 */
export function scoreOf(sc, values, who = {}) {
  let total = 0, answered = 0, low = 0, high = 0;
  /** @type {Record<string, boolean | number>} what the record gives, item by item */
  const derived = {};
  /** @type {string[]} */
  const missing = [];
  for (const it of sc.items) {
    const d = "unit" in it ? tableFromRecord(it, who) : derivedOf(/** @type {PointItem} */ (it), who);
    if (d !== null) derived[it.id] = d;
    const v = d ?? values[it.id];
    if ("unit" in it) {
      // a measured value in its bands — by sex where the bands are: with the sex unknown, each sex's reading of it, one
      // answer when they agree (Hb 85 g/L scores 6 for either), else a range and the item still open (the review: an
      // unknown sex must not count as 0)
      const sexed = it.bands.some((b) => b.sex);
      /** @type {(string | undefined)[]} */
      const sexes = !sexed ? [undefined] : who.sex === "female" || who.sex === "male" ? [who.sex] : ["female", "male"];
      const readings = sexes.map((s) => (typeof v === "number" ? it.bands.filter((b) => !b.sex || b.sex === s).find((b) => v < b.upTo)?.points : undefined));
      const known = readings.every((x) => typeof x === "number");
      if (known && new Set(readings).size === 1) { total += /** @type {number} */ (readings[0]); answered++; }
      else {
        missing.push(it.id);
        const pts = known ? /** @type {number[]} */ (readings) : it.bands.filter((b) => !b.sex || sexes.includes(b.sex)).map((b) => b.points);
        low += known ? Math.min(...pts) : Math.min(0, ...pts);
        high += known ? Math.max(...pts) : Math.max(0, ...pts);
      }
    } else if (sc.kind === "points" || sc.kind === "tables") {
      const pts = /** @type {PointItem} */ (it).points;
      if (typeof v === "boolean") { answered++; if (v) total += pts; }
      else { missing.push(it.id); if (pts < 0) low += pts; else high += pts; }
    } else if (sc.kind === "levels" || sc.kind === "likert") {
      if (typeof v === "number") { total += v; answered++; }
      else {
        missing.push(it.id);
        const pts = sc.kind === "likert" ? (sc.scale || []).map(([p]) => p) : /** @type {LevelItem} */ (it).levels.map(([p]) => p);
        low += Math.min(...pts); high += Math.max(...pts);
      }
    }
  }
  const complete = !missing.length;
  const band = complete ? [...sc.bands].reverse().find(([from]) => total >= from)?.[1] || "" : "";
  // PHQ-9's ninth item: any answer above "not at all" asks for the self-harm questions now (the universal screen)
  const ask = sc.id === "phq9" && typeof values.q9 === "number" && values.q9 > 0 ? ["suicidal_intent", "self_harm"] : [];
  return { total, complete, answered, band, ask, derived, low: total + low, high: total + high, missing };
}

/** A measured item the record gives: a vital sign recorded.  @param {TableItem} it @param {Who} who @returns {number | null} */
function tableFromRecord(it, who) {
  const v = it.vital ? who.vitals?.[it.vital] : undefined;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * What the record gives an item: its sex, whether the age is in its range, a finding of the screen as answered, a vital
 * sign at or above its value; null while that is not recorded (then the item is answered here).
 * @param {PointItem} it @param {Who} who @returns {boolean | null}
 */
export function derivedOf(it, who) {
  if (!it.from) return null;
  if (it.from.sex) return who.sex === "female" || who.sex === "male" ? who.sex === it.from.sex : null;
  if (it.from.age) return typeof who.age === "number" ? who.age >= it.from.age[0] && who.age < it.from.age[1] : null;
  if (it.from.finding) {
    const s = who.st?.[it.from.finding];
    // ACVPU below Alert (new confusion, or less): the item holds whatever the screen says
    const acvpu = who.vitals?.acvpu;
    if (it.from.alert && typeof acvpu === "string" && acvpu !== "A") return true;
    return s === "present" ? true : s === "absent" ? false : null;
  }
  if (it.from.vital) {
    const [name, at, op = ">="] = it.from.vital;
    const v = who.vitals?.[name];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    const holds = op === ">" ? v > at : op === "<" ? v < at : v >= at;
    return holds ? true : it.from.only ? null : false;
  }
  return null;
}

/**
 * The record's facts a score reads: the sex and age, the findings as answered, the vital signs.
 * @param {{ sex: string | null, age: number | null, consult?: { vitals?: any } }} rec @param {Record<string, string>} st the findings' states
 * @returns {Who}
 */
export const whoOf = (rec, st) => ({ sex: rec.sex, age: rec.age, st, vitals: rec.consult?.vitals || null });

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
