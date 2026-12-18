/**
 * keywords.js
 * 關鍵詞分析
 * 包含：詞頻統計、年度變化、突現詞、共現矩陣
 */

const KeywordAnalysis = (() => {

  // 停用詞表（文獻計量場景下需要過濾的無意義詞）
  const STOPWORDS = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to',
    'for', 'of', 'with', 'by', 'from', 'up', 'about', 'into', 'through',
    'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has',
    'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
    'may', 'might', 'must', 'can', 'this', 'that', 'these', 'those',
    'it', 'its', 'we', 'our', 'their', 'they', 'he', 'she', 'his', 'her',
    'study', 'studies', 'analysis', 'review', 'research', 'based',
    'using', 'used', 'use', 'including', 'results', 'methods', 'method',
    'conclusion', 'conclusions', 'objective', 'background', 'purpose',
    'patients', 'patient', 'cases', 'case', 'group', 'groups',
    'significant', 'significantly', 'associated', 'association',
    'compared', 'comparison', 'between', 'among', 'within', 'after',
    'before', 'during', 'however', 'also', 'well', 'new', 'high', 'low',
    'important', 'recent', 'clinical', 'effect', 'effects', 'role',
    'type', 'types', 'level', 'levels', 'factor', 'factors',
    'increase', 'increased', 'decrease', 'decreased', 'change', 'changes'
  ]);

  /**
   * 主入口
   */
  function analyze(records) {
    if (!records || records.length === 0) return null;

    // 提取並標準化所有關鍵詞
    const { kwByDoc, allYears } = extractKeywords(records);

    // 詞頻統計
    const freqMap = calcFrequency(kwByDoc);

    // 詞頻年度變化
    const trendData = calcTrend(kwByDoc, allYears, freqMap);

    // 突現詞（趨勢主題）
    const emerging = detectEmerging(kwByDoc, allYears);

    // 共現矩陣（供主題網絡和因子分析使用）
    const coMatrix = buildCoMatrix(kwByDoc, freqMap, 100);

    return {
      freqMap,       // { keyword: count }
      wordcloudData, // [{name, value}] 供詞雲使用
      treemapData,   // ECharts treemap 格式
      trendData,     // 年度詞頻變化
      emerging,      // 突現詞列表
      coMatrix,      // 共現矩陣
      allYears
    };

    function wordcloudData() {} // 佔位，下面重新賦值
  }

  /**
   * 從記錄中提取關鍵詞
   * 優先級：MeSH 詞 > 作者關鍵詞 > OpenAlex concepts
   * 每篇文獻返回一個關鍵詞數組，並記錄年份
   */
  function extractKeywords(records) {
    const allYears = [...new Set(
      records.map(r => r.year).filter(Boolean)
    )].sort((a, b) => a - b);

    const kwByDoc = records.map(r => {
      const kws = new Set();

      // MeSH 詞優先（最規範）
      ;(r.meshTerms || []).forEach(k => {
        const norm = normalizeKeyword(k);
        if (norm) kws.add(norm);
      });

      // 作者關鍵詞
      ;(r.keywords || []).forEach(k => {
        const norm = normalizeKeyword(k);
        if (norm) kws.add(norm);
      });

      return {
        year: r.year,
        keywords: [...kws],
        pmid: r.pmid,
        doi: r.doi
      };
    }).filter(d => d.keywords.length > 0);

    return { kwByDoc, allYears };
  }

  /**
   * 關鍵詞標準化
   * 小寫、去首尾空格、過濾停用詞、過濾過短的詞
   */
  function normalizeKeyword(kw) {
    if (!kw) return '';
    const norm = kw.toLowerCase().trim()
      // 去掉括號內容（如 "cancer (disease)" → "cancer"）
      .replace(/\s*\([^)]*\)/g, '')
      .trim();

    if (norm.length < 3) return '';
    if (STOPWORDS.has(norm)) return '';
    // 過濾純數字
    if (/^\d+$/.test(norm)) return '';

    return norm;
  }

  /**
   * 計算詞頻
   * 返回按頻次降序排列的 Map
   */
  function calcFrequency(kwByDoc) {
    const freq = {};
    kwByDoc.forEach(doc => {
      doc.keywords.forEach(kw => {
        freq[kw] = (freq[kw] || 0) + 1;
      });
    });

    // 按頻次降序排列
    return Object.fromEntries(
      Object.entries(freq).sort((a, b) => b[1] - a[1])
    );
  }

  /**
   * 生成詞雲數據
   * wordcloud2.js 需要 [{name, value}] 格式
   */
  function buildWordcloudData(freqMap, topN = 150) {
    return Object.entries(freqMap)
      .slice(0, topN)
      .map(([name, value]) => ({ name, value }));
  }

  /**
   * 生成 Treemap 數據
   * ECharts treemap 需要 [{name, value, children}] 格式
   * 這裡按首字母分組作為父節點
   */
  function buildTreemapData(freqMap, topN = 80) {
    const groups = {};
    Object.entries(freqMap).slice(0, topN).forEach(([kw, count]) => {
      const letter = kw[0].toUpperCase();
      if (!groups[letter]) groups[letter] = [];
      groups[letter].push({ name: kw, value: count });
    });

    return Object.entries(groups)
      .map(([letter, children]) => ({
        name: letter,
        value: children.reduce((s, c) => s + c.value, 0),
        children
      }))
      .sort((a, b) => b.value - a.value);
  }

  /**
   * 計算詞頻年度變化
   * 取 Top 10 關鍵詞，計算每年出現次數
   */
  function calcTrend(kwByDoc, allYears, freqMap, topN = 10) {
    const topKws = Object.keys(freqMap).slice(0, topN);

    // 初始化矩陣
    const matrix = {};
    topKws.forEach(kw => {
      matrix[kw] = {};
      allYears.forEach(y => { matrix[kw][y] = 0; });
    });

    kwByDoc.forEach(doc => {
      if (!doc.year) return;
      doc.keywords.forEach(kw => {
        if (matrix[kw] && doc.year in matrix[kw]) {
          matrix[kw][doc.year]++;
        }
      });
    });

    return {
      keywords: topKws,
      years: allYears,
      // series[i] = topKws[i] 每年的頻次數組
      series: topKws.map(kw => allYears.map(y => matrix[kw][y] || 0))
    };
  }

  /**
   * 突現詞檢測
   * 算法：比較後 1/3 時間段與前 1/3 時間段的詞頻增長率
   * 增長率高且近年頻次足夠的詞視為突現詞
   */
  function detectEmerging(kwByDoc, allYears, topN = 20) {
    if (allYears.length < 4) return [];

    const n = allYears.length;
    const earlyYears = new Set(allYears.slice(0, Math.floor(n / 3)));
    const recentYears = new Set(allYears.slice(Math.ceil(n * 2 / 3)));

    const earlyFreq = {};
    const recentFreq = {};

    kwByDoc.forEach(doc => {
      if (!doc.year) return;
      doc.keywords.forEach(kw => {
        if (earlyYears.has(doc.year)) {
          earlyFreq[kw] = (earlyFreq[kw] || 0) + 1;
        }
        if (recentYears.has(doc.year)) {
          recentFreq[kw] = (recentFreq[kw] || 0) + 1;
        }
      });
    });

    const results = [];
    const recentDocCount = kwByDoc.filter(d => recentYears.has(d.year)).length || 1;

    Object.entries(recentFreq).forEach(([kw, recentCount]) => {
      // 近期出現次數需達到一定閾值（避免噪音詞）
      if (recentCount < Math.max(3, recentDocCount * 0.01)) return;

      const earlyCount = earlyFreq[kw] || 0;
      // 增長率：近期頻次 / (早期頻次 + 1)
      const growthRate = recentCount / (earlyCount + 1);

      // 突現強度：增長率 × log(近期頻次)
      const burstScore = growthRate * Math.log(recentCount + 1);

      results.push({
        keyword: kw,
        recentCount,
        earlyCount,
        growthRate: parseFloat(growthRate.toFixed(2)),
        burstScore: parseFloat(burstScore.toFixed(3)),
        // 起始突現年份（近期首次出現或頻次超過閾值的年份）
        burstStart: findBurstStart(kwByDoc, kw, allYears)
      });
    });

    return results
      .sort((a, b) => b.burstScore - a.burstScore)
      .slice(0, topN);
  }

  /** 找到關鍵詞突現的起始年份 */
  function findBurstStart(kwByDoc, kw, allYears) {
    // 計算每年頻次
    const yearFreq = {};
    allYears.forEach(y => { yearFreq[y] = 0; });
    kwByDoc.forEach(doc => {
      if (doc.year && yearFreq[doc.year] !== undefined) {
        if (doc.keywords.includes(kw)) yearFreq[doc.year]++;
      }
    });

    // 找到頻次開始持續上升的年份
    const counts = allYears.map(y => yearFreq[y]);
    for (let i = counts.length - 2; i >= 0; i--) {
      if (counts[i] < counts[i + 1] && counts[i + 1] > 1) {
        return allYears[i + 1];
      }
    }
    return allYears[allYears.length - 1];
  }

  /**
   * 構建關鍵詞共現矩陣
   * 兩個關鍵詞在同一篇文獻中出現即算一次共現
   * topN：只取頻次最高的 N 個詞構建矩陣（控制計算量）
   */
  function buildCoMatrix(kwByDoc, freqMap, topN = 100) {
    const topKws = Object.keys(freqMap).slice(0, topN);
    const kwIndex = {};
    topKws.forEach((kw, i) => { kwIndex[kw] = i; });

    // 初始化 N×N 矩陣
    const matrix = Array.from({ length: topN }, () => new Array(topN).fill(0));

    kwByDoc.forEach(doc => {
      // 只保留 topN 範圍內的關鍵詞
      const docKws = doc.keywords.filter(kw => kw in kwIndex);
      if (docKws.length < 2) return;

      // 兩兩組合計數
      for (let i = 0; i < docKws.length; i++) {
        for (let j = i + 1; j < docKws.length; j++) {
          const a = kwIndex[docKws[i]];
          const b = kwIndex[docKws[j]];
          matrix[a][b]++;
          matrix[b][a]++;
        }
      }
    });

    // 構建邊列表（過濾低共現次數的邊，減少網絡噪音）
    const minCoOccur = Math.max(2, Math.floor(kwByDoc.length * 0.005));
    const edges = [];
    for (let i = 0; i < topN; i++) {
      for (let j = i + 1; j < topN; j++) {
        if (matrix[i][j] >= minCoOccur) {
          edges.push({
            source: topKws[i],
            target: topKws[j],
            weight: matrix[i][j]
          });
        }
      }
    }

    // 節點列表（只保留有邊的節點）
    const connectedKws = new Set();
    edges.forEach(e => {
      connectedKws.add(e.source);
      connectedKws.add(e.target);
    });

    const nodes = topKws
      .filter(kw => connectedKws.has(kw))
      .map(kw => ({
        id: kw,
        label: kw,
        value: freqMap[kw],
        // 社群檢測用的初始標籤（後面在 network.js 中做 Louvain 聚類）
        community: -1
      }));

    return { nodes, edges, matrix, keywords: topKws };
  }

  /**
   * 主題因子分析
   * 對共現矩陣做主成分分析（PCA），降維到 2D
   * 用於戰略坐標圖：x軸=中心性，y軸=密度
   */
  function calcStrategicMap(coMatrix, freqMap) {
    const { nodes, edges, keywords } = coMatrix;
    if (nodes.length < 4) return null;

    // 計算每個節點的度中心性（Degree Centrality）
    const degree = {};
    nodes.forEach(n => { degree[n.id] = 0; });
    edges.forEach(e => {
      degree[e.source] = (degree[e.source] || 0) + e.weight;
      degree[e.target] = (degree[e.target] || 0) + e.weight;
    });

    // 用 Louvain-like 簡單聚類（按共現強度貪心分組）
    const clusters = greedyCluster(nodes, edges);

    // 計算每個聚類的中心性和密度
    const clusterStats = {};
    clusters.forEach(({ clusterId, keywords: clusterKws }) => {
      // 中心性：聚類內關鍵詞的平均度中心性
      const centrality = clusterKws.reduce((s, kw) => s + (degree[kw] || 0), 0)
        / clusterKws.length;

      // 密度：聚類內部邊權重之和 / 可能的最大邊數
      const internalEdges = edges.filter(
        e => clusterKws.includes(e.source) && clusterKws.includes(e.target)
      );
      const maxEdges = clusterKws.length * (clusterKws.length - 1) / 2 || 1;
      const density = internalEdges.reduce((s, e) => s + e.weight, 0) / maxEdges;

      // 聚類的代表詞（頻次最高的詞）
      const representative = clusterKws.sort(
        (a, b) => (freqMap[b] || 0) - (freqMap[a] || 0)
      )[0];

      clusterStats[clusterId] = {
        clusterId,
        keywords: clusterKws,
        representative,
        centrality: parseFloat(centrality.toFixed(3)),
        density: parseFloat(density.toFixed(3)),
        size: clusterKws.reduce((s, kw) => s + (freqMap[kw] || 0), 0)
      };
    });

    return Object.values(clusterStats);
  }

  /**
   * 貪心聚類
   * 簡化的社群檢測，不依賴外部庫
   */
  function greedyCluster(nodes, edges) {
    // 按邊權重降序排列
    const sortedEdges = [...edges].sort((a, b) => b.weight - a.weight);

    const belong = {};
    nodes.forEach(n => { belong[n.id] = n.id; }); // 初始每個節點自成一組

    let clusterCount = 0;
    const maxClusters = Math.min(8, Math.floor(nodes.length / 3));

    sortedEdges.forEach(edge => {
      const ca = belong[edge.source];
      const cb = belong[edge.target];
      if (ca !== cb) {
        // 合並兩個聚類（取較小 ID 的那個）
        const newId = ca < cb ? ca : cb;
        const oldId = ca < cb ? cb : ca;
        Object.keys(belong).forEach(node => {
          if (belong[node] === oldId) belong[node] = newId;
        });
      }
    });

    // 重新編號聚類
    const clusterMap = {};
    let idx = 0;
    Object.values(belong).forEach(id => {
      if (!(id in clusterMap)) clusterMap[id] = idx++;
    });

    // 整理成數組格式
    const result = {};
    nodes.forEach(n => {
      const cid = clusterMap[belong[n.id]];
      if (!result[cid]) result[cid] = { clusterId: cid, keywords: [] };
      result[cid].keywords.push(n.id);
    });

    return Object.values(result);
  }

  /**
   * 主題演化分析
   * 將時間軸分成若干段，每段內做聚類，
   * 追蹤關鍵詞在不同時間段的歸屬變化
   */
  function calcTopicEvolution(kwByDoc, allYears, segments = 4) {
    if (allYears.length < segments) return null;

    const segSize = Math.ceil(allYears.length / segments);
    const timeSlices = [];

    for (let i = 0; i < segments; i++) {
      const sliceYears = new Set(allYears.slice(i * segSize, (i + 1) * segSize));
      const sliceLabel = `${allYears[i * segSize]}–${allYears[Math.min((i + 1) * segSize - 1, allYears.length - 1)]}`;

      // 該時間段的文獻
      const sliceDocs = kwByDoc.filter(d => sliceYears.has(d.year));

      // 該時間段的詞頻
      const sliceFreq = {};
      sliceDocs.forEach(doc => {
        doc.keywords.forEach(kw => {
          sliceFreq[kw] = (sliceFreq[kw] || 0) + 1;
        });
      });

      // 取 Top 15 關鍵詞
      const topKws = Object.entries(sliceFreq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([kw, count]) => ({ kw, count }));

      timeSlices.push({ label: sliceLabel, topKws, sliceFreq });
    }

    // 構建桑基圖數據
    // 追蹤在相鄰時間段都出現的關鍵詞
    const sankeyNodes = [];
    const sankeyLinks = [];
    const nodeSet = new Set();

    timeSlices.forEach((slice, si) => {
      slice.topKws.forEach(({ kw }) => {
        const nodeId = `${kw}__${si}`;
        if (!nodeSet.has(nodeId)) {
          sankeyNodes.push({ name: nodeId, label: kw, timeSlice: si });
          nodeSet.add(nodeId);
        }
      });
    });

    for (let si = 0; si < timeSlices.length - 1; si++) {
      const currKws = new Set(timeSlices[si].topKws.map(d => d.kw));
      const nextKws = new Set(timeSlices[si + 1].topKws.map(d => d.kw));

      currKws.forEach(kw => {
        if (nextKws.has(kw)) {
          sankeyLinks.push({
            source: `${kw}__${si}`,
            target: `${kw}__${si + 1}`,
            value: timeSlices[si].sliceFreq[kw] || 1
          });
        }
      });
    }

    return {
      timeSlices,
      sankeyNodes,
      sankeyLinks,
      segmentLabels: timeSlices.map(s => s.label)
    };
  }

  /**
   * 對外暴露的完整分析入口
   * 返回圖表模塊直接可用的數據
   */
  function analyzeAll(records) {
    if (!records || records.length === 0) return null;

    const { kwByDoc, allYears } = extractKeywords(records);
    const freqMap = calcFrequency(kwByDoc);

    const wordcloudData = buildWordcloudData(freqMap, 150);
    const treemapData = buildTreemapData(freqMap, 80);
    const trendData = calcTrend(kwByDoc, allYears, freqMap, 10);
    const emerging = detectEmerging(kwByDoc, allYears, 20);
    const coMatrix = buildCoMatrix(kwByDoc, freqMap, 100);
    const strategicMap = calcStrategicMap(coMatrix, freqMap);
    const topicEvolution = calcTopicEvolution(kwByDoc, allYears, 4);

    return {
      freqMap,
      wordcloudData,
      treemapData,
      trendData,
      emerging,
      coMatrix,
      strategicMap,
      topicEvolution,
      allYears
    };
  }

  return {
    analyzeAll,
    normalizeKeyword,
    buildCoMatrix,
    calcStrategicMap,
    calcTopicEvolution,
    greedyCluster
  };

})();
