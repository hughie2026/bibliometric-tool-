/**
 * main.js
 * 檢索主流程：PubMed → OpenAlex 補充 → 分析 → Pyodide 因子分析 → 渲染
 * 依賴：ProgressUI、SearchUI、Dashboard（需在此文件之前加載）
 * 依賴：ComputeWorkerClient.js（Worker 通信封裝）
 */

(() => {

  let currentData = null;
  let isSearching = false;

  const btnSearch       = document.getElementById('btn-search');
  const btnExample      = document.getElementById('btn-example');
  const btnClear        = document.getElementById('btn-clear');
  const btnExportReport = document.getElementById('btn-export-report');

  /* ============================================================
     事件綁定
  ============================================================ */

  if (btnExample) {
    btnExample.addEventListener('click', SearchUI.fillExample);
  }

  if (btnClear) {
    btnClear.addEventListener('click', () => {
      currentData = null;
      isSearching = false;
      SearchUI.setSearching(false);
      ProgressUI.clearAlerts();
      ProgressUI.hide();
      ExportManager.setData(null);
      Dashboard.clearAll();
    });
  }

  if (btnExportReport) {
    btnExportReport.addEventListener('click', () => {
      if (currentData) ExportManager.showReport();
    });
  }

  if (btnSearch) {
    btnSearch.addEventListener('click', runSearch);
  }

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

    const maxResults  = SearchUI.getMaxResults();
    const useOpenAlex = SearchUI.getUseOpenAlex();

    isSearching = true;
    SearchUI.setSearching(true);
    ProgressUI.clearAlerts();
    ProgressUI.show();
    Dashboard.showEmpty();

    try {

      /* ----------------------------------------------------------------
         階段 1：PubMed 檢索
      ---------------------------------------------------------------- */
      ProgressUI.setProgress('正在連接 PubMed…', 2);

      let pubmedRecords = [];
      let pubmedTotal   = 0;

      try {
        const pubmedResult = await PubMedAPI.search(
          query,
          maxResults,
          (stage, fetched, total) => {
            if (stage === 'esearch') {
              ProgressUI.setProgress('PubMed 檢索式解析完成，準備獲取記錄…', 5);
            } else {
              ProgressUI.setProgress(
                'PubMed 獲取中：' + fetched + ' / ' + total + ' 篇',
                5 + (fetched / (total || 1)) * 40
              );
            }
          }
        );
        pubmedRecords = pubmedResult.records;
        pubmedTotal   = pubmedResult.total;

        ProgressUI.showInfo(
          'PubMed 共找到 ' + pubmedTotal + ' 篇，' +
          '已獲取 ' + pubmedRecords.length + ' 篇' +
          (pubmedTotal > maxResults ? '（已達設定上限）' : '') + '。'
        );
      } catch (e) {
        throw new Error('PubMed 檢索失敗：' + e.message);
      }

      /* ----------------------------------------------------------------
         階段 2：OpenAlex 補充引用數
      ---------------------------------------------------------------- */
      let records = pubmedRecords;

      if (useOpenAlex && pubmedRecords.length > 0) {
        ProgressUI.setProgress('正在從 OpenAlex 補充引用數據…', 48);

        try {
          records = await OpenAlexAPI.enrichRecords(
            pubmedRecords,
            (processed, total) => {
              ProgressUI.setProgress(
                'OpenAlex 補充中：' + processed + ' / ' + total + ' 篇',
                48 + (processed / (total || 1)) * 20
              );
            }
          );

          /* ----------------------------------------------------------------
             階段 3：OpenAlex 補充交叉學科文獻
          ---------------------------------------------------------------- */
          ProgressUI.setProgress('正在補充交叉學科文獻…', 70);

          const existingDois = records.map(r => r.doi).filter(Boolean);
          const suppMax      = Math.min(500, Math.floor(maxResults * 0.1));

          const suppRecords = await OpenAlexAPI.searchSupplementary(
            query,
            existingDois,
            suppMax,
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
              'PubMed ' + pubmedRecords.length + ' 篇 + ' +
              'OpenAlex 補充 ' + suppRecords.length + ' 篇，' +
              '去重後共 ' + records.length + ' 篇。'
            );
          }

        } catch (e) {
          // OpenAlex 失敗不阻斷主流程，僅提示
          ProgressUI.showInfo(
            'OpenAlex 補充失敗（' + e.message + '），' +
            '繼續使用 PubMed 數據（引用數可能不完整）。'
          );
        }
      }

      /* ----------------------------------------------------------------
         階段 4：基礎統計分析
      ---------------------------------------------------------------- */
      ProgressUI.setProgress('正在計算基礎統計指標…', 78);
      await tick();

      const basicResult = BasicAnalysis.analyze(records);
      if (!basicResult) throw new Error('分析失敗：文獻記錄為空');

      /* ----------------------------------------------------------------
         階段 5：關鍵詞分析（主線程同步）
         然後把共現矩陣構建移到 Worker
      ---------------------------------------------------------------- */
      ProgressUI.setProgress('正在分析關鍵詞與主題…', 83);
      await tick();

      const keywordResult = KeywordAnalysis.analyzeAll(records);

      // 嘗試把共現矩陣構建移到 Worker（大數據集下有明顯提速）
      if (keywordResult && keywordResult.freqMap) {
        try {
          const kwByDoc = records.map(r => ({
            year: r.year,
            keywords: [
              ...(r.meshTerms  || []),
              ...(r.keywords   || [])
            ]
            .map(k => KeywordAnalysis.normalizeKeyword(k))
            .filter(Boolean)
          })).filter(d => d.keywords.length > 0);

          const workerCoMatrix = await ComputeWorker.buildCoMatrix(
            kwByDoc,
            keywordResult.freqMap,
            100
          );

          if (workerCoMatrix) {
            keywordResult.coMatrix = workerCoMatrix;
          }
        } catch (e) {
          console.warn('Worker 共現矩陣構建失敗，使用主線程結果：', e);
        }
      }

      /* ----------------------------------------------------------------
         階段 5b：LDA / NMF 主題分組（TopicAnalysis，主線程）
      ---------------------------------------------------------------- */
      const topicResult = TopicAnalysis.analyze(records, keywordResult);
      if (topicResult && topicResult.ldaTopics) {
        keywordResult.ldaTopics       = topicResult.ldaTopics;
        keywordResult.topicSimilarity = topicResult.topicSimilarity;
      }

      /* ----------------------------------------------------------------
         階段 5c：Pyodide 真實因子分析（失敗自動回退）
      ---------------------------------------------------------------- */
      try {
        ProgressUI.setProgress(
          '正在加載因子分析引擎（首次約 10 MB，之後有緩存）…', 85
        );

        const py     = await loadPyodide();
        const pyCode = await (await fetch('pyodide/analysis.py')).text();
        py.runPython(pyCode);

        const co = keywordResult.coMatrix;
        if (co && co.matrix && co.keywords.length >= 4) {
          const freqList = co.keywords.map(k => keywordResult.freqMap[k] || 1);

          const payload = JSON.stringify({
            keywords : co.keywords,
            freq     : freqList,
            matrix   : co.matrix
          });

          const runFA    = py.globals.get('factor_analysis');
          const faResult = JSON.parse(runFA(payload));

          if (faResult && faResult.clusters && faResult.clusters.length > 0) {
            // 用真實 PCA + Varimax 結果覆蓋純 JS 聚類結果
            keywordResult.strategicMap   = faResult.clusters;
            keywordResult.factorAnalysis = {
              nFactors          : faResult.nFactors,
              eigenvalues       : faResult.eigenvalues,
              varianceExplained : faResult.varianceExplained
            };
            ProgressUI.showInfo(
              '主題因子分析完成：提取 ' + faResult.nFactors +
              ' 個主題因子，累計方差解釋率 ' +
              (faResult.varianceExplained * 100).toFixed(1) + '%。'
            );
          }
        }
      } catch (e) {
        // Pyodide 加載失敗（本地 file:// 或網絡問題）時靜默回退
        console.warn('Pyodide 因子分析跳過，使用內置聚類回退：', e);
      }

      /* ----------------------------------------------------------------
         階段 6：網絡分析
         主線程構建節點和邊，然後把 Louvain + 力導向佈局移到 Worker
      ---------------------------------------------------------------- */
      ProgressUI.setProgress('正在構建網絡圖…', 88);
      await tick();

      const networkResult = NetworkAnalysis.analyzeAll(records);

      if (networkResult) {
        const nets = [
          { key: 'collab',     label: '作者合作' },
          { key: 'coupling',   label: '文獻耦合' },
          { key: 'coCitation', label: '文獻共引' }
        ];

        for (const { key, label } of nets) {
          const net = networkResult[key];
          if (!net || !net.nodes || net.nodes.length === 0) continue;

          ProgressUI.setProgress('Worker 計算 ' + label + ' 網絡佈局…', 89);

          try {
            // Louvain 社群檢測（Worker）
            const communities = await ComputeWorker.louvain(net.nodes, net.edges);
            if (communities) {
              net.nodes.forEach(n => {
                n.community = (communities[n.id] !== undefined)
                  ? communities[n.id]
                  : 0;
              });
            }

            // 力導向佈局（Worker）
            const layoutResult = await ComputeWorker.forceLayout(
              net.nodes, net.edges, 800, 600, 50
            );
            if (layoutResult) {
              const posMap = {};
              layoutResult.forEach(p => { posMap[p.id] = p; });
              net.nodes.forEach(n => {
                if (posMap[n.id]) {
                  n.x = posMap[n.id].x;
                  n.y = posMap[n.id].y;
                }
              });
            }
          } catch (e) {
            console.warn('Worker 網絡計算失敗，使用主線程結果（' + label + '）：', e);
          }
        }

        // 為耦合網絡節點補充時間顏色（依賴 minYear/maxYear，主線程計算）
        if (networkResult.coupling && networkResult.coupling.nodes) {
          networkResult.coupling.nodes.forEach(n => {
            n.yearColor = NetworkAnalysis.getYearColor(
              n.avgYear,
              networkResult.minYear,
              networkResult.maxYear
            );
          });
        }
      }

      /* ----------------------------------------------------------------
         保存當前數據
      ---------------------------------------------------------------- */
      currentData = {
        records,
        basic    : basicResult,
        keywords : keywordResult,
        network  : networkResult,
        query,
        fetchedAt: new Date().toLocaleString()
      };

      ExportManager.setData(currentData);

      /* ----------------------------------------------------------------
         階段 7：渲染所有圖表
      ---------------------------------------------------------------- */
      ProgressUI.setProgress('正在渲染圖表…', 92);
      await tick();

      Dashboard.renderAll(currentData);

      /* ----------------------------------------------------------------
         完成
      ---------------------------------------------------------------- */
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

  /**
   * 讓瀏覽器渲染一幀
   * 在每個計算密集階段之間調用，避免長任務阻塞 UI 更新
   */
  function tick() {
    return new Promise(resolve => setTimeout(resolve, 20));
  }

})();
