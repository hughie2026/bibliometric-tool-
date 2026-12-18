/**
 * main.js
 * 主控制器：串聯所有模塊
 * 檢索 → 分析 → 渲染 → 導出
 */

(() => {

  /* ============================================================
     狀態
  ============================================================ */

  let currentData = null;
  let isSearching = false;

  /* ============================================================
     DOM 引用
  ============================================================ */

  const queryInput     = document.getElementById('query-input');
  const maxResultsInput = document.getElementById('max-results');
  const extraSource    = document.getElementById('extra-source');
  const btnSearch      = document.getElementById('btn-search');
  const btnExample     = document.getElementById('btn-example');
  const btnClear       = document.getElementById('btn-clear');
  const btnExportReport = document.getElementById('btn-export-report');
  const progressWrap   = document.getElementById('progress-wrap');
  const progressLabel  = document.getElementById('progress-label');
  const progressPct    = document.getElementById('progress-pct');
  const progressFill   = document.getElementById('progress-fill');
  const alertError     = document.getElementById('alert-error');
  const alertInfo      = document.getElementById('alert-info');
  const resultsArea    = document.getElementById('results-area');
  const emptyState     = document.getElementById('empty-state');
  const summaryCards   = document.getElementById('summary-cards');

  /* ============================================================
     進度條控制
  ============================================================ */

  function setProgress(label, pct) {
    progressLabel.textContent = label;
    progressPct.textContent = Math.round(pct) + '%';
    progressFill.style.width = Math.round(pct) + '%';
  }

  function showProgress() {
    progressWrap.classList.add('active');
  }

  function hideProgress() {
    progressWrap.classList.remove('active');
    setProgress('', 0);
  }

  /* ============================================================
     提示控制
  ============================================================ */

  function showError(msg) {
    alertError.textContent = msg;
    alertError.classList.add('active');
    alertInfo.classList.remove('active');
  }

  function showInfo(msg) {
    alertInfo.textContent = msg;
    alertInfo.classList.add('active');
    alertError.classList.remove('active');
  }

  function clearAlerts() {
    alertError.classList.remove('active');
    alertInfo.classList.remove('active');
  }

  /* ============================================================
     標籤切換
  ============================================================ */

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      const panel = document.getElementById(btn.dataset.tab);
      if (panel) {
        panel.classList.add('active');
        // 切換到網絡分析標籤時觸發 resize，確保圖表尺寸正確
        if (btn.dataset.tab === 'tab-network') {
          setTimeout(() => NetworkCharts.resizeAll(), 100);
        }
      }
    });
  });

  /* ============================================================
     示例檢索式
  ============================================================ */

  btnExample.addEventListener('click', () => {
    queryInput.value =
      '("machine learning"[Title/Abstract] OR "deep learning"[Title/Abstract] ' +
      'OR "artificial intelligence"[Title/Abstract]) ' +
      'AND "neoplasms"[MeSH Terms] ' +
      'AND ("2018"[dp] : "2024"[dp]) ' +
      'AND "humans"[MeSH Terms]';
  });

  /* ============================================================
     清除結果
  ============================================================ */

  btnClear.addEventListener('click', () => {
    currentData = null;
    isSearching = false;
    resultsArea.style.display = 'none';
    emptyState.style.display = 'block';
    btnClear.style.display = 'none';
    btnExportReport.style.display = 'none';
    btnSearch.disabled = false;
    btnSearch.textContent = '開始檢索與分析';
    clearAlerts();
    hideProgress();
    BasicCharts.disposeAll();
    NetworkCharts.disposeAll();
    ExportManager.setData(null);
  });

  /* ============================================================
     導出報告
  ============================================================ */

  btnExportReport.addEventListener('click', () => {
    if (currentData) ExportManager.showReport(currentData);
  });

  /* ============================================================
     主檢索流程
  ============================================================ */

  btnSearch.addEventListener('click', async () => {
    if (isSearching) return;

    const query = queryInput.value.trim();
    if (!query) {
      showError('請輸入檢索式');
      return;
    }

    const maxResults = parseInt(maxResultsInput.value, 10) || 5000;
    const useOpenAlex = extraSource.value === 'openalex';

    isSearching = true;
    btnSearch.disabled = true;
    btnSearch.textContent = '檢索中…';
    clearAlerts();
    showProgress();
    resultsArea.style.display = 'none';
    emptyState.style.display = 'none';

    try {
      /* ---- 階段 1：PubMed 檢索 ---- */
      setProgress('正在連接 PubMed…', 2);

      let pubmedRecords = [];
      let pubmedTotal = 0;

      try {
        const pubmedResult = await PubMedAPI.search(
          query,
          maxResults,
          (stage, fetched, total) => {
            if (stage === 'esearch') {
              setProgress('PubMed 檢索式解析完成，準備獲取記錄…', 5);
            } else {
              const pct = 5 + (fetched / total) * 40;
              setProgress(
                'PubMed 獲取中：' + fetched + ' / ' + total + ' 篇',
                pct
              );
            }
          }
        );
        pubmedRecords = pubmedResult.records;
        pubmedTotal = pubmedResult.total;
        showInfo(
          'PubMed 共找到 ' + pubmedTotal + ' 篇，' +
          '已獲取 ' + pubmedRecords.length + ' 篇' +
          (pubmedTotal > maxResults ? '（已達設定上限）' : '') + '。'
        );
      } catch (e) {
        throw new Error('PubMed 檢索失敗：' + e.message);
      }

      /* ---- 階段 2：OpenAlex 補充引用數 ---- */
      let records = pubmedRecords;

      if (useOpenAlex && pubmedRecords.length > 0) {
        setProgress('正在從 OpenAlex 補充引用數據…', 48);

        try {
          records = await OpenAlexAPI.enrichRecords(
            pubmedRecords,
            (processed, total) => {
              const pct = 48 + (processed / total) * 20;
              setProgress(
                'OpenAlex 補充中：' + processed + ' / ' + total + ' 篇',
                pct
              );
            }
          );

          /* ---- 階段 3：OpenAlex 補充交叉學科文獻 ---- */
          setProgress('正在補充交叉學科文獻…', 70);

          const existingDois = records.map(r => r.doi).filter(Boolean);
          const suppMax = Math.min(500, Math.floor(maxResults * 0.1));

          const suppRecords = await OpenAlexAPI.searchSupplementary(
            query,
            existingDois,
            suppMax,
            (fetched, total) => {
              const pct = 70 + (fetched / (total || 1)) * 8;
              setProgress('補充交叉學科文獻：' + fetched + ' 篇', pct);
            }
          );

          if (suppRecords.length > 0) {
            records = OpenAlexAPI.mergeRecords(records, suppRecords);
            showInfo(
              'PubMed ' + pubmedRecords.length + ' 篇 + ' +
              'OpenAlex 補充 ' + suppRecords.length + ' 篇，' +
              '去重後共 ' + records.length + ' 篇。'
            );
          }
        } catch (e) {
          // OpenAlex 失敗不阻斷主流程，只顯示警告
          showInfo(
            'OpenAlex 補充失敗（' + e.message + '），' +
            '繼續使用 PubMed 數據（引用數可能不完整）。'
          );
        }
      }

      /* ---- 階段 4：基礎統計分析 ---- */
      setProgress('正在計算基礎統計指標…', 78);
      await tick();

      const basicResult = BasicAnalysis.analyze(records);
      if (!basicResult) throw new Error('分析失敗：文獻記錄為空');

      /* ---- 階段 5：關鍵詞與主題分析 ---- */
      setProgress('正在分析關鍵詞與主題…', 83);
      await tick();

      const keywordResult = KeywordAnalysis.analyzeAll(records);

      /* ---- 階段 6：網絡分析 ---- */
      setProgress('正在構建網絡圖…', 88);
      await tick();

      const networkResult = NetworkAnalysis.analyzeAll(records);

      /* ---- 保存當前數據 ---- */
      currentData = {
        records,
        basic: basicResult,
        keywords: keywordResult,
        network: networkResult,
        query,
        fetchedAt: new Date().toLocaleString()
      };

      ExportManager.setData(currentData);

      /* ---- 階段 7：渲染所有圖表 ---- */
      setProgress('正在渲染圖表…', 92);
      await tick();

      renderAll(currentData);

      /* ---- 完成 ---- */
      setProgress('完成', 100);
      await tick();
      hideProgress();

      resultsArea.style.display = 'block';
      btnClear.style.display = 'inline-block';
      btnExportReport.style.display = 'inline-block';
      clearAlerts();

    } catch (e) {
      hideProgress();
      showError(e.message || '未知錯誤，請檢查網絡連接後重試');
      emptyState.style.display = 'block';
      console.error(e);
    } finally {
      isSearching = false;
      btnSearch.disabled = false;
      btnSearch.textContent = '開始檢索與分析';
    }
  });

  /* ============================================================
     渲染總調度
  ============================================================ */

  function renderAll(data) {
    const { basic, keywords, network, records } = data;

    /* ---- 摘要卡片 ---- */
    BasicCharts.renderSummaryCards('summary-cards', basic.summary);

    /* ---- 基礎統計標籤 ---- */
    BasicCharts.renderAnnual('chart-annual', basic.annual);
    ThreeFieldChart.render('chart-threefield', records, 15);

    /* ---- 期刊標籤 ---- */
    BasicCharts.renderDistBar('chart-journal-dist', basic.journal.top20);
    BasicCharts.renderTimeHeatmap('chart-journal-time', basic.journal.timeMatrix);

    /* ---- 作者標籤 ---- */
    BasicCharts.renderDistBar('chart-author-dist', basic.author.top20);
    BasicCharts.renderTimeHeatmap('chart-author-time', basic.author.timeMatrix);

    /* ---- 機構標籤 ---- */
    BasicCharts.renderDistBar('chart-inst-dist', basic.institution.top20);
    BasicCharts.renderTimeHeatmap('chart-inst-time', basic.institution.timeMatrix);

    /* ---- 國家標籤 ---- */
    BasicCharts.renderDistBar('chart-country-dist', basic.country.top20);
    BasicCharts.renderTimeStackedBar('chart-country-time', basic.country.timeMatrix);
    BasicCharts.renderDistBar('chart-country-cited', basic.country.topCited.map(c => ({
      name: c.name,
      count: c.citations,
      avgCitations: c.avgCitations
    })));

    /* ---- 關鍵詞標籤 ---- */
    if (keywords) {
      BasicCharts.renderWordcloud('chart-wordcloud', keywords.wordcloudData);
      BasicCharts.renderTreemap('chart-keyword-tree', keywords.treemapData);
      BasicCharts.renderKeywordTrend('chart-keyword-trend', keywords.trendData);
    }

    /* ---- 主題標籤 ---- */
    if (keywords) {
      BasicCharts.renderEmerging(
        'chart-emerging',
        keywords.emerging,
        keywords.allYears
      );
      if (keywords.coMatrix) {
        NetworkCharts.renderCoOccurNetwork(
          'chart-cooccur',
          keywords.coMatrix,
          keywords.freqMap
        );
      }
      if (keywords.topicEvolution) {
        BasicCharts.renderTopicEvolution(
          'chart-topic-evo',
          keywords.topicEvolution
        );
      }
      if (keywords.strategicMap) {
        BasicCharts.renderStrategicMap(
          'chart-strategic',
          keywords.strategicMap
        );
      }
    }

    /* ---- 網絡標籤 ---- */
    if (network) {
      NetworkCharts.renderCollabNetwork(
        'chart-collab',
        network.collab
      );
      NetworkCharts.renderCouplingNetwork(
        'chart-coupling',
        network.coupling,
        network.minYear,
        network.maxYear
      );
      NetworkCharts.renderCoCitationNetwork(
        'chart-cocitation',
        network.coCitation
      );
    }

    /* ---- 高被引文獻標籤 ---- */
    BasicCharts.renderCitedTable('tbody-cited', basic.cited);

    /* ---- 窗口 resize 自適應 ---- */
    window.addEventListener('resize', () => {
      Object.values(echarts.instances || {}).forEach(c => {
        try { c.resize(); } catch (e) {}
      });
    });
  }

  /* ============================================================
     工具
  ============================================================ */

  /**
   * 讓瀏覽器渲染一幀，避免長任務阻塞 UI 更新
   * 在每個計算密集階段之間調用
   */
  function tick() {
    return new Promise(resolve => setTimeout(resolve, 20));
  }

  /* ============================================================
     全局 exportChart / exportCSV 函數
     供 index.html 中各按鈕的 onclick 直接調用
  ============================================================ */

  window.exportChart = function (domId) {
    ExportManager.exportChart(domId);
  };

  window.exportCSV = function (type) {
    ExportManager.exportCSV(type);
  };

})();
