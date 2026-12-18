/**
 * export.js
 * 導出功能：PNG 圖表、CSV 數據、統計描述文字
 */

const ExportManager = (() => {

  /* ============================================================
     PNG 導出（ECharts 圖表）
  ============================================================ */

  /**
   * 導出 ECharts 圖表為 PNG
   * domId: 圖表容器的 id
   */
  function exportChart(domId) {
    const dom = document.getElementById(domId);
    if (!dom) return;

    // ECharts 實例掛在 dom 上
    const chart = echarts.getInstanceByDom(dom);
    if (chart) {
      const url = chart.getDataURL({
        type: 'png',
        pixelRatio: 2,
        backgroundColor: '#ffffff'
      });
      downloadURL(url, domId + '.png');
      return;
    }

    // 如果是 canvas（wordcloud）
    const canvas = dom.tagName === 'CANVAS'
      ? dom
      : dom.querySelector('canvas');
    if (canvas) {
      const url = canvas.toDataURL('image/png');
      downloadURL(url, domId + '.png');
      return;
    }

    // 如果是 SVG（Three-Field Plot）
    const svg = dom.tagName === 'SVG'
      ? dom
      : dom.querySelector('svg');
    if (svg) {
      exportSVGtoPNG(svg, domId + '.png');
      return;
    }

    alert('未找到可導出的圖表');
  }

  /** SVG 轉 PNG */
  function exportSVGtoPNG(svgEl, filename) {
    const w = parseInt(svgEl.getAttribute('width') || svgEl.clientWidth, 10) || 800;
    const h = parseInt(svgEl.getAttribute('height') || svgEl.clientHeight, 10) || 500;

    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgEl);
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const img = new Image();
    img.onload = function () {
      const canvas = document.createElement('canvas');
      canvas.width = w * 2;
      canvas.height = h * 2;
      const ctx = canvas.getContext('2d');
      ctx.scale(2, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      downloadURL(canvas.toDataURL('image/png'), filename);
    };
    img.src = url;
  }

  /** 觸發下載 */
  function downloadURL(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  /* ============================================================
     CSV 導出
  ============================================================ */

  // 存儲當前分析結果，供 CSV 導出使用
  let currentData = null;

  function setData(data) {
    currentData = data;
  }

  /**
   * 按類型導出 CSV
   * type: 'annual' | 'journal' | 'author' | 'institution' |
   *        'country' | 'keyword' | 'cited' | 'records'
   */
  function exportCSV(type) {
    if (!currentData) {
      alert('尚無分析結果，請先執行檢索');
      return;
    }

    const basic = currentData.basic;
    const keywords = currentData.keywords;

    switch (type) {
      case 'annual':
        downloadCSV(
          buildAnnualCSV(basic.annual),
          '年度發文量.csv'
        );
        break;
      case 'journal':
        downloadCSV(
          buildRankCSV(basic.journal.top20, ['期刊', '發文量', '篇均被引']),
          '期刊分佈.csv'
        );
        break;
      case 'author':
        downloadCSV(
          buildRankCSV(basic.author.top20, ['作者', '發文量', '篇均被引'], true),
          '作者分佈.csv'
        );
        break;
      case 'institution':
        downloadCSV(
          buildRankCSV(basic.institution.top20, ['機構', '發文量', '篇均被引']),
          '機構分佈.csv'
        );
        break;
      case 'country':
        downloadCSV(
          buildCountryCSV(basic.country.top20),
          '國家分佈.csv'
        );
        break;
      case 'keyword':
        downloadCSV(
          buildKeywordCSV(keywords.freqMap),
          '關鍵詞頻次.csv'
        );
        break;
      case 'cited':
        downloadCSV(
          buildCitedCSV(basic.cited),
          '高被引文獻.csv'
        );
        break;
      case 'records':
        downloadCSV(
          buildRecordsCSV(currentData.records),
          '文獻列表.csv'
        );
        break;
      default:
        alert('未知導出類型：' + type);
    }
  }

  /* ---------- CSV 構建函數 ---------- */

  function buildAnnualCSV(annual) {
    const rows = [['年份', '發文量', '總被引次數', '年均被引次數']];
    annual.forEach(d => {
      rows.push([d.year, d.count, d.totalCitations, d.avgCitations]);
    });
    return rows;
  }

  function buildRankCSV(items, headers, withAffil) {
    const h = ['排名', ...headers];
    if (withAffil) h.push('主要機構');
    const rows = [h];
    items.forEach((item, i) => {
      const row = [i + 1, item.name, item.count, item.avgCitations];
      if (withAffil) row.push(item.affiliations || '');
      rows.push(row);
    });
    return rows;
  }

  function buildCountryCSV(items) {
    const rows = [['排名', '國家/地區', '發文量', '總被引次數', '篇均被引']];
    items.forEach((item, i) => {
      rows.push([i + 1, item.name, item.count, item.citations, item.avgCitations]);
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
    const rows = [['排名', '標題', '作者', '期刊', '年份', '被引次數', 'DOI']];
    cited.forEach(r => {
      rows.push([r.rank, r.title, r.authors, r.journal, r.year, r.citationCount, r.doi]);
    });
    return rows;
  }

  function buildRecordsCSV(records) {
    const rows = [['PMID', 'DOI', '標題', '作者', '期刊', '年份', '被引次數', '關鍵詞', 'MeSH詞']];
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
        (r.meshTerms || []).slice(0, 10).join('; ')
      ]);
    });
    return rows;
  }

  /** 二維數組 → CSV 字符串 → 下載 */
  function downloadCSV(rows, filename) {
    const csv = rows.map(row =>
      row.map(cell => {
        const str = String(cell == null ? '' : cell);
        // 包含逗號、引號或換行時加引號
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
      }).join(',')
    ).join('\n');

    // 加 BOM 確保 Excel 正確識別 UTF-8
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    downloadURL(url, filename);
    URL.revokeObjectURL(url);
  }

  /* ============================================================
     統計描述文字自動生成
  ============================================================ */

  /**
   * 生成可直接插入論文「Results」部分的描述段落
   * 語言：中文學術風格
   */
  function generateReport(data) {
    if (!data || !data.basic) return '';

    const basic = data.basic;
    const s = basic.summary;
    const annual = basic.annual;
    const journal = basic.journal;
    const author = basic.author;
    const institution = basic.institution;
    const country = basic.country;
    const kw = data.keywords;

    const parts = [];

    /* ---- 1. 總體概況 ---- */
    const peakYear = annual.reduce((a, b) => a.count > b.count ? a : b);
    parts.push(
      `本研究共檢索到文獻 ${s.total} 篇，發表時間跨度為 ${s.yearRange} 年。` +
      `文獻累計被引 ${s.totalCitations.toLocaleString()} 次，篇均被引 ${s.avgCitations} 次，` +
      `H 指數為 ${s.hIndex}，涉及 ${s.journalCount} 種期刊、${s.countryCount} 個國家/地區。` +
      `年度發文量整體呈上升趨勢，在 ${peakYear.year} 年達到峰值（${peakYear.count} 篇）。`
    );

    /* ---- 2. 期刊分佈 ---- */
    if (journal.top20.length > 0) {
      const top3Journals = journal.top20.slice(0, 3);
      const top1 = top3Journals[0];
      const journalNames = top3Journals.map(j => `《${j.name}》（${j.count} 篇）`).join('、');
      parts.push(
        `在期刊分佈方面，發文量最多的期刊為 ${journalNames}。` +
        `其中 ${top1.name} 篇均被引次數為 ${top1.avgCitations} 次，` +
        `是該領域的核心刊物之一。`
      );
    }

    /* ---- 3. 作者與機構 ---- */
    if (author.top20.length > 0) {
      const top3Authors = author.top20.slice(0, 3)
        .map(a => `${a.name}（${a.count} 篇）`).join('、');
      parts.push(
        `在作者產出方面，發文量居前三位的作者依次為 ${top3Authors}。`
      );
    }

    if (institution.top20.length > 0) {
      const top3Insts = institution.top20.slice(0, 3)
        .map(i => `${i.name}（${i.count} 篇）`).join('、');
      parts.push(
        `機構層面，貢獻文獻最多的機構依次為 ${top3Insts}，` +
        `表明上述機構在該研究領域具有較強的科研實力與學術影響力。`
      );
    }

    /* ---- 4. 國家分佈 ---- */
    if (country.top20.length > 0) {
      const top1Country = country.top20[0];
      const top5Countries = country.top20.slice(0, 5)
        .map(c => `${c.name}（${c.count} 篇）`).join('、');
      const topCitedCountry = country.topCited[0];
      parts.push(
        `在國家/地區分佈方面，通信作者所在地前五位依次為 ${top5Countries}，` +
        `其中 ${top1Country.name} 發文量最多，佔總文獻的 ` +
        `${((top1Country.count / s.total) * 100).toFixed(1)}%。` +
        (topCitedCountry
          ? `被引次數最多的國家為 ${topCitedCountry.name}（${topCitedCountry.citations.toLocaleString()} 次），` +
            `反映其在該領域的重要學術地位。`
          : '')
      );
    }

    /* ---- 5. 關鍵詞與研究熱點 ---- */
    if (kw && kw.freqMap) {
      const topKws = Object.entries(kw.freqMap).slice(0, 10)
        .map(([k, v]) => `"${k}"（${v} 次）`).join('、');
      parts.push(
        `關鍵詞分析顯示，高頻關鍵詞依次包括 ${topKws}，` +
        `反映了該研究領域的核心主題與研究重點。`
      );
    }

    /* ---- 6. 突現詞 ---- */
    if (kw && kw.emerging && kw.emerging.length > 0) {
      const top5Emerging = kw.emerging.slice(0, 5)
        .map(e => `"${e.keyword}"（突現強度 ${e.burstScore}，自 ${e.burstStart} 年起）`)
        .join('、');
      parts.push(
        `突現詞分析識別出近年快速增長的研究主題，主要包括 ${top5Emerging}，` +
        `提示上述方向為當前及未來的研究前沿。`
      );
    }

    /* ---- 7. 高被引文獻 ---- */
    if (basic.cited && basic.cited.length > 0) {
      const top1 = basic.cited[0];
      parts.push(
        `被引次數最高的文獻為 ${top1.authors} 發表於 ` +
        `${top1.year} 年《${top1.journal}》的「${top1.title}」，` +
        `共被引 ${top1.citationCount} 次，是該領域的奠基性文獻之一。`
      );
    }

    return parts.join('\n\n');
  }

  /**
   * 在頁面上顯示報告預覽並提供複製/下載按鈕
   */
  function showReport(data) {
    const text = generateReport(data);
    if (!text) return;

    // 創建模態框
    const modal = document.createElement('div');
    modal.style.cssText =
      'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:1000;' +
      'display:flex;align-items:center;justify-content:center;padding:24px;';

    const box = document.createElement('div');
    box.style.cssText =
      'background:#fff;border-radius:12px;max-width:760px;width:100%;' +
      'max-height:80vh;display:flex;flex-direction:column;overflow:hidden;' +
      'box-shadow:0 20px 60px rgba(0,0,0,0.3);';

    const header = document.createElement('div');
    header.style.cssText =
      'padding:16px 20px;border-bottom:1px solid #e5e7eb;' +
      'display:flex;justify-content:space-between;align-items:center;';
    header.innerHTML =
      '<span style="font-weight:600;font-size:15px;">統計描述（供論文參考）</span>' +
      '<button id="close-report" style="border:none;background:none;font-size:20px;cursor:pointer;color:#6b7280;">×</button>';

    const body = document.createElement('div');
    body.style.cssText =
      'padding:20px;overflow-y:auto;flex:1;';

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.cssText =
      'width:100%;height:100%;min-height:360px;border:1px solid #e5e7eb;' +
      'border-radius:8px;padding:14px;font-size:13px;line-height:1.8;' +
      'color:#374151;resize:vertical;font-family:inherit;';
    body.appendChild(textarea);

    const footer = document.createElement('div');
    footer.style.cssText =
      'padding:14px 20px;border-top:1px solid #e5e7eb;' +
      'display:flex;gap:10px;justify-content:flex-end;';
    footer.innerHTML =
      '<button id="copy-report" style="padding:8px 18px;background:#f3f4f6;border:1px solid #d1d5db;border-radius:7px;cursor:pointer;font-size:13px;">複製文字</button>' +
      '<button id="download-report" style="padding:8px 18px;background:#2563eb;color:#fff;border:none;border-radius:7px;cursor:pointer;font-size:13px;">下載 TXT</button>';

    box.appendChild(header);
    box.appendChild(body);
    box.appendChild(footer);
    modal.appendChild(box);
    document.body.appendChild(modal);

    // 事件綁定
    document.getElementById('close-report').onclick = () => modal.remove();
    modal.onclick = e => { if (e.target === modal) modal.remove(); };

    document.getElementById('copy-report').onclick = () => {
      textarea.select();
      document.execCommand('copy');
      document.getElementById('copy-report').textContent = '已複製 ✓';
      setTimeout(() => {
        const btn = document.getElementById('copy-report');
        if (btn) btn.textContent = '複製文字';
      }, 2000);
    };

    document.getElementById('download-report').onclick = () => {
      const blob = new Blob([textarea.value], { type: 'text/plain;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      downloadURL(url, '文獻計量分析描述.txt');
      URL.revokeObjectURL(url);
    };
  }

  /* ============================================================
     公開接口
  ============================================================ */

  return {
    exportChart,
    exportCSV,
    exportSVGtoPNG,
    setData,
    showReport,
    generateReport
  };

})();
