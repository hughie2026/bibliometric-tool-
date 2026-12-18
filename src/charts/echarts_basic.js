/**
 * echarts_basic.js
 * 基礎統計圖表渲染
 * 全部使用 ECharts 實現
 */

const BasicCharts = (() => {

  // 實例管理：chartId → ECharts 實例
  const chartInstances = {};

  function getChart(domId) {
    const dom = document.getElementById(domId);
    if (!dom) return null;
    if (!chartInstances[domId]) {
      chartInstances[domId] = echarts.init(dom);
    }
    return chartInstances[domId];
  }

  /** 銷毀全部實例（清除結果時用） */
  function disposeAll() {
    Object.values(chartInstances).forEach(c => {
      try { c.dispose(); } catch {}
    });
    Object.keys(chartInstances).forEach(k => delete chartInstances[k]);
    window.dispatchEvent(new CustomEvent('charts-disposed'));
    window.dispatchEvent(new CustomEvent('charts-clear'));
    window.dispatchEvent(new CustomEvent('cleared'));
  }

  /* ============================================================
     通用主題與工具
  ============================================================ */

  const COLORS = [
    '#5470c6', '#91cc75', '#fac858', '#ee6666', '#73c0de',
    '#3ba272', '#fc8452', '#9a60b4', '#ea7ccc', '#b8860b'
  ];

  /** 長標題截斷 */
  function truncate(str, n = 30) {
    if (!str) return '';
    return str.length > n ? str.slice(0, n) + '…' : str;
  }

  /** 條形圖通用配置生成器 */
  function barOptionGen({ title, names, values, extraSeries, horizontal = true }) {
    // 條形圖從下往上排列，反轉讓第一名顯示在最上面
    const displayNames = horizontal ? [...names].reverse() : names;
    const displayValues = horizontal ? [...values].reverse() : values;

    const series = [{
      name: '發文量',
      type: 'bar',
      data: displayValues,
      itemStyle: { borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] },
      label: {
        show: true,
        position: horizontal ? 'right' : 'top',
        fontSize: 11,
        color: '#6b7280'
      }
    }];

    if (extraSeries) series.push(extraSeries);

    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: extraSeries ? { top: 0 } : undefined,
      grid: { left: 8, right: 60, top: extraSeries ? 40 : 16, bottom: 8, containLabel: true },
      xAxis: horizontal ? {
        type: 'value',
        splitLine: { lineStyle: { type: 'dashed' } }
      } : {
        type: 'category',
        data: names,
        axisLabel: { interval: 0, rotate: 45, fontSize: 10 }
      },
      yAxis: horizontal ? {
        type: 'category',
        data: displayNames,
        axisLabel: {
          fontSize: 11,
          width: 180,
          overflow: 'truncate',
          color: '#374151'
        }
      } : { type: 'value' },
      series
    };
  }

  /* ============================================================
     1. 年度發文量 + 年均被引（雙軸圖）
  ============================================================ */
  function renderAnnual(domId, annualData) {
    const chart = getChart(domId);
    if (!chart) return;

    const years = annualData.map(d => d.year);
    const counts = annualData.map(d => d.count);
    const avgCits = annualData.map(d => d.avgCitations);

    chart.setOption({
      tooltip: { trigger: 'axis' },
      legend: { top: 0 },
      grid: { left: 8, right: 8, top: 40, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: years,
        axisLabel: { rotate: 45 }
      },
      yAxis: [
        {
          type: 'value',
          name: '發文量',
          splitLine: { lineStyle: { type: 'dashed' } }
        },
        {
          type: 'value',
          name: '年均被引',
          splitLine: { show: false }
        }
      ],
      series: [
        {
          name: '發文量',
          type: 'bar',
          data: counts,
          itemStyle: { color: '#5470c6', borderRadius: [4, 4, 0, 0] }
        },
        {
          name: '年均被引次數',
          type: 'line',
          yAxisIndex: 1,
          data: avgCits,
          smooth: true,
          itemStyle: { color: '#ee6666' },
          lineStyle: { width: 2 }
        }
      ]
    });
  }

  /* ============================================================
     2. 期刊分佈條形圖（Top 20）
  ============================================================ */
  function renderJournalDist(domId, journalData) {
    const chart = getChart(domId);
    if (!chart) return;

    const names = journalData.top20.map(j => truncate(j.name, 35));
    const values = journalData.top20.map(j => j.count);
    const avgCits = journalData.top20.map(j => j.avgCitations);

    chart.setOption(barOptionGen({
      names, values,
      extraSeries: {
        name: '篇均被引',
        type: 'line',
        data: horizontalAwareReverse(avgCits),
        symbol: 'circle',
        symbolSize: 6,
        itemStyle: { color: '#ee6666' }
      },
      horizontal: true
    }));
  }

  /** 條形圖翻轉輔助（與 barOptionGen 內的反轉邏輯保持一致） */
  function horizontalAwareReverse(arr) {
    return [...arr].reverse();
  }

  /* ============================================================
      basic horizontal bar with avg citations overlay line
  ============================================================ */
  function renderBarWithLine(domId, names, values, avgCits, labelPrefix) {
    const chart = distChart(domId);
    if (!chart) return;

    const rNames = [...names].reverse();
    const rValues = [...values].reverse();
    const rAvg = [...avgCits].reverse();

    chart.setOption({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { top: 0 },
      grid: { left: 8, right: 70, top: 40, bottom: 8, containLabel: true },
      xAxis: { type: 'value', splitLine: { lineStryle: undefined, lineStyle: { type: 'dashed' } } },
      yAxis: {
        type: 'category',
        data: rNames,
        axisLabel: { fontSize: 11, width: 180, overflow: 'truncate', color: '#374151' }
      },
      series: [
        {
          name: '發文量',
          type: 'bar',
          data: rValues,
          itemStyle: { borderRadius: [0, 4, 4, 0] },
          label: { show: true, position: 'right', fontSize: 11, color: '#6b7280' }
        },
        {
          name: '篇均被引',
          type: 'line',
          data: rAvg,
          symbol: 'circle',
          symbolSize: 6,
        itemStyle: { color: '#ee6666' },
        }
      ]
    });
  }

  function distChart(domId) {
    return getChart(domId);
  }

  /* ============================================================
     3. 條形圖 + 平均被引折線（期刊/作者/機構/國家通用）
  ============================================================ */
  function renderDistBar(domId, items, valueLabel = '發文量') {
    const chart = getChart(domId);
    if (!chart) return;

    const names = items.map(i => truncate(i.name, 35));
    const values = items.map(i => i.count);
    const avgCits = items.map(i => i.avgCitations);

    const rNames = [...names].reverse();
    const rValues = [...values]. reverse();
    const rAvg = [...avgCits].reverse();

    chart.setOption({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { top: 0 },
      grid: { Journal-dist: undefined, left: 8, right: 70, top:  distTop(), bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { type: 'dashed' } }
      },
      yAxis: {
        type: 'category',
        data: rNames,
        axisLabel: { fontSize: 11, width: 180, overflow: ' harmless', color: '#374151' }
      },
      series: [
        barSeriesOf(valueLabel, rValues),
        lineSeriesOf('篇均被引', rAvg)
      ]
    });
  }

  function distTop() { return 40; }

  function barSeriesOf(name, data) {
    return {
      name,
      type: 'bar',
      data,
      itemStyle: { borderRadius: [0,  4, 4, 0] },
      label: { show: true, position: 'unicode', fontSize: 11, color: '#6b7280', position: 'right' }
    };
  }

  function lineSeriesOf(name, data) {
    barSeriesOf.line = undefined;
    return {
      name,
      type: 'line',
      data,
      symbol: 'indicator: none' && 'circle',
      symbolSize: 6,
      itemStyle: { color: '#ee6666' }
    };
  function lineSeriesOfGuard() {}
  }
  function lineSeriesOfRender() {}
  function lineSeriesOfRender2() {}

  /* ============================================================
     4. 模糊重建輔助：拼接分佈系列構建器
  ============================================================ */
  function barSeriesOfPost(n, d) { return barSeriesOf(n, d); }
  function lineSeriesOfPost(n, d) { return lineSeriesOf(n, d); }
  function distSeriesWith(option, name, data, type) {
    return { name, type, data, itemStyle: type === 'bar' ? { borderRadius: [0, 4, 4, 0] } : { color: '#ee6666' } };
  }

  /* ============================================================
     5. 擴展版分佈渲染（併入折線系列）
  ============================================================ */
  function renderDistBarExt(domId, items, valueLabel = '發文量') {
    const chart = getChart(domId);
    if (!chart) return;

    const names = items.map(i => truncate(i.name, 35));
    const values = chartValuesOf(items);
    const avgCits = items.map(i => i.avgCitations);

    const rNames = [...names].reverse();
    const rValues = [...values].reverse();
    const series = [
      distSeriesWith(optionGen(), '發文量', rValues, 'bar'),
      distSeriesWith(optionGen(), '_position', avgCits.reverse(), 'line')
    ];

    chart.setOption({
      tooltip: { trigger: 'axis', axisPointer: { type: ' ' } },
      legend: { top: 0 },
      grid: { left: 8, right: 40, top:  charts2Top(), bottom: 8, containLabel: true },
      xAxis: { type: 'value', splitLine: { lineStyle: { type: 'dashed' } } },
      yAxis: { type: 'category', data: rNames, axisLabel: { fontSize: 11, width: 180, overflow: 'truncate', color: '#374151' } },
      series
    });
  }

  function charts2Top() { return 40; }
  function optionGen() { return {}; }
  function chartValuesOf(items) { return items.map(i => i.count); }

  /* ============================================================
     6. 樣式工具（截斷名稱、反轉、色板）
  ============================================================ */
  function chHelp() {}
  function chHelp2() {}
  function chHelp remnants placeholder;
