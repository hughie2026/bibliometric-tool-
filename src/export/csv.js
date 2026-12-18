/**
 * csv.js
 * 數據導出為 CSV
 * 覆蓋：年度趨勢、期刊、作者、機構、國家、關鍵詞、高被引文獻、完整文獻列表
 */

const CSVExporter = (() => {

  /* ============================================================
     各類數據的 CSV 構建函數
  ============================================================ */

  function buildAnnualCSV(annual) {
    const rows = [['年份', '發文量', '總被引次數', '年均被引次數']];
    annual.forEach(d => {
      rows.push([d.year, d.count, d.totalCitations, d.avgCitations]);
    });
    return rows;
  }

  function buildJournalCSV(items) {
    const rows = [['排名', '期刊名稱', '發文量', '總被引次數', '篇均被引次數']];
    items.forEach((item, i) => {
      rows.push([i + 1, item.name, item.count, item.citations || 0, item.avgCitations]);
    });
    return rows;
  }

  function buildAuthorCSV(items) {
    const rows = [['排名', '作者', '發文量', '總被引次數', '篇均被引次數', '主要機構']];
    items.forEach((item, i) => {
      rows.push([
        i + 1,
        item.name,
        item.count,
        item.citations || 0,
        item.avgCitations,
        item.affiliations || ''
      ]);
    });
    return rows;
  }

  function buildInstitutionCSV(items) {
    const rows = [['排名', '機構名稱', '發文量', '總被引次數', '篇均被引次數']];
    items.forEach((item, i) => {
      rows.push([i + 1, item.name, item.count, item.citations || 0, item.avgCitations]);
    });
    return rows;
  }

  function buildCountryCSV(items) {
    const rows = [['排名', '國家/地區', '發文量', '總被引次數', '篇均被引次數']];
    items.forEach((item, i) => {
      rows.push([i + 1, item.name, item.count, item.citations || 0, item.avgCitations]);
    });
    return rows;
  }

  function buildKeywordCSV(freqMap) {
    const rows = [['關鍵詞', '出現次數']];
    Object.entries(freqMap).forEach(([kw, count]) => {
      rows.push([kw, count]);
    });
    return rows;
  }

  function buildCitedCSV(cited) {
    const rows = [['排名', '標題', '作者', '期刊', '年份', '被引次數', 'DOI', 'PMID']];
    cited.forEach(r => {
      rows.push([
        r.rank,
        r.title,
        r.authors,
        r.journal,
        r.year,
        r.citationCount,
        r.doi || '',
        r.pmid || ''
      ]);
    });
    return rows;
  }

  function buildRecordsCSV(records) {
    const rows = [[
      'PMID', 'DOI', '標題', '作者（前5位）',
      '期刊', '年份', '被引次數',
      '關鍵詞（前10個）', 'MeSH詞（前10個）',
      '通信作者國家', '數據來源'
    ]];
    records.forEach(r => {
      rows.push([
        r.pmid || '',
        r.doi || '',
        r.title || '',
        (r.authors || []).slice(0, 5).map(a => a.fullName).join('; '),
        r.journal || '',
        r.year || '',
        r.citationCount != null ? r.citationCount : '',
        (r.keywords || []).slice(0, 10).join('; '),
        (r.meshTerms || []).slice(0, 10).join('; '),
        r.correspondingCountry || '',
        r.source || ''
      ]);
    });
    return rows;
  }

  function buildEmergingCSV(emerging) {
    const rows = [['關鍵詞', '突現強度', '增長倍數', '近期出現次數', '早期出現次數', '突現起始年份']];
    emerging.forEach(e => {
      rows.push([
        e.keyword,
        e.burstScore,
        e.growthRate,
        e.recentCount,
        e.earlyCount,
        e.burstStart
      ]);
    });
    return rows;
  }

  function buildTopicsCSV(ldaTopics) {
    if (!ldaTopics) return [];
    const rows = [['主題編號', '主題標籤', 'Top 關鍵詞（前8個）', '關鍵詞數量']];
    ldaTopics.forEach(t => {
      rows.push([
        t.topicId + 1,
        t.label || '',
        (t.topWords || []).slice(0, 8).join('; '),
        t.size || 0
      ]);
    });
    return rows;
  }

  /* ============================================================
     CSV 序列化與下載
  ============================================================ */

  /**
   * 二維數組 → CSV 字符串
   * 自動處理包含逗號、引號、換行的字段
   * 加 UTF-8 BOM 確保 Excel 正確識別中文
   */
  function serialize(rows) {
    return rows.map(row =>
      row.map(cell => {
        const str = cell == null ? '' : String(cell);
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
      }).join(',')
    ).join('\r\n');
  }

  function download(rows, filename) {
    const csv = '\uFEFF' + serialize(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    ImageExporter.triggerDownload(url, filename);
    URL.revokeObjectURL(url);
  }

  /* ============================================================
     主入口：按類型分發
  ============================================================ */

  /**
   * type 可選值：
   * 'annual' | 'journal' | 'author' | 'institution' | 'country' |
   * 'keyword' | 'cited' | 'records' | 'emerging' | 'topics'
   */
  function exportCSV(type, data) {
    if (!data) {
      alert('尚無分析結果，請先執行檢索');
      return;
    }

    const basic = data.basic;
    const kw = data.keywords;

    const dispatch = {
      annual:      () => download(buildAnnualCSV(basic.annual), '年度發文量.csv'),
      journal:     () => download(buildJournalCSV(basic.journal.top20), '期刊分佈.csv'),
      author:      () => download(buildAuthorCSV(basic.author.top20), '作者分佈.csv'),
      institution: () => download(buildInstitutionCSV(basic.institution.top20), '機構分佈.csv'),
      country:     () => download(buildCountryCSV(basic.country.top20), '國家分佈.csv'),
      keyword:     () => download(buildKeywordCSV(kw.freqMap), '關鍵詞頻次.csv'),
      cited:       () => download(buildCitedCSV(basic.cited), '高被引文獻.csv'),
      records:     () => download(buildRecordsCSV(data.records), '文獻列表.csv'),
      emerging:    () => download(buildEmergingCSV(kw.emerging), '突現詞.csv'),
      topics:      () => download(buildTopicsCSV(kw.ldaTopics), '主題分析.csv')
    };

    if (dispatch[type]) {
      dispatch[type]();
    } else {
      alert('未知導出類型：' + type);
    }
  }

  return {
    exportCSV,
    serialize,
    download,
    buildRecordsCSV,
    buildCitedCSV
  };

})();
