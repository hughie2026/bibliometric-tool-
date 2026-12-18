/**
 * dashboard.js
 * 結果展示區：標籤切換、結果顯示/清除、全部圖表渲染調度
 */

const Dashboard = (() => {

  const resultsArea = document.getElementById('results-area');
  const emptyState = document.getElementById('empty-state');
  const btnClear = document.getElementById('btn-clear');
  const btnExportReport = document.getElementById('btn-export-report');

  /* ============================================================
     標籤切換
  ============================================================ */

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');

      const panel = document.getElementById(btn.dataset.tab);
      if (panel) panel.classList.add('active');

      // 切換到網絡標籤時觸發 resize，確保隱藏期間初始化的圖表尺寸正確
      if (btn.dataset.tab === 'tab-network') {
        setTimeout(() => NetworkCharts.resizeAll(), 100);
      }
    });
  });

  /* ============================================================
     顯示 / 清除結果
  ============================================================ */

  function showResults() {
    if (resultsArea) resultsArea.style.display = 'block';
    if (emptyState) emptyState.style.display = 'none';
    if (btnClear) btnClear.style.display = 'inline-block';
    if (btnExportReport) btnExportReport.style.display = 'inline-block';
  }

  function showEmpty() {
    if (resultsArea) resultsArea.style.display = 'none';
    if (emptyState) emptyState.style.display = 'block';
    if (btnClear) btnClear.style.display = 'none';
    if (btnExportReport) btnExportReport.style.display = 'none';
  }

  /** 清除全部結果與圖表實例 */
  function clearAll() {
    showEmpty();
    BasicCharts.disposeAll();
    NetworkCharts.disposeAll();
    // 詞雲是原生 canvas，disposeAll 覆蓋不到，手動清空
    const wc = document.getElementById('chart-wordcloud');
    if (wc && wc.getContext) {
      const ctx = wc.getContext('2d');
      ctx.clearRect(0, 0, wc.width, wc.height);
    }
    // Three-Field Plot 是 D3 生成的 SVG
    const tf = document.getElementById('chart-threefield');
    if (tf) tf.innerHTML = '';
  }

  /* ============================================================
     渲染總調度
  ============================================================ */

  function renderAll(data) {
    const { basic, keywords, network, records } = data;

    /* ---- 摘要卡片 ---- */
    BasicCharts.renderSummaryCards('summary-cards', basic.summary);

    /* ---- 基礎統計 ---- */
    BasicCharts.renderAnnual('chart-annual', basic.annual);
    ThreeFieldChart.render('chart-threefield', records, 15);

    /* ---- 期刊 ---- */
    BasicCharts.renderDistBar('chart-journal-dist', basic.journal.top20);
    BasicCharts.renderTimeHeatmap('chart-journal-time', basic.journal.timeMatrix);

    /* ---- 作者 ---- */
    BasicCharts.renderDistBar('chart-author-dist', basic.author.top20);
    BasicCharts.renderTimeHeatmap('chart-author-time', basic.author.timeMatrix);

    /* ---- 機構 ---- */
    BasicCharts.renderDistBar('chart-inst-dist', basic.institution.top20);
    BasicCharts.renderTimeHeatmap('chart-inst-time', basic.institution.timeMatrix);

    /* ---- 國家 ---- */
    BasicCharts.renderDistBar('chart-country-dist', basic.country.top20);
    BasicCharts.renderTimeStackedBar('chart-country-time', basic.country.timeMatrix);
    BasicCharts.renderDistBar('chart-country-cited', basic.country.topCited.map(c => ({
      name: c.name,
      count: c.citations,
      avgCitations: c.avgCitations
    })));

    /* ---- 關鍵詞 ---- */
    if (keywords) {
      BasicCharts.renderWordcloud('chart-wordcloud', keywords.wordcloudData);
      BasicCharts.renderTreemap('chart-keyword-tree', keywords.treemapData);
      BasicCharts.renderKeywordTrend('chart-keyword-trend', keywords.trendData);
    }

    /* ---- 主題 ---- */
    if (keywords) {
      BasicCharts.renderEmerging('chart-emerging', keywords.emerging, keywords.allYears);
      if (keywords.coMatrix) {
        NetworkCharts.renderCoOccurNetwork('chart-cooccur', keywords.coMatrix, keywords.freqMap);
      }
      if (keywords.topicEvolution) {
        BasicCharts.renderTopicEvolution('chart-topic-evo', keywords.topicEvolution);
      }
      if (keywords.strategicMap) {
        BasicCharts.renderStrategicMap('chart-strategic', keywords.strategicMap);
      }
    }

    /* ---- 網絡 ---- */
    if (network) {
      NetworkCharts.renderCollabNetwork('chart-collab', network.collab);
      NetworkCharts.renderCouplingNetwork('chart-coupling', network.coupling, network.minYear, network.maxYear);
      NetworkCharts.renderCoCitationNetwork('chart-cocitation', network.coCitation);
    }

    /* ---- 高被引文獻 ---- */
    BasicCharts.renderCitedTable('tbody-cited', basic.cited);

    /* ---- resize 自適應（ECharts 基礎圖） ---- */
    window.addEventListener('resize', () => {
      Object.values(echarts.instances || {}).forEach(c => {
        try { c.resize(); } catch (e) {}
      });
    });
  }

  return { showResults, showEmpty, clearAll, renderAll };

})();
