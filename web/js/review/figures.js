// @ts-check
// 小道 · 科研综述 — a review's standard figures and tables, made from what the review holds and from nothing else: the
// search log, the duplicates, the screening's decisions and the included records.  A number in a figure is a count of
// those; a cell of a table is a field a source gave (or "—").  Pure: no page, no model.
//
//   Figure  the flow of the search and the selection (PRISMA 2020's boxes; the review says it is not a systematic one)
//   Table   the characteristics of the included studies (and of the classical sources, when there are any)
//   Figure  the included studies by year of publication, and by design (drawn by ../chart.js in a journal's style)
//
// Each is numbered in the order it stands, placed after the section that introduces it (the methods, the first section
// of evidence) and called out in that section's text; its labels and caption are in the manuscript's language.

/** @typedef {import("./evidence.js").Evidence} Evidence */
/**
 * @typedef {object} FlowData  what the flow diagram counts
 * @property {{ name: string, n: number }[]} databases  the records each database's searches returned
 * @property {number} citations                         the records the citation searching returned
 * @property {number} classical                         the passages the classical corpus returned
 * @property {number} identified
 * @property {number} duplicates
 * @property {number} screened
 * @property {number} excluded
 * @property {{ key: string, n: number }[]} reasons     the exclusions, by reason
 * @property {number} included
 * @property {number} modern
 * @property {number} registrations
 * @property {number} passages
 * @property {number} fulltexts
 */
/**
 * @typedef {{ id: string, kind: "figure", n: number, caption: string, after: string, flow?: FlowData, spec?: any }} Figure
 * @typedef {{ id: string, kind: "table", n: number, caption: string, after: string, head: string[], rows: string[][] }} Table
 */

const DESIGN_KEYS = ["randomized_controlled_trial", "clinical_trial", "observational", "systematic_review", "meta_analysis", "review", "case_report", "animal",
  "in_vitro", "in_silico", "classical_text", "other", "unknown"];

