/**
 * basic.js
 * 基礎統計分析
 * 輸入：合併後的文獻記錄數組
 * 輸出：各類統計結果對象，供圖表模塊直接使用
 */

const BasicAnalysis = (() => {

  /**
   * 主入口：一次性計算所有基礎統計
   */
  function analyze(records) {
    if (!records || records.length === 0) return null;

    return {
      summary:         calcSummary(records),
      annual:          calcAnnual(records),
      journal:         calcJournal(records),
      author:          calcAuthor(records),
      institution:     calcInstitution(records),
      country:         calcCountry(records),
      cited:           calcCited(records),
    };
  }

  /* ============================================================
     摘要統計
  ============================================================ */
  function calcSummary(records) {
    const total = records.length;

    const withCitations = records.filter(r => r.citationCount !== null);
    const totalCitations = withCitations.reduce((s, r) => s + (r.citationCount || 0), 0);
    const avgCitations = withCitations.length > 0
      ? (totalCitations / withCitations.length).toFixed(1)
      : 0;

    // H 指數
    const hIndex = calcHIndex(records);

    // 年份範圍
    const years = records.map(r => r.year).filter(Boolean);
    const minYear = Math.min(...years);
    const maxYear = Math.max(...years);

    // 期刊數
    const journalCount = new Set(
      records.map(r => r.journal).filter(Boolean)
    ).size;

    // 作者數（去重）
    const authorSet = new Set();
    records.forEach(r => {
      (r.authors || []).forEach(a => {
        if (a.fullName) authorSet.add(a.fullName);
      });
    });

    // 國家數
    const countrySet = new Set(
      records.map(r => r.correspondingCountry).filter(Boolean)
    );

    return {
      total,
      totalCitations,
      avgCitations: parseFloat(avgCitations),
      hIndex,
      yearRange: `${minYear}–${maxYear}`,
      minYear,
      maxYear,
      journalCount,
      authorCount: authorSet.size,
      countryCount: countrySet.size
    };
  }

  /** H 指數計算 */
  function calcHIndex(records) {
    const citations = records
      .map(r => r.citationCount || 0)
      .sort((a, b) => b - a);

    let h = 0;
    for (let i = 0; i < citations.length; i++) {
      if (citations[i] >= i + 1) h = i + 1;
      else break;
    }
    return h;
  }

  /* ============================================================
     年度統計
  ============================================================ */
  function calcAnnual(records) {
    const yearMap = {};

    records.forEach(r => {
      if (!r.year) return;
      if (!yearMap[r.year]) {
        yearMap[r.year] = { count: 0, citations: 0, citedCount: 0 };
      }
      yearMap[r.year].count++;
      if (r.citationCount !== null) {
        yearMap[r.year].citations += r.citationCount || 0;
        yearMap[r.year].citedCount++;
      }
    });

    const years = Object.keys(yearMap).map(Number).sort((a, b) => a - b);

    return years.map(year => ({
      year,
      count: yearMap[year].count,
      totalCitations: yearMap[year].citations,
      avgCitations: yearMap[year].citedCount > 0
        ? parseFloat((yearMap[year].citations / yearMap[year].citedCount).toFixed(2))
        : 0
    }));
  }

  /* ============================================================
     期刊統計
  ============================================================ */
  function calcJournal(records) {
    const journalMap = {};

    records.forEach(r => {
      const j = r.journal ? r.journal.trim() : '未知期刊';
      if (!journalMap[j]) {
        journalMap[j] = { count: 0, citations: 0, years: {} };
      }
      journalMap[j].count++;
      journalMap[j].citations += r.citationCount || 0;

      if (r.year) {
        journalMap[j].years[r.year] = (journalMap[j].years[r.year] || 0) + 1;
      }
    });

    // 排序，取 Top 20
    const sorted = Object.entries(journalMap)
      .map(([name, d]) => ({
        name,
        count: d.count,
        citations: d.citations,
        avgCitations: d.count > 0
          ? parseFloat((d.citations / d.count).toFixed(2))
          : 0,
        yearDist: d.years
      }))
      .sort((a, b) => b.count - a.count);

    const top20 = sorted.slice(0, 20);
    const top15 = sorted.slice(0, 15);

    // 期刊時間分佈矩陣（Top 15 × 年份）
    const allYears = [...new Set(records.map(r => r.year).filter(Boolean))].sort();
    const timeMatrix = buildTimeMatrix(top15, allYears, 'yearDist');

    return {
      top20,
      top15,
      timeMatrix,
      allYears
    };
  }

  /* ============================================================
     作者統計
  ============================================================ */
  function calcAuthor(records) {
    const authorMap = {};

    records.forEach(r => {
      (r.authors || []).forEach(a => {
        const name = a.fullName;
        if (!name) return;
        if (!authorMap[name]) {
          authorMap[name] = {
            count: 0,
            citations: 0,
            years: {},
            affiliations: new Set()
          };
        }
        authorMap[name].count++;
        authorMap[name].citations += r.citationCount || 0;
        if (r.year) {
          authorMap[name].years[r.year] = (authorMap[name].years[r.year] || 0) + 1;
        }
        if (a.affiliation) {
          authorMap[name].affiliations.add(a.affiliation);
        }
      });
    });

    const sorted = Object.entries(authorMap)
      .map(([name, d]) => ({
        name,
        count: d.count,
        citations: d.citations,
        avgCitations: d.count > 0
          ? parseFloat((d.citations / d.count).toFixed(2))
          : 0,
        yearDist: d.years,
        affiliations: [...d.affiliations].slice(0, 2).join('; ')
      }))
      .sort((a, b) => b.count - a.count);

    const top20 = sorted.slice(0, 20);
    const top10 = sorted.slice(0, 10);

    const allYears = [...new Set(records.map(r => r.year).filter(Boolean))].sort();
    const timeMatrix = buildTimeMatrix(top10, allYears, 'yearDist');

    return { top20, top10, timeMatrix, allYears };
  }

  /* ============================================================
     機構統計
  ============================================================ */
  function calcInstitution(records) {
    const instMap = {};

    records.forEach(r => {
      // 每篇文章的機構去重後統計（避免同一機構多個作者重複計算）
      const insts = new Set(
        (r.affiliations || [])
          .map(a => normalizeInstitution(a))
          .filter(Boolean)
      );

      insts.forEach(inst => {
        if (!instMap[inst]) {
          instMap[inst] = { count: 0, citations: 0, years: {} };
        }
        instMap[inst].count++;
        instMap[inst].citations += r.citationCount || 0;
        if (r.year) {
          instMap[inst].years[r.year] = (instMap[inst].years[r.year] || 0) + 1;
        }
      });
    });

    const sorted = Object.entries(instMap)
      .map(([name, d]) => ({
        name,
        count: d.count,
        citations: d.citations,
        avgCitations: d.count > 0
          ? parseFloat((d.citations / d.count).toFixed(2))
          : 0,
        yearDist: d.years
      }))
      .sort((a, b) => b.count - a.count);

    const top20 = sorted.slice(0, 20);
    const top10 = sorted.slice(0, 10);

    const allYears = [...new Set(records.map(r => r.year).filter(Boolean))].sort();
    const timeMatrix = buildTimeMatrix(top10, allYears, 'yearDist');

    return { top20, top10, timeMatrix, allYears };
  }

  /**
   * 機構名稱標準化
   * 處理 PubMed affiliation 字段中冗長的地址信息
   * 例如："Department of Medicine, Harvard Medical School, Boston, MA, USA"
   * → "Harvard Medical School"
   */
  function normalizeInstitution(affStr) {
    if (!affStr) return '';

    // 常見大學/機構關鍵詞匹配
    const patterns = [
      /([A-Z][^,]*(?:University|Institute|College|Hospital|School|Center|Centre|Academy|Foundation|Laboratory)[^,]*)/,
    ];

    for (const pattern of patterns) {
      const match = affStr.match(pattern);
      if (match) return match[1].trim().slice(0, 80);
    }

    // 退而求其次：取逗號分隔的第一段或第二段
    const parts = affStr.split(',').map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2) return parts[1].slice(0, 80);
    return parts[0]?.slice(0, 80) || '';
  }

  /* ============================================================
     國家統計
  ============================================================ */
  function calcCountry(records) {
    const countryMap = {};

    records.forEach(r => {
      const code = r.correspondingCountry;
      if (!code) return;

      const name = OpenAlexAPI.getCountryName(code);
      if (!countryMap[name]) {
        countryMap[name] = {
          code,
          count: 0,
          citations: 0,
          years: {}
        };
      }
      countryMap[name].count++;
      countryMap[name].citations += r.citationCount || 0;
      if (r.year) {
        countryMap[name].years[r.year] = (countryMap[name].years[r.year] || 0) + 1;
      }
    });

    const sorted = Object.entries(countryMap)
      .map(([name, d]) => ({
        name,
        code: d.code,
        count: d.count,
        citations: d.citations,
        avgCitations: d.count > 0
          ? parseFloat((d.citations / d.count).toFixed(2))
          : 0,
        yearDist: d.years
      }))
      .sort((a, b) => b.count - a.count);

    const top20 = sorted.slice(0, 20);
    const top10 = sorted.slice(0, 10);

    // 按被引次數排序的 Top 20（最多引用國家）
    const topCited = [...sorted]
      .sort((a, b) => b.citations - a.citations)
      .slice(0, 20);

    const allYears = [...new Set(records.map(r => r.year).filter(Boolean))].sort();
    const timeMatrix = buildTimeMatrix(top10, allYears, 'yearDist');

    return { top20, top10, topCited, timeMatrix, allYears };
  }

  /* ============================================================
     高被引文獻
  ============================================================ */
  function calcCited(records) {
    return [...records]
      .filter(r => r.citationCount !== null)
      .sort((a, b) => (b.citationCount || 0) - (a.citationCount || 0))
      .slice(0, 50)
      .map((r, idx) => ({
        rank: idx + 1,
        title: r.title,
        authors: formatAuthors(r.authors, 3),
        journal: r.journal,
        year: r.year,
        citationCount: r.citationCount,
        doi: r.doi,
        pmid: r.pmid
      }));
  }

  /* ============================================================
     工具函數
  ============================================================ */

  /**
   * 構建時間分佈矩陣
   * items: [{name, yearDist: {year: count}}]
   * allYears: [2015, 2016, ...]
   * 返回格式供 ECharts heatmap / stacked bar 使用
   */
  function buildTimeMatrix(items, allYears, yearDistKey) {
    return {
      names: items.map(i => i.name),
      years: allYears,
      // matrix[i][j] = items[i] 在 allYears[j] 年的發文數
      matrix: items.map(item =>
        allYears.map(year => item[yearDistKey][year] || 0)
      )
    };
  }

  /** 格式化作者列表，最多顯示 n 個，超出用 et al. */
  function formatAuthors(authors, n = 3) {
    if (!authors || authors.length === 0) return '';
    const names = authors.slice(0, n).map(a => a.fullName);
    if (authors.length > n) names.push('et al.');
    return names.join(', ');
  }

  // 暴露公開接口
  return { analyze };

})();
