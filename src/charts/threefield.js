/**
 * threefield.js
 * Three-Field Plot（三場圖）
 * 用 D3.js 實現桑基圖
 * 三欄：左 = 作者（Top 15），中 = 期刊（Top 15），右 = 關鍵詞（Top 15）
 * 與 bibliometrix 包的 threeFieldsPlot() 輸出風格一致
 */

const ThreeFieldChart = (() => {

  let svgInstance = null;

  /* ============================================================
     主入口
  ============================================================ */

  /**
   * domId: 容器 div 的 id
   * records: 完整文獻記錄數組
   * topN: 每欄取 Top N（默認 15）
   */
  function render(domId, records, topN) {
    const N = topN || 15;
    const container = document.getElementById(domId);
    if (!container || !records || records.length === 0) return;

    // 清除舊圖
    container.innerHTML = '';
    svgInstance = null;

    // 構建三欄數據
    const data = buildThreeFieldData(records, N);
    if (!data || data.nodes.length === 0) {
      container.innerHTML =
        '<div style="text-align:center;padding:60px;color:#9ca3af;">數據不足，無法生成三場圖</div>';
      return;
    }

    drawSankey(container, data);
  }

  /* ============================================================
     數據構建
  ============================================================ */

  function buildThreeFieldData(records, N) {
    // 統計三欄的頻次
    const authorFreq = {};
    const journalFreq = {};
    const keywordFreq = {};

    records.forEach(r => {
      // 作者（取前 3 位，避免長尾噪音）
      (r.authors || []).slice(0, 3).forEach(a => {
        if (a.fullName) {
          authorFreq[a.fullName] = (authorFreq[a.fullName] || 0) + 1;
        }
      });

      // 期刊
      if (r.journal) {
        journalFreq[r.journal] = (journalFreq[r.journal] || 0) + 1;
      }

      // 關鍵詞（MeSH 優先）
      const kws = r.meshTerms && r.meshTerms.length > 0
        ? r.meshTerms
        : (r.keywords || []);
      kws.slice(0, 5).forEach(k => {
        const norm = k.toLowerCase().trim();
        if (norm.length > 2) {
          keywordFreq[norm] = (keywordFreq[norm] || 0) + 1;
        }
      });
    });

    // 取 Top N
    const topAuthors = topN(authorFreq, N);
    const topJournals = topN(journalFreq, N);
    const topKeywords = topN(keywordFreq, N);

    if (topAuthors.length === 0 || topJournals.length === 0 || topKeywords.length === 0) {
      return null;
    }

    // 構建節點列表
    // 欄位標識：0 = 作者，1 = 期刊，2 = 關鍵詞
    const nodes = [];
    const nodeIndex = {};

    function addNode(label, field, freq) {
      const key = field + '::' + label;
      if (!(key in nodeIndex)) {
        nodeIndex[key] = nodes.length;
        nodes.push({ id: nodes.length, label, field, freq });
      }
      return nodeIndex[key];
    }

    topAuthors.forEach(([name]) => addNode(name, 0, authorFreq[name]));
    topJournals.forEach(([name]) => addNode(name, 1, journalFreq[name]));
    topKeywords.forEach(([name]) => addNode(name, 2, keywordFreq[name]));

    // 構建邊：遍歷所有文獻，只保留三欄均有節點的記錄
    const topAuthorSet = new Set(topAuthors.map(([n]) => n));
    const topJournalSet = new Set(topJournals.map(([n]) => n));
    const topKeywordSet = new Set(topKeywords.map(([n]) => n.toLowerCase().trim()));

    // 邊：作者 → 期刊
    const authorJournalEdges = {};
    // 邊：期刊 → 關鍵詞
    const journalKeywordEdges = {};

    records.forEach(r => {
      const journal = r.journal;
      if (!journal || !topJournalSet.has(journal)) return;

      const kws = (r.meshTerms && r.meshTerms.length > 0 ? r.meshTerms : (r.keywords || []))
        .map(k => k.toLowerCase().trim())
        .filter(k => topKeywordSet.has(k));

      const authors = (r.authors || []).slice(0, 3)
        .map(a => a.fullName)
        .filter(n => n && topAuthorSet.has(n));

      // 作者 → 期刊
      authors.forEach(author => {
        const key = author + '|||' + journal;
        authorJournalEdges[key] = (authorJournalEdges[key] || 0) + 1;
      });

      // 期刊 → 關鍵詞
      kws.forEach(kw => {
        const key = journal + '|||' + kw;
        journalKeywordEdges[key] = (journalKeywordEdges[key] || 0) + 1;
      });
    });

    const links = [];

    Object.entries(authorJournalEdges).forEach(([key, value]) => {
      const [source, target] = key.split('|||');
      const sIdx = nodeIndex['0::' + source];
      const tIdx = nodeIndex['1::' + target];
      if (sIdx !== undefined && tIdx !== undefined) {
        links.push({ source: sIdx, target: tIdx, value });
      }
    });

    Object.entries(journalKeywordEdges).forEach(([key, value]) => {
      const [source, target] = key.split('|||');
      const sIdx = nodeIndex['1::' + source];
      const tIdx = nodeIndex['2::' + target];
      if (sIdx !== undefined && tIdx !== undefined) {
        links.push({ source: sIdx, target: tIdx, value });
      }
    });

    if (links.length === 0) return null;

    return { nodes, links, topAuthors, topJournals, topKeywords };
  }

  function topN(freqMap, n) {
    return Object.entries(freqMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n);
  }

  /* ============================================================
     D3 桑基圖繪製
  ============================================================ */

  function drawSankey(container, data) {
    const { nodes, links } = data;

    const W = container.clientWidth || 800;
    const H = Math.max(container.clientHeight || 500, 400);
    const margin = { top: 20, right: 160, bottom: 20, left: 160 };
    const innerW = W - margin.left - margin.right;
    const innerH = H - margin.top - margin.bottom;

    // 三欄 x 坐標
    const colX = {
      0: 0,
      1: innerW / 2,
      2: innerW
    };

    const colLabels = ['作者', '期刊', '關鍵詞'];

    // 顏色方案
    const fieldColors = ['#5470c6', '#91cc75', '#fac858'];
    const LINK_COLORS = [
      'rgba(84,112,198,0.25)',
      'rgba(145,204,117,0.25)',
      'rgba(250,200,88,0.25)'
    ];

    // 計算每欄節點的 y 坐標（按頻次排列）
    const nodesByField = { 0: [], 1: [], 2: [] };
    nodes.forEach(n => nodesByField[n.field].push(n));

    const NODE_HEIGHT = 20;
    const NODE_GAP = 6;

    function layoutColumn(colNodes, totalH) {
      const totalUsed = colNodes.length * NODE_HEIGHT + (colNodes.length - 1) * NODE_GAP;
      let startY = (totalH - totalUsed) / 2;
      colNodes.forEach(n => {
        n.y0 = startY;
        n.y1 = startY + NODE_HEIGHT;
        n.cy = startY + NODE_HEIGHT / 2;
        startY += NODE_HEIGHT + NODE_GAP;
      });
    }

    layoutColumn(nodesByField[0], innerH);
    layoutColumn(nodesByField[1], innerH);
    layoutColumn(nodesByField[2], innerH);

    // 建立節點查找表
    const nodeMap = {};
    nodes.forEach(n => { nodeMap[n.id] = n; });

    // 為每條邊計算貝塞爾曲線路徑
    function linkPath(link) {
      const s = nodeMap[link.source];
      const t = nodeMap[link.target];
      if (!s || !t) return '';

      const sx = colX[s.field] + (s.field < t.field ? 8 : 0);
      const tx = colX[t.field] + (s.field < t.field ? 0 : 8);
      const sy = s.cy;
      const ty = t.cy;
      const mx = (sx + tx) / 2;

      return 'M' + sx + ',' + sy +
             ' C' + mx + ',' + sy +
             ' ' + mx + ',' + ty +
             ' ' + tx + ',' + ty;
    }

    // 邊寬度映射
    const maxLinkVal = Math.max(...links.map(l => l.value), 1);
    function linkWidth(val) {
      return Math.max(1, (val / maxLinkVal) * 12);
    }

    // 創建 SVG
    const svg = d3.create('svg')
      .attr('width', W)
      .attr('height', H)
      .attr('id', 'svg-threefield')
      .style('font-family', 'PingFang SC, Microsoft YaHei, sans-serif');

    svgInstance = svg;

    const g = svg.append('g')
      .attr('transform', 'translate(' + margin.left + ',' + margin.top + ')');

    // 欄標題
    [0, 1, 2].forEach(field => {
      g.append('text')
        .attr('x', colX[field])
        .attr('y', -8)
        .attr('text-anchor', 'middle')
        .attr('font-size', 13)
        .attr('font-weight', 700)
        .attr('fill', fieldColors[field])
        .text(colLabels[field]);
    });

    // 繪製邊
    g.append('g').attr('class', 'links')
      .selectAll('path')
      .data(links)
      .join('path')
      .attr('d', linkPath)
      .attr('stroke', l => {
        const s = nodeMap[l.source];
        return s ? LINK_COLORS[s.field] : 'rgba(150,150,150,0.2)';
      })
      .attr('stroke-width', l => linkWidth(l.value))
      .attr('fill', 'none')
      .on('mouseover', function (event, l) {
        d3.select(this)
          .attr('stroke', 'rgba(37,99,235,0.6)')
          .attr('stroke-width', linkWidth(l.value) + 2);
        showTooltip(event,
          nodeMap[l.source].label + ' → ' + nodeMap[l.target].label +
          '：' + l.value + ' 篇');
      })
      .on('mouseout', function (event, l) {
        const s = nodeMap[l.source];
        d3.select(this)
          .attr('stroke', s ? LINK_COLORS[s.field] : 'rgba(150,150,150,0.2)')
          .attr('stroke-width', linkWidth(l.value));
        hideTooltip();
      });

    // 繪製節點
    const nodeG = g.append('g').attr('class', 'nodes')
      .selectAll('g')
      .data(nodes)
      .join('g');

    nodeG.append('rect')
      .attr('x', n => colX[n.field] - 4)
      .attr('y', n => n.y0)
      .attr('width', 8)
      .attr('height', NODE_HEIGHT)
      .attr('rx', 2)
      .attr('fill', n => fieldColors[n.field])
      .attr('opacity', 0.85)
      .on('mouseover', function (event, n) {
        d3.select(this).attr('opacity', 1).attr('width', 10).attr('x', colX[n.field] - 5);
        showTooltip(event, n.label + '：' + n.freq + ' 篇');
      })
      .on('mouseout', function (event, n) {
        d3.select(this).attr('opacity', 0.85).attr('width', 8).attr('x', colX[n.field] - 4);
        hideTooltip();
      });

    // 標籤：左欄和中欄靠右，右欄靠左
    nodeG.append('text')
      .attr('x', n => {
        if (n.field === 0) return colX[0] - 12;
        if (n.field === 1) return colX[1] + 12;
        return colX[2] + 12;
      })
      .attr('y', n => n.cy + 1)
      .attr('text-anchor', n => {
        if (n.field === 0) return 'end';
        if (n.field === 1) return 'start';
        return 'start';
      })
      .attr('dominant-baseline', 'middle')
      .attr('font-size', 11)
      .attr('fill', '#374151')
      .text(n => truncate(n.label, 28));

    // 右側頻次標籤
    nodeG.append('text')
      .attr('x', n => {
        if (n.field === 0) return colX[0] - 12;
        if (n.field === 1) return colX[1] + 12 + Math.min(n.label.length * 6.5, 182);
        return colX[2] + 12 + Math.min(n.label.length * 6.5, 182);
      })
      .attr('y', n => n.cy + 1)
      .attr('text-anchor', 'start')
      .attr('dominant-baseline', 'middle')
      .attr('font-size', 10)
      .attr('fill', '#9ca3af')
      .text(n => n.field === 0 ? '' : '(' + n.freq + ')');

    container.appendChild(svg.node());
  }

  /* ============================================================
     Tooltip（浮動提示）
  ============================================================ */

  let tooltipEl = null;

  function showTooltip(event, text) {
    if (!tooltipEl) {
      tooltipEl = document.createElement('div');
      tooltipEl.style.cssText =
        'position:fixed;background:rgba(31,41,55,0.9);color:#fff;' +
        'padding:6px 10px;border-radius:6px;font-size:12px;' +
        'pointer-events:none;z-index:9999;white-space:nowrap;';
      document.body.appendChild(tooltipEl);
    }
    tooltipEl.textContent = text;
    tooltipEl.style.display = 'block';
    tooltipEl.style.left = (event.clientX + 12) + 'px';
    tooltipEl.style.top = (event.clientY - 28) + 'px';
  }

  function hideTooltip() {
    if (tooltipEl) tooltipEl.style.display = 'none';
  }

  /* ============================================================
     工具函數
  ============================================================ */

  function truncate(str, n) {
    if (!str) return '';
    return str.length > n ? str.slice(0, n) + '…' : str;
  }

  /**
   * 導出為 PNG
   * SVG → Canvas → PNG
   */
  function exportPNG(filename) {
    const svgEl = document.getElementById('svg-threefield');
    if (!svgEl) return;

    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgEl);
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const img = new Image();
    img.onload = function () {
      const canvas = document.createElement('canvas');
      canvas.width = svgEl.getAttribute('width') || 800;
      canvas.height = svgEl.getAttribute('height') || 500;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);

      const a = document.createElement('a');
      a.download = (filename || 'three-field-plot') + '.png';
      a.href = canvas.toDataURL('image/png');
      a.click();
    };
    img.src = url;
  }

  /* ============================================================
     公開接口
  ============================================================ */

  return {
    render,
    exportPNG
  };

})();
