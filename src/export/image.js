/**
 * image.js
 * 圖表導出為 PNG/SVG
 * 處理三種圖表類型：ECharts 實例、Canvas（詞雲）、SVG（Three-Field Plot）
 */

const ImageExporter = (() => {

  /**
   * 通用入口：自動識別圖表類型並導出 PNG
   * domId: 圖表容器的 id
   */
  function exportChart(domId) {
    const dom = document.getElementById(domId);
    if (!dom) {
      console.warn('exportChart: 找不到元素 #' + domId);
      return;
    }

    // 優先嘗試 ECharts 實例
    const echartsChart = echarts.getInstanceByDom(dom);
    if (echartsChart) {
      exportECharts(echartsChart, domId);
      return;
    }

    // canvas 元素（wordcloud2）
    if (dom.tagName === 'CANVAS') {
      exportCanvas(dom, domId);
      return;
    }

    // 容器內的 canvas
    const canvas = dom.querySelector('canvas');
    if (canvas) {
      exportCanvas(canvas, domId);
      return;
    }

    // SVG 元素（Three-Field Plot）
    const svgEl = dom.tagName === 'SVG'
      ? dom
      : dom.querySelector('svg');
    if (svgEl) {
      exportSVG(svgEl, domId);
      return;
    }

    alert('未找到可導出的圖表（#' + domId + '）');
  }

  /** 導出 ECharts 圖表 */
  function exportECharts(chart, filename) {
    const url = chart.getDataURL({
      type: 'png',
      pixelRatio: 2,
      backgroundColor: '#ffffff'
    });
    triggerDownload(url, (filename || 'chart') + '.png');
  }

  /** 導出 Canvas */
  function exportCanvas(canvas, filename) {
    try {
      const url = canvas.toDataURL('image/png');
      triggerDownload(url, (filename || 'chart') + '.png');
    } catch (e) {
      alert('Canvas 導出失敗（可能存在跨域限制）：' + e.message);
    }
  }

  /** 導出 SVG → PNG（2x 分辨率） */
  function exportSVG(svgEl, filename) {
    const w = parseInt(svgEl.getAttribute('width') || svgEl.clientWidth, 10) || 800;
    const h = parseInt(svgEl.getAttribute('height') || svgEl.clientHeight, 10) || 500;
    const scale = 2;

    // 克隆 SVG 並內聯樣式，確保導出包含字體等樣式
    const clone = svgEl.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(clone);
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const img = new Image();
    img.onload = function () {
      const canvas = document.createElement('canvas');
      canvas.width = w * scale;
      canvas.height = h * scale;
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      triggerDownload(canvas.toDataURL('image/png'), (filename || 'chart') + '.png');
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      // 降級：直接下載 SVG 文件
      triggerDownload(
        'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr),
        (filename || 'chart') + '.svg'
      );
    };
    img.src = url;
  }

  /** 觸發瀏覽器下載 */
  function triggerDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  return {
    exportChart,
    exportECharts,
    exportCanvas,
    exportSVG,
    triggerDownload
  };

})();