/** Every word the figures and tables say, in each language a review can be written in. */
const WORDS = {
  en: {
    fig: "Figure {n}", tab: "Table {n}", capFig: "Figure {n}.", capTab: "Table {n}.",
    flowCaption: "Flow of the literature search and selection (in the format of PRISMA 2020; an AI-assisted narrative review, not a systematic review).",
    studiesCaption: "Characteristics of the included studies.", classicalCaption: "Classical sources cited.",
    yearsCaption: "Included studies by year of publication.", designsCaption: "Included studies by study design.",
    identified: "Records identified (n = {n})", citations: "Citation searching", corpus: "TaoChronos classical corpus", duplicates: "Duplicates removed (n = {n})",
    screened: "Records screened (n = {n})", excluded: "Records excluded (n = {n})", included: "Studies included in the review (n = {n})",
    modern: "Modern studies", registrations: "Trial registrations", passages: "Classical passages", fulltexts: "Open full texts read",
    bandIdentify: "Identification", bandScreen: "Screening", bandInclude: "Included",
    not_eligible: "Did not meet the eligibility criteria", out_of_years: "Outside the years searched", no_abstract: "No abstract", retracted: "Retracted",
    over_limit: "Beyond the extraction limit", other: "Other reasons",
    ref: "Ref.", study: "Study", year: "Year", design: "Design", n: "N", finding: "Main finding", book: "Text", dynasty: "Period", passage: "Passage (abridged)",
    axisYear: "Year of publication", axisStudies: "Number of studies", axisDesign: "Study design",
    sayFlow: "The search and selection are summarised in {fig}.", sayStudies: "The characteristics of the included studies are given in {tab}.",
    sayClassical: "The classical sources cited are listed in {tab}.", sayYears: "{fig} shows the included studies by year of publication.",
    sayDesigns: "{fig} shows them by study design.",
    designs: ["Randomized controlled trial", "Non-randomized clinical trial", "Observational study", "Systematic review", "Meta-analysis", "Review", "Case report",
      "Animal study", "In vitro study", "In silico study", "Classical text", "Other", "Not reported"],
  },
  zh: {
    fig: "图{n}", tab: "表{n}", capFig: "图{n}", capTab: "表{n}",
    flowCaption: "文献检索与筛选流程（参照 PRISMA 2020 格式；本文为 AI 辅助的叙述性综述，并非系统综述）。",
    studiesCaption: "纳入研究的基本特征。", classicalCaption: "引用的古籍文献。", yearsCaption: "纳入研究的发表年份分布。", designsCaption: "纳入研究的研究设计分布。",
    identified: "检索获得记录（n = {n}）", citations: "引文追溯", corpus: "道乃久古籍语料", duplicates: "去除重复（n = {n}）", screened: "筛选的记录（n = {n}）",
    excluded: "排除的记录（n = {n}）", included: "纳入综述的研究（n = {n}）", modern: "现代研究", registrations: "临床试验注册记录", passages: "古籍条文",
    fulltexts: "阅读的开放全文", bandIdentify: "检索", bandScreen: "筛选", bandInclude: "纳入",
    not_eligible: "不符合纳入标准", out_of_years: "超出检索年限", no_abstract: "无摘要", retracted: "已撤稿", over_limit: "超出提取上限", other: "其他原因",
    ref: "文献", study: "研究", year: "年份", design: "研究设计", n: "样本量", finding: "主要发现", book: "典籍", dynasty: "朝代", passage: "条文（节选）",
    axisYear: "发表年份", axisStudies: "研究数", axisDesign: "研究设计",
    sayFlow: "检索与筛选过程见{fig}。", sayStudies: "纳入研究的基本特征见{tab}。", sayClassical: "引用的古籍文献见{tab}。",
    sayYears: "纳入研究的发表年份分布见{fig}。", sayDesigns: "其研究设计分布见{fig}。",
    designs: ["随机对照试验", "非随机临床试验", "观察性研究", "系统综述", "Meta分析", "综述", "病例报告", "动物实验", "体外研究", "计算机模拟研究", "古籍文献", "其他", "未报告"],
  },
  "zh-Hant": {
    fig: "圖{n}", tab: "表{n}", capFig: "圖{n}", capTab: "表{n}",
    flowCaption: "文獻檢索與篩選流程（參照 PRISMA 2020 格式；本文為 AI 輔助的敘述性綜述，並非系統綜述）。",
    studiesCaption: "納入研究的基本特徵。", classicalCaption: "引用的古籍文獻。", yearsCaption: "納入研究的發表年份分布。", designsCaption: "納入研究的研究設計分布。",
    identified: "檢索獲得紀錄（n = {n}）", citations: "引文追溯", corpus: "道乃久古籍語料", duplicates: "去除重複（n = {n}）", screened: "篩選的紀錄（n = {n}）",
    excluded: "排除的紀錄（n = {n}）", included: "納入綜述的研究（n = {n}）", modern: "現代研究", registrations: "臨床試驗註冊紀錄", passages: "古籍條文",
    fulltexts: "閱讀的開放全文", bandIdentify: "檢索", bandScreen: "篩選", bandInclude: "納入",
    not_eligible: "不符合納入標準", out_of_years: "超出檢索年限", no_abstract: "無摘要", retracted: "已撤稿", over_limit: "超出擷取上限", other: "其他原因",
    ref: "文獻", study: "研究", year: "年份", design: "研究設計", n: "樣本數", finding: "主要發現", book: "典籍", dynasty: "朝代", passage: "條文（節選）",
    axisYear: "發表年份", axisStudies: "研究數", axisDesign: "研究設計",
    sayFlow: "檢索與篩選過程見{fig}。", sayStudies: "納入研究的基本特徵見{tab}。", sayClassical: "引用的古籍文獻見{tab}。",
    sayYears: "納入研究的發表年份分布見{fig}。", sayDesigns: "其研究設計分布見{fig}。",
    designs: ["隨機對照試驗", "非隨機臨床試驗", "觀察性研究", "系統綜述", "統合分析", "綜述", "病例報告", "動物實驗", "體外研究", "電腦模擬研究", "古籍文獻", "其他", "未報告"],
  },
  ja: {
    fig: "図{n}", tab: "表{n}", capFig: "図{n}", capTab: "表{n}",
    flowCaption: "文献検索と選択の流れ（PRISMA 2020 の形式に準拠。本稿は AI 支援によるナラティブレビューであり、システマティックレビューではない）。",
    studiesCaption: "組み入れた研究の特徴。", classicalCaption: "引用した古典文献。", yearsCaption: "組み入れた研究の出版年別の分布。", designsCaption: "組み入れた研究の研究デザイン別の分布。",
    identified: "同定された記録（n = {n}）", citations: "引用文献の追跡", corpus: "TaoChronos 古典コーパス", duplicates: "重複の除外（n = {n}）",
    screened: "スクリーニングした記録（n = {n}）", excluded: "除外した記録（n = {n}）", included: "レビューに組み入れた研究（n = {n}）", modern: "現代の研究",
    registrations: "臨床試験登録", passages: "古典の条文", fulltexts: "読んだオープンアクセス全文", bandIdentify: "同定", bandScreen: "スクリーニング", bandInclude: "組み入れ",
    not_eligible: "適格基準を満たさない", out_of_years: "検索期間外", no_abstract: "抄録なし", retracted: "撤回", over_limit: "抽出上限を超過", other: "その他の理由",
    ref: "文献", study: "研究", year: "年", design: "研究デザイン", n: "N", finding: "主な知見", book: "典籍", dynasty: "時代", passage: "条文（抜粋）",
    axisYear: "出版年", axisStudies: "研究数", axisDesign: "研究デザイン",
    sayFlow: "検索と選択の過程を{fig}に示す。", sayStudies: "組み入れた研究の特徴を{tab}に示す。", sayClassical: "引用した古典文献を{tab}に示す。",
    sayYears: "組み入れた研究の出版年別の分布を{fig}に示す。", sayDesigns: "研究デザイン別の分布を{fig}に示す。",
    designs: ["ランダム化比較試験", "非ランダム化臨床試験", "観察研究", "システマティックレビュー", "メタアナリシス", "レビュー", "症例報告", "動物実験", "in vitro 研究",
      "in silico 研究", "古典文献", "その他", "記載なし"],
  },
  ko: {
    fig: "그림 {n}", tab: "표 {n}", capFig: "그림 {n}.", capTab: "표 {n}.",
    flowCaption: "문헌 검색 및 선정 흐름도(PRISMA 2020 형식 준용; AI 보조 서술적 문헌고찰이며 체계적 문헌고찰이 아님).",
    studiesCaption: "포함된 연구의 특성.", classicalCaption: "인용한 고전 문헌.", yearsCaption: "포함된 연구의 출판 연도별 분포.", designsCaption: "포함된 연구의 연구 설계별 분포.",
    identified: "검색된 기록 (n = {n})", citations: "인용 추적", corpus: "TaoChronos 고전 코퍼스", duplicates: "중복 제거 (n = {n})", screened: "선별된 기록 (n = {n})",
    excluded: "제외된 기록 (n = {n})", included: "고찰에 포함된 연구 (n = {n})", modern: "현대 연구", registrations: "임상시험 등록", passages: "고전 조문",
    fulltexts: "읽은 공개 전문", bandIdentify: "확인", bandScreen: "선별", bandInclude: "포함",
    not_eligible: "선정 기준 미충족", out_of_years: "검색 기간 외", no_abstract: "초록 없음", retracted: "철회됨", over_limit: "추출 한도 초과", other: "기타 사유",
    ref: "문헌", study: "연구", year: "연도", design: "연구 설계", n: "N", finding: "주요 결과", book: "전적", dynasty: "시대", passage: "조문(발췌)",
    axisYear: "출판 연도", axisStudies: "연구 수", axisDesign: "연구 설계",
    sayFlow: "검색 및 선정 과정은 {fig}에 제시하였다.", sayStudies: "포함된 연구의 특성은 {tab}에 제시하였다.", sayClassical: "인용한 고전 문헌은 {tab}에 제시하였다.",
    sayYears: "포함된 연구의 출판 연도별 분포는 {fig}에 제시하였다.", sayDesigns: "연구 설계별 분포는 {fig}에 제시하였다.",
    designs: ["무작위 대조 시험", "비무작위 임상시험", "관찰 연구", "체계적 문헌고찰", "메타분석", "문헌고찰", "증례 보고", "동물 실험", "시험관 내 연구", "인실리코 연구",
      "고전 문헌", "기타", "보고되지 않음"],
  },
  fr: {
    fig: "Figure {n}", tab: "Tableau {n}", capFig: "Figure {n}.", capTab: "Tableau {n}.",
    flowCaption: "Diagramme de flux de la recherche et de la sélection documentaires (au format PRISMA 2020 ; revue narrative assistée par l'IA, et non revue systématique).",
    studiesCaption: "Caractéristiques des études incluses.", classicalCaption: "Sources classiques citées.",
    yearsCaption: "Études incluses par année de publication.", designsCaption: "Études incluses par plan d'étude.",
    identified: "Références identifiées (n = {n})", citations: "Recherche par citations", corpus: "Corpus classique de TaoChronos", duplicates: "Doublons supprimés (n = {n})",
    screened: "Références examinées (n = {n})", excluded: "Références exclues (n = {n})", included: "Études incluses dans la revue (n = {n})",
    modern: "Études modernes", registrations: "Enregistrements d'essais", passages: "Passages classiques", fulltexts: "Textes intégraux ouverts lus",
    bandIdentify: "Identification", bandScreen: "Sélection", bandInclude: "Inclusion",
    not_eligible: "Critères d'éligibilité non remplis", out_of_years: "Hors de la période de recherche", no_abstract: "Pas de résumé", retracted: "Rétracté",
    over_limit: "Au-delà de la limite d'extraction", other: "Autres raisons",
    ref: "Réf.", study: "Étude", year: "Année", design: "Plan", n: "N", finding: "Principal résultat", book: "Texte", dynasty: "Période", passage: "Passage (extrait)",
    axisYear: "Année de publication", axisStudies: "Nombre d'études", axisDesign: "Plan d'étude",
    sayFlow: "La recherche et la sélection sont résumées dans la {fig}.", sayStudies: "Les caractéristiques des études incluses figurent dans le {tab}.",
    sayClassical: "Les sources classiques citées figurent dans le {tab}.", sayYears: "La {fig} présente les études incluses par année de publication.",
    sayDesigns: "La {fig} les présente par plan d'étude.",
    designs: ["Essai contrôlé randomisé", "Essai clinique non randomisé", "Étude observationnelle", "Revue systématique", "Méta-analyse", "Revue", "Rapport de cas",
      "Étude animale", "Étude in vitro", "Étude in silico", "Texte classique", "Autre", "Non rapporté"],
  },
  de: {
    fig: "Abbildung {n}", tab: "Tabelle {n}", capFig: "Abbildung {n}.", capTab: "Tabelle {n}.",
    flowCaption: "Flussdiagramm der Literaturrecherche und -auswahl (im Format von PRISMA 2020; eine KI-gestützte narrative Übersichtsarbeit, keine systematische Übersichtsarbeit).",
    studiesCaption: "Merkmale der eingeschlossenen Studien.", classicalCaption: "Zitierte klassische Quellen.",
    yearsCaption: "Eingeschlossene Studien nach Erscheinungsjahr.", designsCaption: "Eingeschlossene Studien nach Studiendesign.",
    identified: "Identifizierte Datensätze (n = {n})", citations: "Zitationssuche", corpus: "Klassisches Korpus von TaoChronos", duplicates: "Entfernte Duplikate (n = {n})",
    screened: "Gesichtete Datensätze (n = {n})", excluded: "Ausgeschlossene Datensätze (n = {n})", included: "Eingeschlossene Studien (n = {n})",
    modern: "Moderne Studien", registrations: "Studienregistrierungen", passages: "Klassische Textstellen", fulltexts: "Gelesene frei zugängliche Volltexte",
    bandIdentify: "Identifikation", bandScreen: "Screening", bandInclude: "Eingeschlossen",
    not_eligible: "Einschlusskriterien nicht erfüllt", out_of_years: "Außerhalb des Suchzeitraums", no_abstract: "Kein Abstract", retracted: "Zurückgezogen",
    over_limit: "Über der Extraktionsgrenze", other: "Andere Gründe",
    ref: "Ref.", study: "Studie", year: "Jahr", design: "Design", n: "N", finding: "Hauptbefund", book: "Text", dynasty: "Epoche", passage: "Textstelle (gekürzt)",
    axisYear: "Erscheinungsjahr", axisStudies: "Anzahl der Studien", axisDesign: "Studiendesign",
    sayFlow: "Recherche und Auswahl sind in {fig} zusammengefasst.", sayStudies: "Die Merkmale der eingeschlossenen Studien zeigt {tab}.",
    sayClassical: "Die zitierten klassischen Quellen zeigt {tab}.", sayYears: "{fig} zeigt die eingeschlossenen Studien nach Erscheinungsjahr.",
    sayDesigns: "{fig} zeigt sie nach Studiendesign.",
    designs: ["Randomisierte kontrollierte Studie", "Nicht randomisierte klinische Studie", "Beobachtungsstudie", "Systematische Übersichtsarbeit", "Metaanalyse",
      "Übersichtsarbeit", "Fallbericht", "Tierstudie", "In-vitro-Studie", "In-silico-Studie", "Klassischer Text", "Sonstige", "Nicht berichtet"],
  },
  es: {
    fig: "Figura {n}", tab: "Tabla {n}", capFig: "Figura {n}.", capTab: "Tabla {n}.",
    flowCaption: "Diagrama de flujo de la búsqueda y la selección bibliográficas (con el formato de PRISMA 2020; revisión narrativa asistida por IA, no una revisión sistemática).",
    studiesCaption: "Características de los estudios incluidos.", classicalCaption: "Fuentes clásicas citadas.",
    yearsCaption: "Estudios incluidos por año de publicación.", designsCaption: "Estudios incluidos por diseño de estudio.",
    identified: "Registros identificados (n = {n})", citations: "Búsqueda por citas", corpus: "Corpus clásico de TaoChronos", duplicates: "Duplicados eliminados (n = {n})",
    screened: "Registros cribados (n = {n})", excluded: "Registros excluidos (n = {n})", included: "Estudios incluidos en la revisión (n = {n})",
    modern: "Estudios modernos", registrations: "Registros de ensayos", passages: "Pasajes clásicos", fulltexts: "Textos completos abiertos leídos",
    bandIdentify: "Identificación", bandScreen: "Cribado", bandInclude: "Incluidos",
    not_eligible: "No cumplían los criterios de elegibilidad", out_of_years: "Fuera del período de búsqueda", no_abstract: "Sin resumen", retracted: "Retractado",
    over_limit: "Por encima del límite de extracción", other: "Otras razones",
    ref: "Ref.", study: "Estudio", year: "Año", design: "Diseño", n: "N", finding: "Hallazgo principal", book: "Texto", dynasty: "Período", passage: "Pasaje (extracto)",
    axisYear: "Año de publicación", axisStudies: "Número de estudios", axisDesign: "Diseño del estudio",
    sayFlow: "La búsqueda y la selección se resumen en la {fig}.", sayStudies: "Las características de los estudios incluidos se presentan en la {tab}.",
    sayClassical: "Las fuentes clásicas citadas se presentan en la {tab}.", sayYears: "La {fig} muestra los estudios incluidos por año de publicación.",
    sayDesigns: "La {fig} los muestra por diseño de estudio.",
    designs: ["Ensayo controlado aleatorizado", "Ensayo clínico no aleatorizado", "Estudio observacional", "Revisión sistemática", "Metaanálisis", "Revisión",
      "Informe de caso", "Estudio en animales", "Estudio in vitro", "Estudio in silico", "Texto clásico", "Otro", "No informado"],
  },
  ru: {
    fig: "рис. {n}", tab: "табл. {n}", capFig: "Рисунок {n}.", capTab: "Таблица {n}.",
    flowCaption: "Блок-схема поиска и отбора литературы (в формате PRISMA 2020; нарративный обзор, подготовленный с помощью ИИ, а не систематический обзор).",
    studiesCaption: "Характеристика включённых исследований.", classicalCaption: "Цитируемые классические источники.",
    yearsCaption: "Распределение включённых исследований по году публикации.", designsCaption: "Распределение включённых исследований по дизайну.",
    identified: "Выявлено записей (n = {n})", citations: "Поиск по цитированию", corpus: "Корпус классических текстов TaoChronos", duplicates: "Удалено дубликатов (n = {n})",
    screened: "Проверено записей (n = {n})", excluded: "Исключено записей (n = {n})", included: "Включено в обзор (n = {n})",
    modern: "Современные исследования", registrations: "Регистрации исследований", passages: "Фрагменты классических текстов", fulltexts: "Прочитано открытых полных текстов",
    bandIdentify: "Идентификация", bandScreen: "Отбор", bandInclude: "Включение",
    not_eligible: "Не соответствовали критериям включения", out_of_years: "Вне периода поиска", no_abstract: "Нет аннотации", retracted: "Отозваны",
    over_limit: "Сверх лимита извлечения", other: "Другие причины",
    ref: "Ссылка", study: "Исследование", year: "Год", design: "Дизайн", n: "N", finding: "Основной результат", book: "Текст", dynasty: "Период",
    passage: "Фрагмент (сокращённо)", axisYear: "Год публикации", axisStudies: "Число исследований", axisDesign: "Дизайн исследования",
    sayFlow: "Ход поиска и отбора показан на {fig}", sayStudies: "Характеристика включённых исследований приведена в {tab}",
    sayClassical: "Цитируемые классические источники перечислены в {tab}", sayYears: "Распределение включённых исследований по году публикации показано на {fig}",
    sayDesigns: "Распределение по дизайну показано на {fig}",
    designs: ["Рандомизированное контролируемое исследование", "Нерандомизированное клиническое исследование", "Наблюдательное исследование", "Систематический обзор",
      "Метаанализ", "Обзор", "Описание случая", "Исследование на животных", "Исследование in vitro", "Исследование in silico", "Классический текст", "Другое", "Не указано"],
  },
};

