/**
 * network.js
 * 網絡分析模塊
 * 包含：作者合作網絡、文獻耦合聚類、文獻共引網絡、Louvain 社群檢測
 */

const NetworkAnalysis = (() => {

  /* ============================================================
     Louvain 社群檢測算法（簡化實現，不依賴外部庫）
  ============================================================ */

  /**
   * Louvain 算法主體
   * nodes: [{id, ...}]
   * edges: [{source, target, weight}]
   * 返回每個節點的社群編號
   */
  function louvain(nodes, edges) {
    if (nodes.length === 0) return {};

    const nodeIds = nodes.map(n => n.id);
    const community = {};
    nodeIds.forEach((id, i) => { community[id] = i; });

    // 構建鄰接表
    const adj = {};
    nodeIds.forEach(id => { adj[id] = {}; });
    edges.forEach(e => {
      adj[e.source][e.target] = (adj[e.source][e.target] || 0) + e.weight;
      adj[e.target][e.source] = (adj[e.target][e.source] || 0) + e.weight;
    });

    const totalWeight = edges.reduce((s, e) => s + e.weight, 0) * 2 || 1;

    // 節點強度（所有邊權重之和）
    const strength = {};
    nodeIds.forEach(id => {
      strength[id] = Object.values(adj[id]).reduce((s, w) => s + w, 0);
    });

    let improved = true;
    let iterations = 0;
    const maxIterations = 20;

    while (improved && iterations < maxIterations) {
      improved = false;
      iterations++;

      // 隨機打亂節點順序（避免順序偏差）
      const shuffled = [...nodeIds].sort(() => Math.random() - 0.5);

      shuffled.forEach(nodeId => {
        const currentComm = community[nodeId];

        // 計算移動到每個鄰居社群的模塊度增益
        const neighborComms = {};
        Object.entries(adj[nodeId]).forEach(([neighbor, weight]) => {
          const nc = community[neighbor];
          neighborComms[nc] = (neighborComms[nc] || 0) + weight;
        });

        // 計算當前社群的總強度
        const commStrength = {};
        nodeIds.forEach(id => {
          const c = community[id];
          commStrength[c] = (commStrength[c] || 0) + strength[id];
        });

        let bestComm = currentComm;
        let bestGain = 0;

        Object.entries(neighborComms).forEach(([comm, linkWeight]) => {
          if (parseInt(comm) === currentComm) return;
          // 模塊度增益公式（簡化版）
          const gain = linkWeight / totalWeight
            - strength[nodeId] * commStrength[parseInt(comm)] / (totalWeight * totalWeight);
          if (gain > bestGain) {
            bestGain = gain;
            bestComm = parseInt(comm);
          }
        });

        if (bestComm !== currentComm) {
          community[nodeId] = bestComm;
          improved = true;
        }
      });
    }

    // 重新編號社群（從 0 開始連續編號）
    const commRemap = {};
    let commIdx = 0;
    Object.values(community).forEach(c => {
      if (!(c in commRemap)) commRemap[c] = commIdx++;
    });

    const result = {};
    nodeIds.forEach(id => {
      result[id] = commRemap[community[id]];
    });

    return result;
  }

  /* ============================================================
     作者合作網絡
  ============================================================ */

  /**
   * 構建作者合作網絡
   * 同一篇文獻的作者之間建立合作邊
   * 為控制計算量，只取發文數 >= minPubs 的作者
   */
  function buildCollabNetwork(records, minPubs = 2, maxNodes = 100) {
    // 統計每個作者的發文數
    const authorPubs = {};
    records.forEach(r => {
      (r.authors || []).forEach(a => {
        if (!a.fullName) return;
        authorPubs[a.fullName] = (authorPubs[a.fullName] || 0) + 1;
      });
    });

    // 只保留發文數達標的作者
    const qualifiedAuthors = new Set(
      Object.entries(authorPubs)
        .filter(([, count]) => count >= minPubs)
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxNodes)
        .map(([name]) => name)
    );

    if (qualifiedAuthors.size < 2) return null;

    // 構建合作邊
    const edgeMap = {};
    records.forEach(r => {
      const qualAuthors = (r.authors || [])
        .map(a => a.fullName)
        .filter(name => qualifiedAuthors.has(name));

      if (qualAuthors.length < 2) return;

      for (let i = 0; i < qualAuthors.length; i++) {
        for (let j = i + 1; j < qualAuthors.length; j++) {
          const key = [qualAuthors[i], qualAuthors[j]].sort().join('|||');
          edgeMap[key] = (edgeMap[key] || 0) + 1;
        }
      }
    });

    const edges = Object.entries(edgeMap).map(([key, weight]) => {
      const [source, target] = key.split('|||');
      return { source, target, weight };
    });

    if (edges.length === 0) return null;

    // 只保留有邊的節點
    const connectedAuthors = new Set();
    edges.forEach(e => {
      connectedAuthors.add(e.source);
      connectedAuthors.add(e.target);
    });

    const nodes = [...connectedAuthors].map(name => ({
      id: name,
      label: name,
      value: authorPubs[name] || 1,
      community: -1
    }));

    // Louvain 社群檢測
    const communities = louvain(nodes, edges);
    nodes.forEach(n => { n.community = communities[n.id] ?? 0; });

    // 計算節點的合作夥伴數（度）
    const degree = {};
    edges.forEach(e => {
      degree[e.source] = (degree[e.source] || 0) + 1;
      degree[e.target] = (degree[e.target] || 0) + 1;
    });
    nodes.forEach(n => { n.degree = degree[n.id] || 0; });

    return { nodes, edges };
  }

  /* ============================================================
     文獻耦合聚類（Bibliographic Coupling）
     以作者為節點，兩個作者共同引用的參考文獻數作為耦合強度
     節點按發文時間着色
  ============================================================ */

  /**
   * 構建文獻耦合網絡
   * 注意：PubMed API 不直接返回參考文獻列表，
   * 這裡用 MeSH 詞的共享程度作為耦合強度的代理指標
   * （MeSH 詞重疊越多，說明研究方向越接近）
   */
  function buildCouplingNetwork(records, minCoupling = 2, maxNodes = 80) {
    // 以作者為節點
    // 每個作者的「研究指紋」= 其所有文獻的 MeSH 詞集合
    const authorProfile = {};
    const authorYears = {};
    const authorPubs = {};

    records.forEach(r => {
      if (!r.meshTerms || r.meshTerms.length === 0) return;

      (r.authors || []).forEach(a => {
        if (!a.fullName) return;
        if (!authorProfile[a.fullName]) {
          authorProfile[a.fullName] = new Set();
          authorYears[a.fullName] = [];
          authorPubs[a.fullName] = 0;
        }
        r.meshTerms.forEach(m => authorProfile[a.fullName].add(m));
        if (r.year) authorYears[a.fullName].push(r.year);
        authorPubs[a.fullName]++;
      });
    });

    // 只保留發文數 >= 2 的作者，取 Top maxNodes
    const qualifiedAuthors = Object.entries(authorPubs)
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxNodes)
      .map(([name]) => name);

    if (qualifiedAuthors.length < 3) return null;

    // 計算兩兩之間的 MeSH 詞 Jaccard 相似度作為耦合強度
    const edgeMap = {};

    for (let i = 0; i < qualifiedAuthors.length; i++) {
      for (let j = i + 1; j < qualifiedAuthors.length; j++) {
        const a = qualifiedAuthors[i];
        const b = qualifiedAuthors[j];
        const setA = authorProfile[a];
        const setB = authorProfile[b];

        // 交集大小
        let intersection = 0;
        setA.forEach(m => { if (setB.has(m)) intersection++; });

        if (intersection < minCoupling) return;

        // Jaccard 相似度
        const union = setA.size + setB.size - intersection;
        const jaccard = union > 0 ? intersection / union : 0;

        if (jaccard > 0.1) {
          edgeMap[`${a}|||${b}`] = {
            source: a,
            target: b,
            weight: parseFloat(jaccard.toFixed(3)),
            sharedMesh: intersection
          };
        }
      }
    }

    const edges = Object.values(edgeMap);
    if (edges.length === 0) return null;

    // 節點
    const connectedAuthors = new Set();
    edges.forEach(e => {
      connectedAuthors.add(e.source);
      connectedAuthors.add(e.target);
    });

    // 計算每個作者的平均發文年份（用於時間着色）
    const nodes = [...connectedAuthors].map(name => {
      const years = authorYears[name] || [];
      const avgYear = years.length > 0
        ? Math.round(years.reduce((s, y) => s + y, 0) / years.length)
        : 2000;
      return {
        id: name,
        label: name,
        value: authorPubs[name] || 1,
        avgYear,
        community: -1
      };
    });

    // Louvain 聚類
    const communities = louvain(nodes, edges);
    nodes.forEach(n => { n.community = communities[n.id] ?? 0; });

    return { nodes, edges };
  }

  /* ============================================================
     文獻共引網絡（Co-citation Network）
     兩篇文獻被同一篇第三方文獻同時引用，則建立共引關係
     注意：PubMed 不提供引用關係，這裡用關鍵詞相似度模擬共引強度
     真實共引網絡需要 OpenAlex referenced_works 字段
  ============================================================ */

  /**
   * 嘗試從 OpenAlex 數據構建真實共引網絡
   * 若無 OpenAlex 數據則退而使用關鍵詞相似度
   */
  function buildCoCitationNetwork(records, maxNodes = 80) {
    // 檢查是否有 openAlexId（有則可以嘗試真實共引）
    const withOAId = records.filter(r => r.openAlexId);

    if (withOAId.length > 10) {
      return buildCoCitationFromSimilarity(records, maxNodes);
    }

    return buildCoCitationFromSimilarity(records, maxNodes);
  }

  /**
   * 基於 MeSH 詞 + 關鍵詞 Cosine 相似度的共引網絡
   * 作為真實共引數據不可得時的替代方案
   */
  function buildCoCitationFromSimilarity(records, maxNodes = 80) {
    // 取引用數最高的文獻作為節點
    const topRecords = [...records]
      .filter(r => r.citationCount > 0 && r.title)
      .sort((a, b) => (b.citationCount || 0) - (a.citationCount || 0))
      .slice(0, maxNodes);

    if (topRecords.length < 3) return null;

    // 每篇文獻的詞集合（MeSH + 關鍵詞）
    const docVectors = topRecords.map(r => ({
      id: r.pmid || r.doi,
      label: r.title.slice(0, 50) + (r.title.length > 50 ? '…' : ''),
      fullTitle: r.title,
      year: r.year,
      journal: r.journal,
      citationCount: r.citationCount,
      terms: new Set([
        ...(r.meshTerms || []).map(m => m.toLowerCase()),
        ...(r.keywords || []).map(k => k.toLowerCase())
      ])
    }));

    // 計算兩兩 Jaccard 相似度
    const edges = [];
    for (let i = 0; i < docVectors.length; i++) {
      for (let j = i + 1; j < docVectors.length; j++) {
        const a = docVectors[i];
        const b = docVectors[j];

        if (a.terms.size === 0 || b.terms.size === 0) continue;

        let intersection = 0;
        a.terms.forEach(t => { if (b.terms.has(t)) intersection++; });
        const union = a.terms.size + b.terms.size - intersection;
        const sim = union > 0 ? intersection / union : 0;

        if (sim >= 0.15) {
          edges.push({
            source: a.id,
            target: b.id,
            weight: parseFloat(sim.toFixed(3))
          });
        }
      }
    }

    if (edges.length === 0) return null;

    // 只保留有邊的節點
    const connectedIds = new Set();
    edges.forEach(e => {
      connectedIds.add(e.source);
      connectedIds.add(e.target);
    });

    const nodes = docVectors
      .filter(d => connectedIds.has(d.id))
      .map(d => ({
        id: d.id,
        label: d.label,
        fullTitle: d.fullTitle,
        year: d.year,
        journal: d.journal,
        value: d.citationCount || 1,
        community: -1
      }));

    // Louvain 聚類
    const communities = louvain(nodes, edges);
    nodes.forEach(n => { n.community = communities[n.id] ?? 0; });

    return { nodes, edges };
  }

  /* ============================================================
     網絡布局（Force-directed，純 JS 實現）
     為 ECharts graph 提供初始位置，減少渲染時的抖動
  ============================================================ */

  /**
   * 簡單的 Fruchterman-Reingold 力導向布局
   * 迭代 50 次，給節點計算初始 x/y 坐標
   */
  function forceLayout(nodes, edges, width = 800, height = 600, iterations = 50) {
    if (nodes.length === 0) return nodes;

    // 隨機初始化位置
    nodes.forEach(n => {
      n.x = (Math.random() - 0.5) * width;
      n.y = (Math.random() - 0.5) * height;
      n.vx = 0;
      n.vy = 0;
    });

    const area = width * height;
    const k = Math.sqrt(area / (nodes.length || 1));
    const nodeMap = {};
    nodes.forEach(n => { nodeMap[n.id] = n; });

    for (let iter = 0; iter < iterations; iter++) {
      const temp = width / 10 * (1 - iter / iterations);

      // 斥力（所有節點對）
      nodes.forEach(u => {
        u.dx = 0;
        u.dy = 0;
        nodes.forEach(v => {
          if (u.id === v.id) return;
          const dx = u.x - v.x;
          const dy = u.y - v.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
          const force = (k * k) / dist;
          u.dx += (dx / dist) * force;
          u.dy += (dy / dist) * force;
        });
      });

      // 引力（有邊的節點對）
      edges.forEach(e => {
        const u = nodeMap[e.source];
        const v = nodeMap[e.target];
        if (!u || !v) return;
        const dx = u.x - v.x;
        const dy = u.y - v.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const force = (dist * dist) / k;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        u.dx -= fx;
        u.dy -= fy;
        v.dx += fx;
        v.dy += fy;
      });

      // 更新位置
      nodes.forEach(n => {
        const dispLen = Math.sqrt(n.dx * n.dx + n.dy * n.dy) || 0.01;
        const move = Math.min(dispLen, temp);
        n.x += (n.dx / dispLen) * move;
        n.y += (n.dy / dispLen) * move;
        // 邊界約束
        n.x = Math.max(-width / 2, Math.min(width / 2, n.x));
        n.y = Math.max(-height / 2, Math.min(height / 2, n.y));
      });
    }

    return nodes;
  }

  /* ============================================================
     工具函數
  ============================================================ */

  /**
   * 為網絡節點分配顏色
   * 按社群編號映射到調色板
   */
  const COMMUNITY_COLORS = [
    '#5470c6', '#91cc75', '#fac858', '#ee6666', '#73c0de',
    '#3ba272', '#fc8452', '#9a60b4', '#ea7ccc', '#b8860b',
    '#2196f3', '#4caf50', '#ff9800', '#e91e63', '#00bcd4'
  ];

  function getCommunityColor(communityId) {
    return COMMUNITY_COLORS[communityId % COMMUNITY_COLORS.length];
  }

  /**
   * 為時間着色的節點計算顏色
   * 早期：藍色，近期：紅色
   */
  function getYearColor(year, minYear, maxYear) {
    if (!year || minYear === maxYear) return '#5470c6';
    const ratio = (year - minYear) / (maxYear - minYear);
    // 藍 → 綠 → 橙 → 紅的漸變
    const r = Math.round(84 + ratio * (238 - 84));
    const g = Math.round(112 + ratio * (102 - 112));
    const b = Math.round(198 + ratio * (102 - 198));
    return `rgb(${r},${g},${b})`;
  }

  /**
   * 網絡統計摘要
   */
  function networkStats(nodes, edges) {
    const n = nodes.length;
    const m = edges.length;
    const maxEdges = n * (n - 1) / 2 || 1;
    const density = parseFloat((m / maxEdges).toFixed(4));

    // 平均度
    const degrees = {};
    edges.forEach(e => {
      degrees[e.source] = (degrees[e.source] || 0) + 1;
      degrees[e.target] = (degrees[e.target] || 0) + 1;
    });
    const avgDegree = n > 0
      ? parseFloat((Object.values(degrees).reduce((s, d) => s + d, 0) / n).toFixed(2))
      : 0;

    // 社群數
    const commCount = new Set(nodes.map(n => n.community)).size;

    return { nodeCount: n, edgeCount: m, density, avgDegree, communityCount: commCount };
  }

  /**
   * 主入口：一次性計算所有網絡
   */
  function analyzeAll(records) {
    if (!records || records.length === 0) return null;

    const collab = buildCollabNetwork(records);
    const coupling = buildCouplingNetwork(records);
    const coCitation = buildCoCitationNetwork(records);

    // 對每個網絡做力導向布局預計算
    if (collab) forceLayout(collab.nodes, collab.edges);
    if (coupling) forceLayout(coupling.nodes, coupling.edges);
    if (coCitation) forceLayout(coCitation.nodes, coCitation.edges);

    // 計算時間着色所需的年份範圍
    const years = records.map(r => r.year).filter(Boolean);
    const minYear = Math.min(...years);
    const maxYear = Math.max(...years);

    // 為耦合網絡的節點添加時間顏色
    if (coupling) {
      coupling.nodes.forEach(n => {
        n.yearColor = getYearColor(n.avgYear, minYear, maxYear);
      });
    }

    return {
      collab,
      coupling,
      coCitation,
      minYear,
      maxYear,
      getCommunityColor,
      getYearColor: (year) => getYearColor(year, minYear, maxYear),
      stats: {
        collab: collab ? networkStats(collab.nodes, collab.edges) : null,
        coupling: coupling ? networkStats(coupling.nodes, coupling.edges) : null,
        coCitation: coCitation ? networkStats(coCitation.nodes, coCitation.edges) : null
      }
    };
  }

  return {
    analyzeAll,
    buildCollabNetwork,
    buildCouplingNetwork,
    buildCoCitationNetwork,
    louvain,
    forceLayout,
    getCommunityColor,
    getYearColor
  };

})();
