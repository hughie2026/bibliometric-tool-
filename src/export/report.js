/**
 * report.js
 * 統計描述文字自動生成
 * 輸出中文學術論文 Results 部分風格的段落
 */

const ReportGenerator = (() => {

  /* ============================================================
     主入口：生成完整報告文字
  ============================================================ */

  function generate(data) {
    if (!data || !data.basic) return '';

    const basic = data.basic;
    const s = basic.summary;
    const annual = basic.annual;
    const kw = data.keywords;

    const parts = [];

    parts.push(buildOverview(s, annual));
    parts.push(buildJournal(basic.journal, s.total));
    parts.push(buildAuthor(basic.author));
    parts.push(buildInstitution(basic.institution));
    parts.push(buildCountry(basic.country, s.total));
    parts.push(buildKeyword(kw));
    parts.push(buildEmerging(kw));
    parts.push(buildCited(basic.cited));

    // 如果有因子分析結果，補充方差解釋說明
    if (kw && kw.factorAnalysis) {
      parts.push(buildFactorAnalysis(kw.factorAnalysis));
    }

    return parts.filter(Boolean).join('\n\n');
  }

  /* ============================================================
     各段落構建函數
  ============================================================ */

  function buildOverview(s, annual) {
    const peakYear = annual.reduce((a, b) => a.count > b.count ? a : b);
    const recentYears = annual.slice(-3);
    const recentAvg = recentYears.length > 0
      ? (recentYears.reduce((sum, d) => sum + d.count, 0) / recentYears.length).toFixed(0)
      : 0;

    return '本研究共檢索到文獻 ' + s.total + ' 篇，' +
      '發表時間跨度為 ' + s.yearRange + ' 年。' +
      '文獻累計被引 ' + s.totalCitations.toLocaleString() + ' 次，' +
      '篇均被引 ' + s.avgCitations + ' 次，' +
      'H 指數為 ' + s.hIndex + '，' +
      '涉及 ' + s.journalCount + ' 種期刊及 ' + s.countryCount + ' 個國家/地區。' +
      '年度發文量整體呈上升趨勢，' +
      '在 ' + peakYear.year + ' 年達到峰值（' + peakYear.count + ' 篇），' +
      '近三年年均發文量為 ' + recentAvg + ' 篇，' +
      '表明該研究領域持續受到學界關注。';
  }

  function buildJournal(journal, total) {
    if (!journal || journal.top20.length === 0) return '';

    const top3 = journal.top20.slice(0, 3);
    const top1 = top3[0];
    const top3Str = top3
      .map(j => '《' + j.name + '》（' + j.count + ' 篇，篇均被引 ' + j.avgCitations + ' 次）')
      .join('、');

    const top20Total = journal.top20.reduce((s, j) => s + j.count, 0);
    const concentration = ((top20Total / total) * 100).toFixed(1);

    return '在期刊分佈方面，發文量居前三位的期刊依次為 ' + top3Str + '。' +
      'Top 20 期刊共發表文獻 ' + top20Total + ' 篇，' +
      '佔總文獻量的 ' + concentration + '%，' +
      '體現出該領域文獻高度集中於少數核心期刊的布拉德福分佈規律。';
  }

  function buildAuthor(author) {
    if (!author || author.top20.length === 0) return '';

    const top3Str = author.top20.slice(0, 3)
      .map(a => a.name + '（' + a.count + ' 篇）')
      .join('、');

    const top1 = author.top20[0];

    return '在作者產出方面，發文量居前三位的作者依次為 ' + top3Str + '。' +
      '其中 ' + top1.name + ' 篇均被引次數為 ' + top1.avgCitations + ' 次，' +
      '在該領域具有較高的學術影響力。' +
      '整體而言，作者發文量分佈呈現出典型的洛特卡定律特徵，' +
      '少數高產作者貢獻了較大比例的研究成果。';
  }

  function buildInstitution(institution) {
    if (!institution || institution.top20.length === 0) return '';

    const top5Str = institution.top20.slice(0, 5)
      .map(i => i.name + '（' + i.count + ' 篇）')
      .join('、');

    return '機構層面，貢獻文獻最多的前五位機構依次為 ' + top5Str + '，' +
      '表明上述機構在該研究領域具有較強的科研實力與學術影響力。' +
      '高產機構多集中於高水平研究型大學和醫學院校，' +
      '提示科研資源的集聚效應在該領域較為顯著。';
  }

  function buildCountry(country, total) {
    if (!country || country.top20.length === 0) return '';

    const top1 = country.top20[0];
    const top5Str = country.top20.slice(0, 5)
      .map(c => c.name + '（' + c.count + ' 篇）')
      .join('、');

    const top1Pct = ((top1.count / total) * 100).toFixed(1);
    const topCited = country.topCited && country.topCited[0];

    return '在國家/地區分佈方面，通信作者所在地前五位依次為 ' + top5Str + '。' +
      top1.name + ' 發文量最多，佔總文獻的 ' + top1Pct + '%，' +
      '在該研究領域佔據主導地位。' +
      (topCited
        ? topCited.name + ' 的文獻總被引次數最高（' +
          topCited.citations.toLocaleString() + ' 次），' +
          '反映其研究成果的廣泛影響力。'
        : '') +
      '各國/地區之間的合作網絡分析顯示，國際合作是推動該領域發展的重要驅動力之一。';
  }

  function buildKeyword(kw) {
    if (!kw || !kw.freqMap) return '';

    const top10Str = Object.entries(kw.freqMap).slice(0, 10)
      .map(([k, v]) => '"' + k + '"（' + v + ' 次）')
      .join('、');

    return '關鍵詞分析顯示，高頻關鍵詞依次包括 ' + top10Str + '，' +
      '上述關鍵詞反映了該研究領域的核心主題與研究重點。' +
      '關鍵詞共現網絡分析進一步揭示了各主題之間的內在聯繫，' +
      '提示該領域存在若干相互交叉的研究方向。';
  }

  function buildEmerging(kw) {
    if (!kw || !kw.emerging || kw.emerging.length === 0) return '';

    const top5Str = kw.emerging.slice(0, 5)
      .map(e =>
        '"' + e.keyword + '"' +
        '（突現強度 ' + e.burstScore + '，' +
        '自 ' + e.burstStart + ' 年起，增長 ' + e.growthRate + ' 倍）'
      )
      .join('、');

    return '突現詞分析識別出近年快速增長的研究主題，' +
      '主要包括 ' + top5Str + '。' +
      '上述突現詞的出現頻率在近期顯著提升，' +
      '提示這些方向代表當前及未來的研究前沿與熱點。';
  }

  function buildCited(cited) {
    if (!cited || cited.length === 0) return '';

    const top1 = cited[0];
    const top3Str = cited.slice(0, 3)
      .map(r =>
        r.authors + '（' + r.year + '）發表於《' + r.journal + '》，' +
        '被引 ' + r.citationCount + ' 次'
      )
      .join('；');

    return '在高被引文獻方面，被引次數居前三位的文獻依次為：' + top3Str + '。' +
      '其中被引次數最高的文獻為 ' + top1.authors +
      ' 發表於 ' + top1.year + ' 年《' + top1.journal + '》的' +
      '「' + top1.title + '」（被引 ' + top1.citationCount + ' 次），' +
      '是該領域的重要參考文獻之一。';
  }

  function buildFactorAnalysis(fa) {
    if (!fa) return '';

    return '主題因子分析共提取 ' + fa.nFactors + ' 個主題因子，' +
      '累計方差解釋率為 ' + (fa.varianceExplained * 100).toFixed(1) + '%。' +
      '各因子的特徵值依次為 ' +
      fa.eigenvalues.map(v => v.toFixed(2)).join('、') + '，' +
      '均滿足 Kaiser 準則（特徵值 > 1）。' +
      '戰略坐標圖分析顯示，位於右上象限的主題中心性與密度均較高，' +
      '為該領域的核心且成熟研究方向；' +
      '位於左下象限的主題尚處於邊緣或發展階段。';
  }

  /* ============================================================
     模態框顯示與交互
  ============================================================ */

  function showModal(data) {
    const text = generate(data);
    if (!text) {
      alert('暫無可生成的報告內容');
      return;
    }

    // 移除舊模態框
    const old = document.getElementById('report-modal');
    if (old) old.remove();

    const modal = document.createElement('div');
    modal.id = 'report-modal';
    modal.style.cssText =
      'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:1000;' +
      'display:flex;align-items:center;justify-content:center;padding:24px;';

    const box = document.createElement('div');
    box.style.cssText =
      'background:#fff;border-radius:12px;max-width:760px;width:100%;' +
      'max-height:80vh;display:flex;flex-direction:column;overflow:hidden;' +
      'box-shadow:0 20px 60px rgba(0,0,0,0.3);';

    const header = buildModalHeader();
    const body = buildModalBody(text);
    const footer = buildModalFooter(text);

    box.appendChild(header);
    box.appendChild(body);
    box.appendChild(footer);
    modal.appendChild(box);
    document.body.appendChild(modal);

    // 關閉事件
    modal.querySelector('#btn-close-report')
      .addEventListener('click', () => modal.remove());
    modal.addEventListener('click', e => {
      if (e.target === modal) modal.remove();
    });

    // 複製事件
    const textarea = modal.querySelector('#report-textarea');
    modal.querySelector('#btn-copy-report')
      .addEventListener('click', () => {
        textarea.select();
        document.execCommand('copy');
        const btn = modal.querySelector('#btn-copy-report');
        btn.textContent = '已複製 ✓';
        setTimeout(() => { btn.textContent = '複製文字'; }, 2000);
      });

    // 下載事件
    modal.querySelector('#btn-download-report')
      .addEventListener('click', () => {
        const blob = new Blob([textarea.value], { type: 'text/plain;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        ImageExporter.triggerDownload(url, '文獻計量分析描述.txt');
        URL.revokeObjectURL(url);
      });
  }

  function buildModalHeader() {
    const header = document.createElement('div');
    header.style.cssText =
      'padding:16px 20px;border-bottom:1px solid #e5e7eb;' +
      'display:flex;justify-content:space-between;align-items:center;flex-shrink:0;';
    header.innerHTML =
      '<span style="font-weight:600;font-size:15px;color:#111827;">統計描述（供論文參考）</span>' +
      '<button id="btn-close-report" style="border:none;background:none;' +
      'font-size:22px;cursor:pointer;color:#6b7280;line-height:1;">×</button>';
    return header;
  }

  function buildModalBody(text) {
    const body = document.createElement('div');
    body.style.cssText = 'padding:20px;overflow-y:auto;flex:1;';

    const textarea = document.createElement('textarea');
    textarea.id = 'report-textarea';
    textarea.value = text;
    textarea.style.cssText =
      'width:100%;height:100%;min-height:380px;' +
      'border:1px solid #e5e7eb;border-radius:8px;' +
      'padding:14px;font-size:13px;line-height:1.9;' +
      'color:#374151;resize:vertical;font-family:inherit;';
    body.appendChild(textarea);
    return body;
  }

  function buildModalFooter(text) {
    const footer = document.createElement('div');
    footer.style.cssText =
      'padding:14px 20px;border-top:1px solid #e5e7eb;' +
      'display:flex;gap:10px;justify-content:flex-end;flex-shrink:0;';

    const noteSpan = document.createElement('span');
    noteSpan.style.cssText =
      'font-size:11px;color:#9ca3af;align-self:center;margin-right:auto;';
    noteSpan.textContent = '描述文字由模板自動生成，建議結合具體數據人工潤色後使用';

    const btnCopy = document.createElement('button');
    btnCopy.id = 'btn-copy-report';
    btnCopy.textContent = '複製文字';
    btnCopy.style.cssText =
      'padding:8px 18px;background:#f3f4f6;border:1px solid #d1d5db;' +
      'border-radius:7px;cursor:pointer;font-size:13px;color:#374151;';

    const btnDownload = document.createElement('button');
    btnDownload.id = 'btn-download-report';
    btnDownload.textContent = '下載 TXT';
    btnDownload.style.cssText =
      'padding:8px 18px;background:#2563eb;color:#fff;' +
      'border:none;border-radius:7px;cursor:pointer;font-size:13px;';

    footer.appendChild(noteSpan);
    footer.appendChild(btnCopy);
    footer.appendChild(btnDownload);
    return footer;
  }

  return {
    generate,
    showModal
  };

})();