/** The words of a language (English where it has none).  @param {string} lang */
export const wordsFor = (lang) => /** @type {typeof WORDS.en} */ (WORDS[/** @type {keyof typeof WORDS} */ (lang)] || WORDS.en);
/** @param {string} t @param {Record<string, string | number>} v */
const fill = (t, v) => t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
/** "Figure 2" as the text names it, in its language.  @param {"figure" | "table"} kind @param {number} n @param {string} lang */
export const labelOf = (kind, n, lang) => fill(kind === "figure" ? wordsFor(lang).fig : wordsFor(lang).tab, { n });
/** "Figure 2." as its caption begins.  @param {"figure" | "table"} kind @param {number} n @param {string} lang */
export const captionHead = (kind, n, lang) => fill(kind === "figure" ? wordsFor(lang).capFig : wordsFor(lang).capTab, { n });
/** A design's name in the language.  @param {string | null} design @param {string} lang */
export const designName = (design, lang) => wordsFor(lang).designs[Math.max(0, DESIGN_KEYS.indexOf(DESIGN_KEYS.includes(design || "") ? /** @type {string} */ (design) : "unknown"))];

/** The reason of an exclusion, as the flow diagram groups it.  @param {{ reason: string, by: string }} x */
function reasonKey(x) {
  if (x.by !== "rule") return "not_eligible";
  if (/retract/.test(x.reason)) return "retracted";
  if (/years searched/.test(x.reason)) return "out_of_years";
  if (/no abstract/.test(x.reason)) return "no_abstract";
  if (/extraction budget/.test(x.reason)) return "over_limit";
  return "other";
}

