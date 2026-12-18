/**
 * echarts_network.js
 * 網絡圖渲染：作者合作網絡、文獻耦合聚類、文獻共引網絡、主題共現網絡
 * 全部使用 ECharts graph 類型
 */

const NetworkCharts = (() => {

  const chartInstances = {};

  function getChart(domId) {
    const dom = document.getElementById(domId);
    if (!dom) return null;
    if (!chartInstances[domId]) {
      chartInstances[domId] = echarts.init(dom);
    }
    return chartInstances[domId];
  }

  function disposeAll() {
    Object.values(chartInstances).forEach(c => {
      try { c.dispose(); } catch (e) {}
    });
    Object.keys(chartInstances).forEach(k => delete chartInstances[k]);
  }

  /* ============================================================
     通用網絡圖配置生成器
     nodes: [{id, label, value, community, x, y, ...}]
     edges: [{source, target, weight}]
     colorFn: node => colorString
  ============================================================ */

  function buildGraphOption(nodes, edges, colorFn, tooltipFn, extraConfig) {
    const extra = extraConfig || {};

    // 節點尺寸：按發文量/被引量映射到 8-40px
    const values = nodes.map(n => n.value || 1);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values) || 1;

    function nodeSize(val) {
      const ratio = (val - minVal) / (maxVal - minVal + 1);
      return 8 + ratio * 32;
    }

    // 邊寬度：按權重映射到 0.5-6px
    const weights = edges.map(e => e.weight || 1);
    const maxWeight = Math.max(...weights) || 1;

    function edgeWidth(w) {
      return 0.5 + (w / maxWeight) * 5.5;
    }

    const echartsNodes = nodes.map(n => ({
      id: n.id,
      name: n.label || n.id,
      value: n.value || 1,
      x: n.x,
      y: n.y,
      symbolSize: nodeSize(n.value || 1),
      itemStyle: {
        color: colorFn(n),
        borderColor: '#fff',
        borderWidth: 1.5
      },
      label: {
        show: nodeSize(n.value || 1) > 18,
        fontSize: 10,
        color: '#1f2937'
      },
      // 保留原始數據供 tooltip 使用
      _raw: n
    }));

    const echartsEdges = edges.map(e => ({
      source: e.source,
      target: e.target,
      value: e.weight || 1,
      lineStyle: {
        width: edgeWidth(e.weight || 1),
        color: '#d1d5db',
        opacity: 0.6,
        curveness: 0.1
      }
    }));

    return {
      tooltip: {
        trigger: 'item',
        formatter: tooltipFn || function (p) {
          if (p.dataType === 'edge') {
            return p.data.source + ' ↔ ' + p.data.target +
                   '<br/>合作次數：' + p.data.value;
          }
          const r = p.data._raw;
          return '<b>' + p.data.name + '</b><br/>發文量：' + p.data.value;
        }
      },
      legend: extra.legend || undefined,
      animation: nodes.length < 200,
      series: [{
        type: 'graph',
        layout: nodes[0] && nodes[0].x != null ? 'none' : 'force',
        data: echartsNodes,
        edges: echartsEdges,
        roam: true,
        draggable: true,
        force: {
          repulsion: extra.repulsion || 200,
          edgeLength: extra.edgeLength || [60, 200],
          gravity: 0.1,
          layoutAnimation: nodes.length < 150
        },
        emphasis: {
          focus: 'adjacency',
          lineStyle: { width: 3 }
        },
        label: {
          position: 'right',
          fontSize: 10
        },
        edgeSymbol: ['none', 'none']
      }]
    };
  }

  /* ============================================================
     1. 作者合作網絡
     節點按社群着色，大小按發文量
  ============================================================ */

  function renderCollabNetwork(domId, networkData) {
    const chart = getChart(domId);
    if (!chart) return;

    if (!networkData || !networkData.nodes || networkData.nodes.length === 0) {
      showEmpty(chart, '發文量不足，無法構建合作網絡（需至少 2 篇）');
      return;
    }

    const { nodes, edges } = networkData;
    const communityCount = new Set(nodes.map(n => n.community)).size;

    const COLORS = [
      '#5470c6', '#91cc75', '#fac858', '#ee6666', '#73c0de',
      '#3ba272', '#fc8452', '#9a60b4', '#ea7ccc', '#b8860b',
      '#2196f3', '#4caf50', '#ff9800', '#e91e63', '#00bcd4'
    ];

    function colorFn(node) {
      return COLORS[(node.community || 0) % COLORS.length];
    }

    function tooltipFn(p) {
      if (p.dataType === 'edge') {
        return p.data.source + ' ↔ ' + p.data.target +
               '<br/>合作篇數：' + p.data.value;
      }
      const r = p.data._raw;
      return '<b>' + p.data.name + '</b><br/>' +
             '發文量：' + (r.value || 0) + '<br/>' +
             '合作夥伴數：' + (r.degree || 0) + '<br/>' +
             '社群：#' + ((r.community || 0) + 1);
    }

    // 構建社群圖例
    const commIds = [...new Set(nodes.map(n => n.community || 0))].sort((a, b) => a - b);
    const legend = {
      show: communityCount <= 10,
      top: 0,
      type: 'scroll',
      data: commIds.map(c => ({
        name: '社群 ' + (c + 1),
        itemStyle: { color: COLORS[c % COLORS.length] }
      }))
    };

    const option = buildGraphOption(nodes, edges, colorFn, tooltipFn, {
      legend,
      repulsion: 300,
      edgeLength: [50, 180]
    });

    // 在 series 中添加社群分類
    nodes.forEach(n => {
      const eNode = option.series[0].data.find(d => d.id === n.id);
      if (eNode) {
        eNode.category = n.community || 0;
      }
    });

    // 添加 category 配置
    option.series[0].categories = commIds.map(c => ({
      name: '社群 ' + (c + 1),
      itemStyle: { color: COLORS[c % COLORS.length] }
    }));

    chart.setOption(option);

    // 網絡統計摘要顯示
    renderNetworkStats(domId + '-stats', {
      nodes: nodes.length,
      edges: edges.length,
      communities: communityCount
    });
  }

  /* ============================================================
     2. 文獻耦合聚類
     節點按平均發文年份着色（時間漸變），大小按發文量
  ============================================================ */

  function renderCouplingNetwork(domId, networkData, minYear, maxYear) {
    const chart = getChart(domId);
    if (!chart) return;

    if (!networkData || !networkData.nodes || networkData.nodes.length === 0) {
      showEmpty(chart, '可用的 MeSH 詞數據不足，無法構建耦合網絡');
      return;
    }

    const { nodes, edges } = networkData;

    // 時間漸變色：藍 → 青 → 綠 → 橙 → 紅
    function yearToColor(year, min, max) {
      if (!year || min === max) return '#5470c6';
      const t = Math.max(0, Math.min(1, (year - min) / (max - min)));
      const stops = [
        [0,   [84,  112, 198]],
        [0.25,[115, 192, 222]],
        [0.5, [58,  162, 114]],
        [0.75,[252, 132,  82]],
        [1.0, [238, 102, 102]]
      ];

      let lower = stops[0], upper = stops[stops.length - 1];
      for (let i = 0; i < stops.length - 1; i++) {
        if (t >= stops[i][0] && t <= stops[i + 1][0]) {
          lower = stops[i];
          upper = stops[i + 1];
          break;
        }
      }

      const seg = (t - lower[0]) / (upper[0] - lower[0] + 0.0001);
      const r = Math.round(lower[1][0] + seg * (upper[1][0] - lower[1][0]));
      const g = Math.round(lower[1][1] + seg * (upper[1][1] - lower[1][1]));
      const b = Math.round(lower[1][2] + seg * (upper[1][2] - lower[1][2]));
      return 'rgb(' + r + ',' + g + ',' + b + ')';
    }

    const yMin = minYear || Math.min(...nodes.map(n => n.avgYear || 2000));
    const yMax = maxYear || Math.max(...nodes.map(n => n.avgYear || 2024));

    function colorFn(node) {
      return yearToColor(node.avgYear, yMin, yMax);
    }

    function tooltipFn(p) {
      if (p.dataType === 'edge') {
        return p.data.source + ' ↔ ' + p.data.target +
               '<br/>MeSH 相似度：' + (p.data.value || 0).toFixed(3);
      }
      const r = p.data._raw;
      return '<b>' + p.data.name + '</b><br/>' +
             '發文量：' + (r.value || 0) + '<br/>' +
             '平均發文年份：' + (r.avgYear || '未知') + '<br/>' +
             '聚類：#' + ((r.community || 0) + 1);
    }

    const option = buildGraphOption(nodes, edges, colorFn, tooltipFn, {
      repulsion: 250,
      edgeLength: [60, 200]
    });

    // 添加時間色階圖例（visualMap）
    option.visualMap = {
      show: true,
      type: 'continuous',
      min: yMin,
      max: yMax,
      text: [String(yMax), String(yMin)],
      realtime: false,
      calculable: false,
      orient: 'vertical',
      right: 0,
      top: 'center',
      inRange: {
        color: ['#5470c6', '#73c0de', '#3ba272', '#fc8452', '#ee6666']
      },
      seriesIndex: 0,
      dimension: 'avgYear'
    };

    chart.setOption(option);

    renderNetworkStats(domId + '-stats', {
      nodes: nodes.length,
      edges: edges.length,
      communities: new Set(nodes.map(n => n.community)).size
    });
  }

  /* ============================================================
     3. 文獻共引網絡
     節點按被引量大小，按社群着色
  ============================================================ */

  function renderCoCitationNetwork(domId, networkData) {
    const chart = getChart(domId);
    if (!chart) return;

    if (!networkData || !networkData.nodes || networkData.nodes.length === 0) {
      showEmpty(chart, '被引數據不足，無法構建共引網絡');
      return;
    }

    const { nodes, edges } = networkData;

    const COLORS = [
      '#5470c6', '#91cc75', '#fac858', '#ee6666', '#73c0de',
      '#3ba272', '#fc8452', '#9a60b4', '#ea7ccc', '#b8860b'
    ];

    function colorFn(node) {
      return COLORS[(node.community || 0) % COLORS.length];
    }

    function tooltipFn(p) {
      if (p.dataType === 'edge') {
        return '相似度：' + (p.data.value || 0).toFixed(3);
      }
      const r = p.data._raw;
      const title = r.fullTitle || p.data.name;
      return '<b style="max-width:300px;display:block;">' +
             title.slice(0, 80) + (title.length > 80 ? '…' : '') +
             '</b><br/>期刊：' + (r.journal || '') +
             '<br/>年份：' + (r.year || '') +
             '<br/>被引次數：' + (r.value || 0);
    }

    const option = buildGraphOption(nodes, edges, colorFn, tooltipFn, {
      repulsion: 350,
      edgeLength: [80, 250]
    });

    chart.setOption(option);

    renderNetworkStats(domId + '-stats', {
      nodes: nodes.length,
      edges: edges.length,
      communities: new Set(nodes.map(n => n.community)).size
    });
  }

  /* ============================================================
     4. 主題共現網絡（關鍵詞共現）
     節點大小按詞頻，顏色按社群
  ============================================================ */

  function renderCoOccurNetwork(domId, coMatrix, freqMap) {
    const chart = getChart(domId);
    if (!chart) return;

    if (!coMatrix || !coMatrix.nodes || coMatrix.nodes.length === 0) {
      showEmpty(chart, '關鍵詞數據不足，無法構建共現網絡');
      return;
    }

    const { nodes, edges } = coMatrix;

    // 對節點重新做 Louvain 聚類
    const communities = NetworkAnalysis.louvain(nodes, edges);
    nodes.forEach(n => { n.community = communities[n.id] || 0; });

    const COLORS = [
      '#5470c6', '#91cc75', '#fac858', '#ee6666', '#73c0de',
      '#3ba272', '#fc8452', '#9a60b4', '#ea7ccc', '#b8860b'
    ];

    function colorFn(node) {
      return COLORS[(node.community || 0) % COLORS.length];
    }

    function tooltipFn(p) {
      if (p.dataType === 'edge') {
        return p.data.source + ' ↔ ' + p.data.target +
               '<br/>共現次數：' + p.data.value;
      }
      return '<b>' + p.data.name + '</b><br/>出現次數：' + p.data.value;
    }

    const option = buildGraphOption(nodes, edges, colorFn, tooltipFn, {
      repulsion: 200,
      edgeLength: [50, 150]
    });

    chart.setOption(option);
  }

  /* ============================================================
     工具函數
  ============================================================ */

  /** 顯示空狀態 */
  function showEmpty(chart, msg) {
    chart.setOption({
      graphic: [{
        type: 'text',
        left: 'center',
        top: 'middle',
        style: {
          text: msg || '數據不足，無法渲染',
          fontSize: 13,
          fill: '#9ca3af'
        }
      }]
    });
  }

  /**
   * 在網絡圖容器下方渲染簡要統計
   * 因為 ECharts 圖本身沒有文字區域，
   * 在 DOM 上附加一個小標籤行
   */
  function renderNetworkStats(statsId, stats) {
    // stats DOM 節點由 index.html 中的卡片標題行下方提供
    // 若不存在則跳過
    let el = document.getElementById(statsId);
    if (!el) {
      // 嘗試在父卡片底部插入
      return;
    }
    el.innerHTML =
      '<span>節點：' + stats.nodes + '</span>' +
      '<span style="margin-left:16px;">邊：' + stats.edges + '</span>' +
      '<span style="margin-left:16px;">社群：' + stats.communities + '</span>';
    el.style.cssText = 'font-size:12px;color:#9ca3af;margin-top:8px;';
  }

  /** 窗口 resize 時重繪所有網絡圖 */
  function resizeAll() {
    Object.values(chartInstances).forEach(c => {
      try { c.resize(); } catch (e) {}
    });
  }

  window.addEventListener('resize', resizeAll);

  /* ============================================================
     公開接口
  ============================================================ */

  return {
    renderCollabNetwork,
    renderCouplingNetwork,
    renderCoCitationNetwork,
    renderCoOccurNetwork,
    disposeAll,
    resizeAll
  };

})();
