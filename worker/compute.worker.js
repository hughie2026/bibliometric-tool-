/**
 * compute.worker.js
 * Web Worker：在後台線程執行計算密集型任務
 * 避免 Louvain、力導向佈局、NMF 等計算阻塞 UI 渲染
 *
 * 消息協議：
 * 主線程 → Worker：{ id, task, payload }
 * Worker → 主線程：{ id, result } 或 { id, error }
 */

/* ============================================================
   消息路由
============================================================ */

self.onmessage = function (e) {
  const { id, task, payload } = e.data;
  try {
    let result;
    switch (task) {
      case 'louvain':
        result = louvain(payload.nodes, payload.edges);
        break;
      case 'forceLayout':
        result = forceLayout(
          payload.nodes,
          payload.edges,
          payload.width,
          payload.height,
          payload.iterations
        );
        break;
      case 'nmf':
        result = runNMF(
          payload.matrix,
          payload.keywords,
          payload.freqMap,
          payload.nTopics
        );
        break;
      case 'buildCoMatrix':
        result = buildCoMatrix(payload.kwByDoc, payload.freqMap, payload.topN);
        break;
      default:
        throw new Error('未知任務類型：' + task);
    }
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: err.message });
  }
};

/* ============================================================
   Louvain 社群檢測
   與 network.js 中的實現保持一致，但在 Worker 中運行
============================================================ */