/**
 * What the flow diagram counts, from the review's state.  The records the searches returned are counted as they came
 * (one found twice is two), the duplicates as what deduplication made one, the rest from the screening's decisions.
 * @param {any} s the review's state @param {Record<string, string>} names the databases' names
 * @returns {FlowData}
 */
export function flowOf(s, names) {
  const searches = /** @type {any[]} */ (s.searches || []);
  /** @type {Map<string, number>} */
  const byDb = new Map();
  for (const x of searches) if (x.source !== "corpus" && x.kind !== "citations") byDb.set(x.source, (byDb.get(x.source) || 0) + (x.count || 0));
  const citations = searches.filter((x) => x.kind === "citations").reduce((a, x) => a + (x.count || 0), 0);
  const classical = searches.filter((x) => x.source === "corpus").reduce((a, x) => a + (x.count || 0), 0);
  const databases = [...byDb].map(([k, n]) => ({ name: names[k] || k, n }));
  const identified = databases.reduce((a, x) => a + x.n, 0) + citations + classical;
  const screened = (s.order || []).length;
  const decisions = /** @type {{ decision: string, reason: string, by: string }[]} */ (Object.values(s.screening || {}));
  const excludedList = decisions.filter((x) => x.decision === "exclude");
  /** @type {Map<string, number>} */
  const reasons = new Map();
  for (const x of excludedList) reasons.set(reasonKey(x), (reasons.get(reasonKey(x)) || 0) + 1);
  const ids = (s.order || []).filter((/** @type {string} */ id) => s.screening?.[id]?.decision === "include");
  /** @type {Evidence[]} */
  const inc = ids.map((/** @type {string} */ id) => /** @type {Evidence} */ (s.evidence[id]));
  return {
    databases, citations, classical, identified, duplicates: Math.max(0, identified - screened), screened, excluded: excludedList.length,
    reasons: [...reasons].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n),
    included: inc.length,
    modern: inc.filter((r) => r.source_type !== "classical_text" && r.source_type !== "trial_registration").length,
    registrations: inc.filter((r) => r.source_type === "trial_registration").length,
    passages: inc.filter((r) => r.source_type === "classical_text").length,
    fulltexts: inc.filter((r) => r.full_text_access && r.source_type !== "classical_text").length,
  };
}

