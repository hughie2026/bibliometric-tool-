/**
 * search.js
 * 檢索輸入區狀態管理
 */

const SearchUI = (() => {

  const queryInput = document.getElementById('query-input');
  const maxResultsInput = document.getElementById('max-results');
  const extraSource = document.getElementById('extra-source');

  /** 讀取檢索式，為空時返回 null */
  function getQuery() {
    const q = queryInput ? queryInput.value.trim() : '';
    return q || null;
  }

  /** 讀取最大獲取條數（非法輸入回退到 5000） */
  function getMaxResults() {
    return parseInt(maxResultsInput && maxResultsInput.value, 10) || 5000;
  }

  /** 是否啟用 OpenAlex 補充 */
  function getUseOpenAlex() {
    return extraSource ? extraSource.value === 'openalex' : false;
  }

  /** 檢索按鈕的忙碌狀態切換 */
  function setSearching(isSearching) {
    const btn = document.getElementById('btn-search');
    if (!btn) return;
    btn.disabled = !!isSearching;
    btn.textContent = isSearching ? '檢索中…' : '開始檢索與分析';
  }

  /** 填入示例檢索式 */
  const EXAMPLE_QUERY =
    '("machine learning"[Title/Abstract] OR "deep learning"[Title/Abstract] ' +
    'OR "artificial intelligence"[Title/Abstract]) ' +
    'AND "neoplasms"[MeSH Terms] ' +
    'AND ("2018"[dp] : "2024"[dp]) ' +
    'AND "humans"[MeSH Terms]';

  function fillExample() {
    if (queryInput) queryInput.value = EXAMPLE_QUERY;
  }

  return { getQuery, getMaxResults, getUseOpenAlex, setSearching, fillExample };

})();
