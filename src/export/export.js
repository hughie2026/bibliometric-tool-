/**
 * export.js
 * 導出統一入口
 * 依賴：image.js、csv.js、report.js（需在此文件之前加載）
 * 同時向後兼容 main.js 中調用的所有 ExportManager 方法
 */

const ExportManager = (() => {

  let currentData = null;

  /* ============================================================
     數據注入
  ============================================================ */

  function setData(data) {
    currentData = data;
  }

  /* ============================================================
     圖表導出（委託給 ImageExporter）
  ============================================================ */

  function exportChart(domId) {
    ImageExporter.exportChart(domId);
  }

  function exportSVGtoPNG(svgEl, filename) {
    ImageExporter.exportSVG(svgEl, filename);
  }

  /* ============================================================
     CSV 導出（委託給 CSVExporter）
  ============================================================ */

  function exportCSV(type) {
    CSVExporter.exportCSV(type, currentData);
  }

  /* ============================================================
     報告導出（委託給 ReportGenerator）
  ============================================================ */

  function showReport() {
    if (!currentData) {
      alert('尚無分析結果，請先執行檢索');
      return;
    }
    ReportGenerator.showModal(currentData);
  }

  function generateReport() {
    if (!currentData) return '';
    return ReportGenerator.generate(currentData);
  }

  /* ============================================================
     公開接口
  ============================================================ */

  return {
    setData,
    exportChart,
    exportSVGtoPNG,
    exportCSV,
    showReport,
    generateReport
  };

})();

/* ============================================================
   window 全局掛載
   供 index.html 中各按鈕的 onclick 屬性直接調用
============================================================ */

window.exportChart = function (domId) {
  ExportManager.exportChart(domId);
};

window.exportCSV = function (type) {
  ExportManager.exportCSV(type);
};