// ------------------------------------------------------------------ the flow diagram, as SVG
const esc = (/** @type {unknown} */ s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const WIDE_CHAR = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/;
/** The width of a text at a size, in design units: a wide (CJK) character an em, another about half one.  @param {string} t @param {number} size */
export const widthOf = (t, size) => [...t].reduce((a, ch) => a + (WIDE_CHAR.test(ch) ? size : /[A-Z0-9mwMW]/.test(ch) ? size * 0.62 : size * 0.52), 0);
/** A text's lines within a width: by words, or by characters where there are no spaces (CJK).  @param {string} t @param {number} room @param {number} size */
export function wrapText(t, room, size) {
  const out = [];
  let line = "";
  const tokens = /\s/.test(t) && !WIDE_CHAR.test(t) ? t.split(/(\s+)/) : [...t];
  for (const tok of tokens) {
    const next = line + tok;
    if (line.trim() && widthOf(next.trimEnd(), size) > room) {
      out.push(line.trim());
      line = tok.trimStart();
    } else line = next;
  }
  if (line.trim()) out.push(line.trim());
  return out;
}

/**
 * The flow diagram as an SVG document: the stages down the left, the main boxes in the middle, what left the flow on
 * the right; black on white, Arial, as a journal prints it.  Every text is escaped.
 * @param {FlowData} f @param {string} lang @returns {{ svg: string, width: number, height: number }}
 */
export function flowSVG(f, lang) {
  const w = wordsFor(lang);
  const size = 11, lh = 15, pad = 9;
  const band = 26, gap = 22, mainW = 300, sideW = 250, arrow = 30;
  const x0 = band + 12, x1 = x0 + mainW + arrow, width = x1 + sideW + 6;
  /** @param {string[]} lines @param {number} boxW */
  const boxLines = (lines, boxW) => lines.flatMap((t, i) => wrapText(t, boxW - 2 * pad - (i ? 10 : 0), size).map((ln, j) => ({ ln, indent: i > 0 && j >= 0 ? 10 : 0, bold: i === 0 })));
  const identified = boxLines([fill(w.identified, { n: f.identified }), ...f.databases.map((d) => `${d.name} (n = ${d.n})`),
    ...(f.citations ? [`${w.citations} (n = ${f.citations})`] : []), ...(f.classical ? [`${w.corpus} (n = ${f.classical})`] : [])], mainW);
  const dup = boxLines([fill(w.duplicates, { n: f.duplicates })], sideW);
  const screened = boxLines([fill(w.screened, { n: f.screened })], mainW);
  const excluded = boxLines([fill(w.excluded, { n: f.excluded }), ...f.reasons.slice(0, 5).map((r) => `${/** @type {any} */ (w)[r.key] || w.other} (n = ${r.n})`)], sideW);
  const included = boxLines([fill(w.included, { n: f.included }), ...(f.modern ? [`${w.modern} (n = ${f.modern})`] : []),
    ...(f.registrations ? [`${w.registrations} (n = ${f.registrations})`] : []), ...(f.passages ? [`${w.passages} (n = ${f.passages})`] : []),
    ...(f.fulltexts ? [`${w.fulltexts} (n = ${f.fulltexts})`] : [])], mainW);
  const h = (/** @type {any[]} */ lines) => lines.length * lh + 2 * pad - 3;
  const out = [];
  /** @param {number} x @param {number} y @param {number} bw @param {any[]} lines */
  const box = (x, y, bw, lines) => {
    out.push(`<rect x="${x}" y="${y}" width="${bw}" height="${h(lines)}" fill="#ffffff" stroke="#000000" stroke-width="1"/>`);
    lines.forEach((l, i) => out.push(`<text x="${x + pad + l.indent}" y="${y + pad + (i + 1) * lh - 4}" font-size="${size}"${l.bold ? ' font-weight="700"' : ""}>${esc(l.ln)}</text>`));
    return h(lines);
  };
  /** @param {number} xa @param {number} ya @param {number} xb @param {number} yb */
  const line = (xa, ya, xb, yb) => out.push(`<line x1="${xa}" y1="${ya}" x2="${xb}" y2="${yb}" stroke="#000000" stroke-width="1" marker-end="url(#arrow)"/>`);
  let y = 6;
  const rows = [];
  // identification: what the searches returned, and the duplicates set aside — each pair centred on its row
  const r1 = Math.max(h(identified), h(dup));
  const r2 = Math.max(h(screened), h(excluded));
  const y2 = y + r1 + gap;
  const screenedTop = y2 + (r2 - h(screened)) / 2;
  box(x0, y + (r1 - h(identified)) / 2, mainW, identified);
  box(x1, y + (r1 - h(dup)) / 2, sideW, dup);
  line(x0 + mainW, y + r1 / 2, x1, y + r1 / 2);
  rows.push([y, y + r1, w.bandIdentify]);
  line(x0 + mainW / 2, y + (r1 + h(identified)) / 2, x0 + mainW / 2, screenedTop);
  y = y2;
  // screening: what was read, and what left
  box(x0, screenedTop, mainW, screened);
  box(x1, y + (r2 - h(excluded)) / 2, sideW, excluded);
  line(x0 + mainW, y + r2 / 2, x1, y + r2 / 2);
  rows.push([y, y + r2, w.bandScreen]);
  line(x0 + mainW / 2, screenedTop + h(screened), x0 + mainW / 2, y + r2 + gap);
  y += r2 + gap;
  // included
  box(x0, y, mainW, included);
  rows.push([y, y + h(included), w.bandInclude]);
  y += h(included) + 6;
  for (const [top, bottom, label] of rows) {
    const mid = (/** @type {number} */ (top) + /** @type {number} */ (bottom)) / 2;
    const tall = /** @type {number} */ (bottom) - /** @type {number} */ (top);
    const chars = [.../** @type {string} */ (label)];
    out.push(`<rect x="2" y="${top}" width="${band}" height="${tall}" fill="#e6e6e6" stroke="#000000" stroke-width="0.6"/>`);
    if (WIDE_CHAR.test(/** @type {string} */ (label)) && chars.length * (size + 2) <= tall - 8) {
      // Chinese, Japanese, Korean: upright, one character under another
      const y0 = mid - (chars.length * (size + 2)) / 2 + size;
      out.push(`<text x="${2 + band / 2}" y="${y0}" font-size="${size}" font-weight="700" text-anchor="middle">${chars.map((ch, i) => `<tspan x="${2 + band / 2}" ${i ? `dy="${size + 2}"` : ""}>${esc(ch)}</tspan>`).join("")}</text>`);
    } else {
      out.push(`<text x="${2 + band / 2 + 4}" y="${mid}" font-size="${size}" font-weight="700" text-anchor="middle" transform="rotate(-90 ${2 + band / 2 + 4} ${mid})">${esc(label)}</text>`);
    }
  }
  const height = Math.ceil(y);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Arial, Helvetica, 'Noto Sans CJK SC', 'PingFang SC', 'Microsoft YaHei', sans-serif" role="img" aria-label="${esc(w.flowCaption)}">`
    + `<title>${esc(w.flowCaption)}</title><defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#000000"/></marker></defs>`
    + `<rect width="100%" height="100%" fill="#ffffff"/>${out.join("")}</svg>`;
  return { svg, width, height };
}

// ------------------------------------------------------------------ the charts, as ../chart.js draws them
/** The included studies by year: a bar a year, the years between with none shown as none.
 * @param {Evidence[]} list @param {string} lang @returns {any | null} */
export function yearsSpec(list, lang) {
  const years = list.map((r) => r.publication_year).filter((y) => Number.isInteger(y));
  if (years.length < 3 || new Set(years).size < 2) return null;
  const lo = Math.min(.../** @type {number[]} */ (years)), hi = Math.max(.../** @type {number[]} */ (years));
  const w = wordsFor(lang);
  /** @type {{ year: string, n: number }[]} */
  let rows = [];
  if (hi - lo <= 30) for (let y = lo; y <= hi; y++) rows.push({ year: String(y), n: years.filter((v) => v === y).length });
  else {
    // a long span in five-year spans
    const from = lo - (lo % 5);
    for (let y = from; y <= hi; y += 5) rows.push({ year: `${y}–${y + 4}`, n: years.filter((v) => /** @type {number} */ (v) >= y && /** @type {number} */ (v) <= y + 4).length });
  }
  return { type: "bar", title: w.yearsCaption, x: { key: "year", label: w.axisYear }, y: { label: w.axisStudies }, series: [{ key: "n", label: w.axisStudies }], rows,
    columns: [{ key: "year", label: w.axisYear }, { key: "n", label: w.axisStudies }] };
}

/** The included studies by design, the commonest first.  @param {Evidence[]} list @param {string} lang @returns {any | null} */
export function designsSpec(list, lang) {
  const known = list.map((r) => r.study_design).filter((d) => d && DESIGN_KEYS.includes(d));
  if (known.length < 3 || new Set(known).size < 2) return null;
  const w = wordsFor(lang);
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const r of list) {
    const k = r.study_design && DESIGN_KEYS.includes(r.study_design) ? r.study_design : "unknown";
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const rows = [...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ design: designName(k, lang), n }));
  return { type: "hbar", title: w.designsCaption, x: { key: "design", label: w.axisDesign }, y: { label: w.axisStudies }, series: [{ key: "n", label: w.axisStudies }], rows,
    columns: [{ key: "design", label: w.axisDesign }, { key: "n", label: w.axisStudies }] };
}