function louvain(nodes, edges) {
  if (!nodes || nodes.length === 0) return {};

  const nodeIds = nodes.map(n => n.id);
  const community = {};
  nodeIds.forEach((id, i) => { community[id] = i; });

  const adj = {};
  nodeIds.forEach(id => { adj[id] = {}; });
  edges.forEach(e => {
    if (!adj[e.source]) adj[e.source] = {};
    if (!adj[e.target]) adj[e.target] = {};
    adj[e.source][e.target] = (adj[e.source][e.target] || 0) + (e.weight || 1);
    adj[e.target][e.source] = (adj[e.target][e.source] || 0) + (e.weight || 1);
  });

  const totalWeight = edges.reduce((s, e) => s + (e.weight || 1), 0) * 2 || 1;

  const strength = {};
  nodeIds.forEach(id => {
    strength[id] = Object.values(adj[id] || {}).reduce((s, w) => s + w, 0);
  });

  let improved = true;
  let iterations = 0;
  const maxIterations = 20;

  while (improved && iterations < maxIterations) {
    improved = false;
    iterations++;

    const shuffled = nodeIds.slice().sort(() => Math.random() - 0.5);

    shuffled.forEach(nodeId => {
      const currentComm = community[nodeId];
      const neighborComms = {};
      Object.entries(adj[nodeId] || {}).forEach(([neighbor, weight]) => {
        const nc = community[neighbor];
        neighborComms[nc] = (neighborComms[nc] || 0) + weight;
      });

      const commStrength = {};
      nodeIds.forEach(id => {
        const c = community[id];
        commStrength[c] = (commStrength[c] || 0) + strength[id];
      });

      let bestComm = currentComm;
      let bestGain = 0;

      Object.entries(neighborComms).forEach(([comm, linkWeight]) => {
        const c = parseInt(comm, 10);
        if (c === currentComm) return;
        const gain = linkWeight / totalWeight
          - strength[nodeId] * (commStrength[c] || 0) / (totalWeight * totalWeight);
        if (gain > bestGain) {
          bestGain = gain;
          bestComm = c;
        }
      });

      if (bestComm !== currentComm) {
        community[nodeId] = bestComm;
        improved = true;
      }
    });
  }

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
   Fruchterman-Reingold 力導向佈局
   與 network.js 中的實現保持一致
============================================================ */

function forceLayout(nodes, edges, width, height, iterations) {
  if (!nodes || nodes.length === 0) return [];

  const W = width || 800;
  const H = height || 600;
  const iters = iterations || 50;

  const area = W * H;
  const k = Math.sqrt(area / (nodes.length || 1));

  const nodeMap = {};
  const layoutNodes = nodes.map(n => {
    const node = {
      id: n.id,
      x: (Math.random() - 0.5) * W,
      y: (Math.random() - 0.5) * H,
      vx: 0, vy: 0, dx: 0, dy: 0
    };
    nodeMap[n.id] = node;
    return node;
  });

  for (let iter = 0; iter < iters; iter++) {
    const temp = W / 10 * (1 - iter / iters);

    // 斥力
    layoutNodes.forEach(u => {
      u.dx = 0;
      u.dy = 0;
      layoutNodes.forEach(v => {
        if (u.id === v.id) return;
        const dx = u.x - v.x;
        const dy = u.y - v.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const force = (k * k) / dist;
        u.dx += (dx / dist) * force;
        u.dy += (dy / dist) * force;
      });
    });

    // 引力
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
    layoutNodes.forEach(n => {
      const dispLen = Math.sqrt(n.dx * n.dx + n.dy * n.dy) || 0.01;
      const move = Math.min(dispLen, temp);
      n.x += (n.dx / dispLen) * move;
      n.y += (n.dy / dispLen) * move;
      n.x = Math.max(-W / 2, Math.min(W / 2, n.x));
      n.y = Math.max(-H / 2, Math.min(H / 2, n.y));
    });
  }

  return layoutNodes.map(n => ({ id: n.id, x: n.x, y: n.y }));
}

/* ============================================================
   NMF 非負矩陣分解（主題詞分組）
   與 topics.js 中的實現保持一致
============================================================ */

function runNMF(matrix, keywords, freqMap, nTopicsHint) {
  const n = keywords.length;
  if (!matrix || n < 6) return null;

  const nTopics = nTopicsHint ||
    Math.max(2, Math.min(8, Math.floor(Math.sqrt(n / 2))));

  const eps = 1e-10;
  const iterations = 80;

  function rand(r, c) {
    return Array.from({ length: r }, () =>
      Array.from({ length: c }, () => Math.random() * 0.5 + 0.1)
    );
  }

  let W = rand(n, nTopics);
  let H = rand(nTopics, n);

  const V = matrix;

  for (let iter = 0; iter < iterations; iter++) {
    // 更新 H
    const WtV = matMul(transpose(W), V, nTopics, n, n);
    const WtWH = matMul(matMul(transpose(W), W, nTopics, nTopics, n), H, nTopics, n, n);
    for (let t = 0; t < nTopics; t++) {
      for (let j = 0; j < n; j++) {
        H[t][j] = Math.max(eps, H[t][j] * WtV[t][j] / (WtWH[t][j] + eps));
      }
    }

    // 更新 W
    const VHt = matMul(V, transpose(H), n, nTopics, n);
    const WHHt = matMul(matMul(W, H, n, n, nTopics), transpose(H), n, nTopics, n);
    for (let i = 0; i < n; i++) {
      for (let t = 0; t < nTopics; t++) {
        W[i][t] = Math.max(eps, W[i][t] * VHt[i][t] / (WHHt[i][t] + eps));
      }
    }

    // 每 20 輪向主線程報告進度
    if (iter % 20 === 0) {
      self.postMessage({ progress: Math.round((iter / iterations) * 100) });
    }
  }

  const topics = [];
  for (let t = 0; t < nTopics; t++) {
    const wordScores = keywords.map((kw, i) => ({
      kw,
      score: H[t][i],
      freq: (freqMap && freqMap[kw]) || 0
    }));
    wordScores.sort((a, b) => b.score - a.score);

    const totalWeight = wordScores.reduce((s, w) => s + w.score, 0) || 1;
    const topWords = wordScores.slice(0, 10).map(w => w.kw);

    topics.push({
      topicId: t,
      topWords,
      topWordScores: wordScores.slice(0, 10).map(w => ({
        kw: w.kw,
        score: parseFloat((w.score / totalWeight).toFixed(4)),
        freq: w.freq
      })),
      label: autoLabel(topWords),
      size: wordScores.filter(w => w.score > wordScores[0].score * 0.1).length
    });
  }

  return topics.filter(t => t.topWords.length > 0);
}

/* ============================================================
   關鍵詞共現矩陣構建
   把這個操作移到 Worker 可以避免大數據集下的主線程卡頓
============================================================ */

function buildCoMatrix(kwByDoc, freqMap, topN) {
  const n = topN || 100;
  const topKws = Object.keys(freqMap || {}).slice(0, n);
  const kwIndex = {};
  topKws.forEach((kw, i) => { kwIndex[kw] = i; });

  const matrix = Array.from({ length: n }, () => new Array(n).fill(0));

  kwByDoc.forEach(doc => {
    const docKws = (doc.keywords || []).filter(kw => kw in kwIndex);
    if (docKws.length < 2) return;
    for (let i = 0; i < docKws.length; i++) {
      for (let j = i + 1; j < docKws.length; j++) {
        const a = kwIndex[docKws[i]];
        const b = kwIndex[docKws[j]];
        matrix[a][b]++;
        matrix[b][a]++;
      }
    }
  });

  const totalDocs = kwByDoc.length || 1;
  const minCoOccur = Math.max(2, Math.floor(totalDocs * 0.005));

  const edges = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (matrix[i][j] >= minCoOccur) {
        edges.push({ source: topKws[i], target: topKws[j], weight: matrix[i][j] });
      }
    }
  }

  const connectedKws = new Set();
  edges.forEach(e => { connectedKws.add(e.source); connectedKws.add(e.target); });

  const nodes = topKws
    .filter(kw => connectedKws.has(kw))
    .map(kw => ({ id: kw, label: kw, value: freqMap[kw] || 1, community: -1 }));

  return { nodes, edges, matrix, keywords: topKws };
}

/* ============================================================
   矩陣運算工具
============================================================ */

function matMul(A, B, r, c, p) {
  const result = Array.from({ length: r }, () => new Array(c).fill(0));
  for (let i = 0; i < r; i++) {
    for (let k = 0; k < p; k++) {
      if (!A[i] || A[i][k] === 0) continue;
      for (let j = 0; j < c; j++) {
        result[i][j] += A[i][k] * (B[k] ? B[k][j] : 0);
      }
    }
  }
  return result;
}

function transpose(M) {
  if (!M || M.length === 0) return [];
  const rows = M.length;
  const cols = M[0].length;
  return Array.from({ length: cols }, (_, j) =>
    Array.from({ length: rows }, (_, i) => M[i][j])
  );
}

function autoLabel(topWords) {
  if (!topWords || topWords.length === 0) return '未命名主題';
  const w1 = topWords[0].charAt(0).toUpperCase() + topWords[0].slice(1);
  if (topWords.length === 1) return w1;
  const w2 = topWords[1].charAt(0).toUpperCase() + topWords[1].slice(1);
  return (w1 + ' / ' + w2).length <= 30 ? w1 + ' / ' + w2 : w1;
}
