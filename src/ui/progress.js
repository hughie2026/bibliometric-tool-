/**
 * progress.js
 * 進度條與提示信息控制
 */

const ProgressUI = (() => {

  const progressWrap = document.getElementById('progress-wrap');
  const progressLabel = document.getElementById('progress-label');
  const progressPct  = document.getElementById('progress-pct');
  const progressFill  = document.getElementById('progress-fill');
  const alertError = document.getElementById('alert-error');
  const alertInfo  = document.getElementById('alert-info');

  function setProgress(label, pct) {
    if (progressLabel) progressLabel.textContent = label || '';
    const p = Math.max(0, Math.min(100, pct || 0));
    if (progressPct) progressPct.textContent = Math.round(p) + '%';
    if (progressFill) progressFill.style.width = Math.round(p) + '%';
  }

  function show() {
    if (progressWrap) progressWrap.classList.add('active');
  }

  function hide() {
    if (progressWrap) progressWrap.classList.remove('active');
    setProgress('', 0);
  }

  function showError(msg) {
    if (alertError) {
      alertError.textContent = msg;
      alertError.classList.add('active');
    }
    if (alertInfo) alertInfo.classList.remove('active');
  }

  function showInfo(msg) {
    if (alertInfo) {
      alertInfo.textContent = msg;
      alertInfo.classList.add('active');
    }
    if (alertError) alertError.classList.remove('active');
  }

  function clearAlerts() {
    if (alertError) alertError.classList.remove('active');
    if (alertInfo) alertInfo.classList.remove('active');
  }

  return { setProgress, show, hide, showError, showInfo, clearAlerts };

})();