// ------------------------------------------------------------------ the plan: what there will be, where, and how the text names it
/** @param {string} s @param {number} most */
const clip = (s, most) => (s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s);
const DASH = "—";

/**
 * The review's figures and tables: which there are, their numbers, where each stands and what each holds.  `label(id)`
 * gives how a table's row names its study (its reference number, or author and year), from the manuscript's references.
 * @param {any} s the review's state @param {Record<string, string>} names the databases' names
 * @param {(id: string) => string} [label] @returns {{ figures: Figure[], tables: Table[] }}
 */
export function plan(s, names, label = (id) => id) {
  const lang = s.config.language;
  const w = wordsFor(lang);
  const sections = /** @type {{ key: string, role: string }[]} */ (s.sections || []);
  const methods = sections.find((x) => x.role === "methods")?.key || sections[0]?.key || "";
  const firstEvidence = sections.find((x) => !["introduction", "methods", "historical"].includes(x.role))?.key || methods;
  const historical = sections.find((x) => x.role === "historical")?.key || methods;
  const ids = (s.order || []).filter((/** @type {string} */ id) => s.screening?.[id]?.decision === "include");
  /** @type {Evidence[]} */
  const inc = ids.map((/** @type {string} */ id) => /** @type {Evidence} */ (s.evidence[id]));
  const modern = inc.filter((r) => r.source_type !== "classical_text");
  const classical = inc.filter((r) => r.source_type === "classical_text");
  /** @type {Figure[]} */
  const figures = [];
  /** @type {Table[]} */
  const tables = [];
  if ((s.searches || []).length) figures.push({ id: "flow", kind: "figure", n: 0, caption: w.flowCaption, after: methods, flow: flowOf(s, names) });
  if (modern.length) {
    tables.push({ id: "studies", kind: "table", n: 0, caption: w.studiesCaption, after: methods, head: [w.ref, w.study, w.year, w.design, w.n, w.finding],
      rows: modern.map((r) => {
        const reg = r.registration;
        const design = designName(r.study_design, lang) + (reg?.status ? ` (${reg.status.toLowerCase().replace(/_/g, " ")})` : "");
        const who = r.source_type === "trial_registration" ? r.identifiers.nct || DASH : r.authors.length ? `${r.authors[0].family}${r.authors.length > 1 ? " et al." : ""}` : DASH;
        const n = r.sample_size ?? reg?.enrollment ?? null;
        return [label(/** @type {string} */ (r.evidence_id)), who, r.publication_year ? String(r.publication_year) : DASH, design, n === null ? DASH : String(n),
          r.key_findings[0] ? clip(r.key_findings[0].text, 180) : DASH];
      }) });
  }
  const years = yearsSpec(modern, lang);
  if (years) figures.push({ id: "years", kind: "figure", n: 0, caption: w.yearsCaption, after: firstEvidence, spec: years });
  const designs = designsSpec(modern, lang);
  if (designs) figures.push({ id: "designs", kind: "figure", n: 0, caption: w.designsCaption, after: firstEvidence, spec: designs });
  if (classical.length) {
    tables.push({ id: "classical", kind: "table", n: 0, caption: w.classicalCaption, after: historical, head: [w.ref, w.book, w.dynasty, w.passage],
      rows: classical.map((r) => [label(/** @type {string} */ (r.evidence_id)), r.title || r.identifiers.passage_id || DASH, r.dynasty || DASH,
        clip(String(r.abstract || "").replace(/\s+/g, " "), 60) || DASH]) });
  }
  // numbered in the order they stand: by their section's place, figures and tables apart
  const at = (/** @type {string} */ key) => sections.findIndex((x) => x.key === key);
  figures.sort((a, b) => at(a.after) - at(b.after)).forEach((f, i) => { f.n = i + 1; });
  tables.sort((a, b) => at(a.after) - at(b.after)).forEach((t, i) => { t.n = i + 1; });
  return { figures, tables };
}

