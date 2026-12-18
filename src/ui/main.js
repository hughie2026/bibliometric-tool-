/**
 * main.js
 * 檢索主流程：PubMed → OpenAlex 補充 → 分析 → Pyodide 因子分析 → 渲染
 * UI 子模塊：ProgressUI、SearchUI、Dashboard
 */

(() => {

  let currentData = null;
  let isSearching = false;

  const btnSearch = document.getElementById('btn-search');
  const btnExample = document.getElementById('btn-example');
  const btnClear = document.getElementById('btn-clear');
  const btnExportReport = document.getElementById('btn-export-report');

  /* ============================================================
     事件綁定
  ============================================================ */

  if (btnExample) btnExample.addEventListener('click', SearchUI.fillExample);

  if (btnClear) btnClear.addEventListener('click', () => {
    currentData = null;
    isSearching = false;
    SearchUI.setSearching(false);
    ProgressUI.clearAlerts();
    ProgressUI.hide();
    ExportManager.setData(null);
    Dashboard.clearAll();
  });

  if (btnExportReport) btnExportReport.addEventListener('click', () => {
    if (currentData) ExportManager.showReport();
  });

  if (btnSearch) btnSearch.addEventListener('click', runSearch);

  /* ============================================================
     主檢索流程
  ============================================================ */

  async function runSearch() {
    if (isSearching) return;

    const query = SearchUI.getQuery();
    if (!query) {
      ProgressUI.showError('請輸入檢索式');
      return;
    }

    const maxResults = SearchUI.getMaxResults();
    const useOpenAlex = SearchUI.getUseOpenAlex();

    isSearching = true;
    SearchUI.setSearching(true);
    ProgressUI.clearAlerts();
    ProgressUI.show();
    Dashboard.showEmpty();

    try {
      /* ---- 階段 1：PubMed 檢索 ---- */
      ProgressUI.setProgress('正在連接 PubMed…', 2);

      let pubmedRecords = [];
      let pubmedTotal = 0;

      try {
        const pubmedResult = await PubMedAPI.search(query, maxResults, (stage, fetched, total) => {
          if (stage === 'esearch') {
            ProgressUI.setProgress('PubMed 檢索式解析完成，準備獲取記錄…', 5);
          } else {
            ProgressUI.setProgress(
              'PubMed 獲取中：' + fetched + ' / ' + total + ' 篇',
              5 + (fetched / total) * 40
            );
          }
        });
        pubmedRecords = pubmedResult.records;
        pubmedTotal = pubmedResult.total;
        ProgressUI.showInfo(
          'PubMed 共找到 ' + pubmedTotal + ' 篇，已獲取 ' + pubmedRecords.length + ' 篇' +
          (pubmedTotal > maxResults ? '（已達設定上限）' : '') + '。'
        );
      } catch (e) {
        throw new Error('PubMed 檢索失敗：' + e.message);
      }

      /* ---- 階段 2：OpenAlex 補充引用數 ---- */
      let records = pubmedRecords;

      if (useOpenAlex && pubmedRecords.length > 0) {
        ProgressUI.setProgress('正在從 OpenAlex 補充引用數據…', 48);

        try {
          records = await OpenAlexAPI.enrichRecords(pubmedRecords, (processed, total) => {
            ProgressUI.setProgress(
              'OpenAlex 補充中：' + processed + ' / ' + total + ' 篇',
              48 + (processed / total) * 20
            );
          });

          /* ---- 階段 3：補充交叉學科文獻 ---- */
          ProgressUI.setProgress('正在補充交叉學科文獻…', 70);

          const existingDois = records.map(r => r.doi).filter(Boolean);
          const suppMax = Math.min(500, Math.floor(maxResults * 0.1));

          const suppRecords = await OpenAlexAPI.searchSupplementary(
            query, existingDois, suppMax,
            (fetched, total) => {
              ProgressUI.setProgress(
                '補充交叉學科文獻：' + fetched + ' 篇',
                70 + (fetched / (total || 1)) * 8
              );
            }
          );

          if (suppRecords.length > 0) {
            records = OpenAlexAPI.mergeRecords(records, suppRecords);
            ProgressUI.showInfo(
              'PubMed ' + pubmedRecords.length + ' 篇 + OpenAlex 補充 ' +
              suppRecords.length + ' 篇，去重後共 ' + records.length + ' 篇。'
            );
          }
        } catch (e) {
          // OpenAlex 失敗不阻斷主流程
          ProgressUI.showInfo(
            'OpenAlex 補充失敗（' + e.message + '），繼續使用 PubMed 數據（引用數可能不完整）。'
          );
        }
      }

      /* ---- 階段 4：基礎統計 ---- */
      ProgressUI.setProgress('正在計算基礎統計指標…', 78);
      await tick();

      const basicResult = BasicAnalysis.analyze(records);
      if (!basicResult) throw new Error('分析失敗：文獻記錄為空');

      /* ---- 階段 5：關鍵詞與主題 ---- */
      ProgressUI.setProgress('正在分析關鍵詞與主題…', 83);
      await tick();

      const keywordResult = KeywordAnalysis.analyzeAll(records);

      const topicResult = TopicAnalysis.analyze(records, keywordResult);
      if (topicResult && topicResult.ldaTopics) {
        keywordResult.ldaTopics = topicResult.ldaTopics;
        keywordResult.topicSimilarity = topicResult.topicSimilarity;
      }

      /* ---- 階段 5b：Pyodide 真實因子分析（失敗自動回退） ---- */
      try {
        ProgressUI.setProgress('正在加載因子分析引擎（首次約 10MB，之後有緩存）…', 85);

        const py = await loadPyodide();
        const pyCode = await (await fetch('pyodide/analysis.py')).text();
        py.runPython(pyCode);

        const co = keywordResult.coMatrix;
        if (co && co.matrix && co.keywords.length >= 4) {
          const freqList = co.keywords.map(k => keywordResult.freqMap[k] || 1);
          const payload = JSON.stringify({
            keywords: co.keywords,
            freq: freqList,
            matrix: co.matrix
          });

          const runFA = py.globals.get('factor_analysis');
          const faResult = JSON.parse(runFA(payload));

          if (faResult && faResult.clusters && faResult.clusters.length > 0) {
            keywordResult.strategicMap = faResult.clusters;
            keywordResult.factorAnalysis = {
              nFactors: faResult.nFactors,
              eigenvalues: faResult.eigenvalues,
              varianceExplained: faResult.varianceExplained
            };
            ProgressUI.showInfo(
              '主題因子分析完成：提取 ' + faResult.nFactors +
              ' 個主題因子，累計方差解釋率 ' +
              (faResult.varianceExplained * 100).toFixed(1) + '%。'
            );
          }
        }
      } catch (e) {
        console.warn('Pyodide 因子分析跳過，使用內置聚類回退：', e);
      }

      /* ---- 階段 6：網絡分析 ---- */
      ProgressUI.setProgress('正在構建網絡圖…', 88);
      await tick();

      const networkResult = NetworkAnalysis.analyzeAll(records);

      /* ---- 保存數據 ---- */
      currentData = {
        records,
        basic: basicResult,
        keywords: keywordResult,
        network: networkResult,
        query,
        fetchedAt: new Date().toLocaleString()
      };
      ExportManager.setData(currentData);

      /* ---- 階段 7：渲染 ---- */
      ProgressUI.setProgress('正在渲染圖表…', 92);
      await tick();

      Dashboard.renderAll(currentData);

      /* ---- 完成 ---- */
      ProgressUI.setProgress('完成', 100);
      await tick();
      ProgressUI.hide();
      Dashboard.showResults();

    } catch (e) {
      ProgressUI.hide();
      ProgressUI.showError(e.message || '未知錯誤，請檢查網絡連接後重試');
      Dashboard.showEmpty();
      console.error(e);
    } finally {
      isSearching = false;
      SearchUI.setSearching(false);
    }
  }

  /* ============================================================
     工具
  ============================================================ */

  /** 讓瀏覽器渲染一幀，避免長任務阻塞 UI 更新 */
  function tick() {
    return new Promise(resolve => setTimeout(resolve, 20));
  }

})();
