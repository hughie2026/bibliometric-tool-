/**
 * topics.js
 * 主題分析模塊
 * 職責：
 * 1. 作為 keywords.js 中主題相關函數的統一出口
 * 2. 提供額外的 LDA 風格主題詞分組（純 JS 實現，不依賴外部庫）
 * 3. 提供主題標籤自動命名
 * 4. 提供主題相似度計算（供主題演化桑基圖使用）
 */

const TopicAnalysis = (() => {

  /* ============================================================
     1. 從 keywords.js 橋接核心函數
        main.js 和圖表模塊統一從 TopicAnalysis 取主題數據
  ============================================================ */

  /**
   * 主入口
   * 在 KeywordAnalysis.analyzeAll() 的結果基礎上，
   * 補充 LDA 風格主題詞分組和主題標籤
   */
  function analyze(records, keywordResult) {
    if (!records || !keywordResult) return null;

    const { coMatrix, freqMap, allYears, kwByDoc } = unpackKeywordResult(keywordResult);

    // LDA 風格主題詞分組（補充戰略坐標圖沒有的詳細詞列表）
    const ldaTopics = runLDA(coMatrix, freqMap, allYears);

    // 主題標籤自動命名
    if (ldaTopics) {
      ldaTopics.forEach(topic => {
        topic.label = autoLabel(topic.topWords);
      });
    }

    // 主題間相似度矩陣（供主題演化桑基圖計算跨時段連接強度）
    const topicSimilarity = ldaTopics
      ? calcTopicSimilarity(ldaTopics)
      : null;

    return {
      ldaTopics,
      topicSimilarity,
      // 直接透傳 keywords.js 已計算的結果，
      // 保證 main.js 只需訪問 TopicAnalysis 即可獲取所有主題數據
      coMatrix,
      strategicMap: keywordResult.strategicMap,
      topicEvolution: keywordResult.topicEvolution,
      emerging: keywordResult.emerging,
      allYears
    };
  }

  /** 從 keywordResult 中安全取出內部數據 */
  function unpackKeywordResult(kr) {
    return {
      coMatrix: kr.coMatrix || null,
      freqMap: kr.freqMap || {},
      allYears: kr.allYears || [],
      kwByDoc: null   // keywords.js 內部未對外暴露 kwByDoc，用 coMatrix 代替
    };
  }

  /* ============================================================
     2. LDA 風格主題詞分組
        算法：在共現矩陣上做 NMF（非負矩陣分解）近似
        不依賴任何外部庫，純矩陣迭代實現
  ============================================================ */

  /**
   * 近似 NMF：V ≈ W × H
   * V: n×n 共現矩陣（輸入）
   * W: n×k 文檔-主題矩陣
   * H: k×n 主題-詞矩陣（每行是一個主題的詞分佈）
   * k: 主題數
   */
  function runLDA(coMatrix, freqMap, allYears, k) {
    if (!coMatrix || !coMatrix.matrix || coMatrix.keywords.length < 6) {
      return null;
    }

    const keywords = coMatrix.keywords;
    const n = keywords.length;
    const V = coMatrix.matrix;

    // 自動確定主題數：min(8, floor(sqrt(n/2)))
    const nTopics = k || Math.max(2, Math.min(8, Math.floor(Math.sqrt(n / 2))));

    // 隨機初始化 W（n×k）和 H（k×n），值域 (0, 1)
    function randMatrix(rows, cols) {
      return Array.from({ length: rows }, () =>
        Array.from({ length: cols }, () => Math.random() * 0.5 + 0.1)
      );
    }

    let W = randMatrix(n, nTopics);
    let H = randMatrix(nTopics, n);

    const eps = 1e-10;
    const iterations = 60;

    for (let iter = 0; iter < iterations; iter++) {
      // 更新 H：H ← H ⊙ (Wᵀ·V) / (Wᵀ·W·H + ε)
      const WtV = matMul(transpose(W), V, nTopics, n, n);
      const WtWH = matMul(matMul(transpose(W), W, nTopics, nTopics, n), H, nTopics, n, n);
      for (let t = 0; t < nTopics; t++) {
        for (let j = 0; j < n; j++) {
          H[t][j] = Math.max(eps, H[t][j] * WtV[t][j] / (WtWH[t][j] + eps));
        }
      }

      // 更新 W：W ← W ⊙ (V·Hᵀ) / (W·H·Hᵀ + ε)
      const VHt = matMul(V, transpose(H), n, nTopics, n);
      const WHHt = matMul(matMul(W, H, n, n, nTopics), transpose(H), n, nTopics, n);
      for (let i = 0; i < n; i++) {
        for (let t = 0; t < nTopics; t++) {
          W[i][t] = Math.max(eps, W[i][t] * VHt[i][t] / (WHHt[i][t] + eps));
        }
      }
    }

    // 從 H 矩陣提取每個主題的 Top 詞
    const topics = [];
    for (let t = 0; t < nTopics; t++) {
      // 對該主題的詞按權重降序排列
      const wordScores = keywords.map((kw, i) => ({
        kw,
        score: H[t][i],
        freq: freqMap[kw] || 0
      }));
      wordScores.sort((a, b) => b.score - a.score);

      const topWords = wordScores.slice(0, 10).map(w => w.kw);
      const totalWeight = wordScores.reduce((s, w) => s + w.score, 0) || 1;

      // 每個詞歸屬於權重最大的主題
      topics.push({
        topicId: t,
        topWords,
        topWordScores: wordScores.slice(0, 10).map(w => ({
          kw: w.kw,
          score: parseFloat((w.score / totalWeight).toFixed(4)),
          freq: w.freq
        })),
        label: '',   // 由 autoLabel 填充
        size: wordScores.filter(w => w.score > wordScores[0].score * 0.1).length
      });
    }

    // 過濾空主題
    return topics.filter(t => t.topWords.length > 0);
  }

  /* ============================================================
     3. 矩陣運算工具（純 JS，不依賴 numpy）
  ============================================================ */

  /** 矩陣乘法：A(r×p) × B(p×c) → result(r×c) */
  function matMul(A, B, r, c, p) {
    const result = Array.from({ length: r }, () => new Array(c).fill(0));
    for (let i = 0; i < r; i++) {
      for (let k = 0; k < p; k++) {
        if (A[i][k] === 0) continue;
        for (let j = 0; j < c; j++) {
          result[i][j] += A[i][k] * B[k][j];
        }
      }
    }
    return result;
  }

  /** 矩陣轉置 */
  function transpose(M) {
    if (!M || M.length === 0) return [];
    const rows = M.length;
    const cols = M[0].length;
    return Array.from({ length: cols }, (_, j) =>
      Array.from({ length: rows }, (_, i) => M[i][j])
    );
  }

  /* ============================================================
     4. 主題標籤自動命名
        取前兩個高頻詞拼接作為主題標籤
  ============================================================ */

  function autoLabel(topWords) {
    if (!topWords || topWords.length === 0) return '未命名主題';
    if (topWords.length === 1) return capitalize(topWords[0]);

    const w1 = capitalize(topWords[0]);
    const w2 = capitalize(topWords[1]);

    // 如果兩個詞加起來不超過 30 字符，直接拼接
    if ((w1 + ' / ' + w2).length <= 30) {
      return w1 + ' / ' + w2;
    }
    return w1;
  }

  function capitalize(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  /* ============================================================
     5. 主題間相似度矩陣
        兩個主題的 Top 詞集合的 Jaccard 相似度
  ============================================================ */

  function calcTopicSimilarity(topics) {
    const n = topics.length;
    const matrix = Array.from({ length: n }, () => new Array(n).fill(0));

    for (let i = 0; i < n; i++) {
      matrix[i][i] = 1.0;
      const setI = new Set(topics[i].topWords);
      for (let j = i + 1; j < n; j++) {
        const setJ = new Set(topics[j].topWords);
        let intersection = 0;
        setI.forEach(w => { if (setJ.has(w)) intersection++; });
        const union = setI.size + setJ.size - intersection;
        const sim = union > 0 ? parseFloat((intersection / union).toFixed(3)) : 0;
        matrix[i][j] = sim;
        matrix[j][i] = sim;
      }
    }

    return {
      matrix,
      labels: topics.map(t => t.label || t.topWords[0])
    };
  }

  /* ============================================================
     6. 主題詞表格數據
        供「主題分析」標籤下的文字說明使用
  ============================================================ */

  function buildTopicTable(ldaTopics) {
    if (!ldaTopics) return [];
    return ldaTopics.map(t => ({
      id: t.topicId + 1,
      label: t.label,
      topWords: t.topWords.slice(0, 8).join('、'),
      size: t.size
    }));
  }

  /* ============================================================
     公開接口
  ============================================================ */

  return {
    analyze,
    runLDA,
    autoLabel,
    calcTopicSimilarity,
    buildTopicTable
  };

})();