/** The sentence that names a figure or a table, when a section's text does not.  @param {Figure | Table} x @param {string} lang */
export function sentenceFor(x, lang) {
  const w = wordsFor(lang);
  const t = x.id === "flow" ? w.sayFlow : x.id === "studies" ? w.sayStudies : x.id === "classical" ? w.sayClassical : x.id === "years" ? w.sayYears : w.sayDesigns;
  const out = fill(t, { fig: labelOf("figure", x.n, lang), tab: labelOf("table", x.n, lang) });
  // a sentence begins with a capital (French "La Figure", Russian "…на рис. 1" ends with a stop of its own)
  return lang === "ru" ? `${out}.` : out.charAt(0).toUpperCase() + out.slice(1);
}

/** Whether a text names a figure or a table: "Figure 2", "图2", "Figures 2 and 3", "рис. 2 и 3" …
 * @param {string} text @param {"figure" | "table"} kind @param {number} n @param {string} lang */
export function names(text, kind, n, lang) {
  const word = labelOf(kind, 0, lang).replace(/\s*0\s*$/, "").trim();
  const w = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const plural = { en: "Figures|Tables", fr: "Figures|Tableaux", de: "Abbildungen|Tabellen", es: "Figuras|Tablas", ru: "рис\\.|табл\\." }[/** @type {"en"} */ (lang)] || "";
  const single = new RegExp(`(?:${w})\\s*${n}(?!\\d)`, "i");
  if (single.test(text)) return true;
  if (!plural) return false;
  return new RegExp(`(?:${plural})\\s*\\d+(?:\\s*(?:,|and|et|und|y|и|–|-)\\s*\\d+)*`, "gi").test(text)
    && [...text.matchAll(new RegExp(`(?:${plural})\\s*((?:\\d+\\s*(?:,|and|et|und|y|и|–|-)?\\s*)+)`, "gi"))].some((m) => /** @type {string[]} */ (m[1].match(/\d+/g) || []).includes(String(n)));
}
