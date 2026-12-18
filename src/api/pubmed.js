/**
 * pubmed.js
 * 負責所有 PubMed E-utilities API 的調用
 * 包含：檢索、分批獲取、數據解析
 */

const PubMedAPI = (() => {

  const BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
  // 如果你有 NCBI API Key，填在這裡可以提升速率限制（10次/秒 → 無限制）
  const API_KEY = '';

  // 每批獲取的記錄數，PubMed 單次 efetch 上限 10000
  const BATCH_SIZE = 500;
  // 請求間隔 ms（無 API Key 限速 3次/秒，有 Key 可調低）
  const DELAY_MS = 400;

  /** 工具函數：延遲 */
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /** 工具函數：帶重試的 fetch */
  async function fetchWithRetry(url, retries = 3) {
    for (let i = 0; i < retries; i++) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res;
      } catch (e) {
        if (i === retries - 1) throw e;
        await sleep(1000 * (i + 1));
      }
    }
  }

  /**
   * 第一步：esearch
   * 輸入檢索式，返回總數和 WebEnv/query_key（用於後續分批獲取）
   */
  async function esearch(query, maxResults) {
    const params = new URLSearchParams({
      db: 'pubmed',
      term: query,
      retmax: 0,           // 只取總數，不取 ID
      usehistory: 'y',     // 使用服務器端歷史，避免 URL 過長
      retmode: 'json',
      ...(API_KEY && { api_key: API_KEY })
    });

    const url = `${BASE}esearch.fcgi?${params}`;
    const res = await fetchWithRetry(url);
    const data = await res.json();

    const result = data.esearchresult;
    const total = parseInt(result.count, 10);

    if (total === 0) {
      throw new Error('檢索結果為零，請檢查檢索式是否正確');
    }

    return {
      total,
      webEnv: result.webenv,
      queryKey: result.querykey,
      actualMax: Math.min(total, maxResults)
    };
  }

  /**
   * 第二步：efetch（XML 格式，信息最完整）
   * 分批獲取，每批 BATCH_SIZE 條
   * onProgress(fetched, total) 回調用於更新進度條
   */
  async function efetchAll(webEnv, queryKey, actualMax, onProgress) {
    const records = [];
    let fetched = 0;

    while (fetched < actualMax) {
      const batchSize = Math.min(BATCH_SIZE, actualMax - fetched);

      const params = new URLSearchParams({
        db: 'pubmed',
        WebEnv: webEnv,
        query_key: queryKey,
        retstart: fetched,
        retmax: batchSize,
        retmode: 'xml',
        rettype: 'abstract',
        ...(API_KEY && { api_key: API_KEY })
      });

      const url = `${BASE}efetch.fcgi?${params}`;
      const res = await fetchWithRetry(url);
      const xmlText = await res.text();

      const parsed = parseXML(xmlText);
      records.push(...parsed);

      fetched += batchSize;
      onProgress(Math.min(fetched, actualMax), actualMax);

      if (fetched < actualMax) await sleep(DELAY_MS);
    }

    return records;
  }

  /**
   * XML 解析器
   * 從 PubMed XML 中提取所需字段
   */
  function parseXML(xmlText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'text/xml');
    const articles = doc.querySelectorAll('PubmedArticle');
    const results = [];

    articles.forEach(article => {
      try {
        results.push(extractArticle(article));
      } catch (e) {
        // 單篇解析失敗不影響整體
        console.warn('解析單篇文章失敗:', e);
      }
    });

    return results;
  }

  /**
   * 從單個 PubmedArticle 節點提取字段
   */
  function extractArticle(node) {
    // ---- 基本標識 ----
    const pmid = getText(node, 'PMID');
    const doi = getAttrText(node, 'ArticleId[IdType="doi"]') ||
                getText(node, 'ELocationID[EIdType="doi"]') || '';

    // ---- 標題 ----
    const title = getText(node, 'ArticleTitle') || '';

    // ---- 摘要 ----
    const abstractTexts = node.querySelectorAll('AbstractText');
    const abstract = Array.from(abstractTexts)
      .map(n => n.textContent).join(' ').trim();

    // ---- 年份 ----
    const year = extractYear(node);

    // ---- 期刊 ----
    const journal = getText(node, 'Journal > Title') ||
                    getText(node, 'MedlineTA') || '';
    const issn = getText(node, 'ISSN') || '';

    // ---- 作者 ----
    const authors = extractAuthors(node);

    // ---- 機構（第一作者所在機構）----
    const affiliations = extractAffiliations(node);

    // ---- MeSH 詞 ----
    const meshTerms = extractMesh(node);

    // ---- 作者關鍵詞 ----
    const keywords = extractKeywords(node);

    // ---- 文章類型 ----
    const pubTypes = Array.from(node.querySelectorAll('PublicationType'))
      .map(n => n.textContent.trim());

    // ---- 語言 ----
    const language = getText(node, 'Language') || '';

    return {
      pmid,
      doi: doi.toLowerCase().trim(),
      title,
      abstract,
      year,
      journal,
      issn,
      authors,          // [{lastName, firstName, fullName, affiliation, isCorresponding}]
      affiliations,     // [string]
      meshTerms,        // [string]
      keywords,         // [string]
      pubTypes,
      language,
      // 引用次數從 OpenAlex 補充，初始為 null
      citationCount: null,
      // 通信作者國家從 affiliation 解析，初始為 null
      correspondingCountry: null,
      source: 'pubmed'
    };
  }

  /** 提取發表年份，優先用 PubDate > Year，退而求其次用 MedlineDate */
  function extractYear(node) {
    const yearNode = node.querySelector('PubDate > Year');
    if (yearNode) return parseInt(yearNode.textContent, 10);

    const medlineDate = getText(node, 'MedlineDate');
    if (medlineDate) {
      const match = medlineDate.match(/\d{4}/);
      if (match) return parseInt(match[0], 10);
    }

    // 嘗試 ArticleDate
    const articleYear = node.querySelector('ArticleDate > Year');
    if (articleYear) return parseInt(articleYear.textContent, 10);

    return null;
  }

  /** 提取作者列表 */
  function extractAuthors(node) {
    const authorNodes = node.querySelectorAll('Author');
    return Array.from(authorNodes).map((a, idx) => {
      const lastName = getText(a, 'LastName') || '';
      const firstName = getText(a, 'ForeName') || getText(a, 'Initials') || '';
      const fullName = lastName && firstName
        ? `${lastName} ${firstName}`
        : (lastName || getText(a, 'CollectiveName') || '');

      // 作者機構
      const affText = getText(a, 'AffiliationInfo > Affiliation') || '';

      // PubMed 中通信作者沒有專門標記，
      // 通常最後一作者或有 email 的作者視為通信作者
      const hasEmail = affText.includes('@');

      return {
        lastName,
        firstName,
        fullName,
        affiliation: affText,
        isCorresponding: hasEmail
      };
    }).filter(a => a.fullName);
  }

  /** 提取所有機構 */
  function extractAffiliations(node) {
    const affNodes = node.querySelectorAll('AffiliationInfo > Affiliation');
    const affs = Array.from(affNodes)
      .map(n => n.textContent.trim())
      .filter(Boolean);

    // 去重
    return [...new Set(affs)];
  }

  /** 提取 MeSH 詞（主題詞，不含次要詞） */
  function extractMesh(node) {
    const meshNodes = node.querySelectorAll('MeshHeading > DescriptorName');
    return Array.from(meshNodes)
      .map(n => n.textContent.trim())
      .filter(Boolean);
  }

  /** 提取作者關鍵詞 */
  function extractKeywords(node) {
    const kwNodes = node.querySelectorAll('Keyword');
    return Array.from(kwNodes)
      .map(n => n.textContent.trim())
      .filter(Boolean);
  }

  /** 工具：安全取文本 */
  function getText(node, selector) {
    const el = node.querySelector(selector);
    return el ? el.textContent.trim() : '';
  }

  /** 工具：取 ArticleIdList 中特定類型的值 */
  function getAttrText(node, selector) {
    const el = node.querySelector(selector);
    return el ? el.textContent.trim() : '';
  }

  /**
   * 主入口
   * query: PubMed 高級檢索式
   * maxResults: 最大獲取條數
   * onProgress: (stage, fetched, total) => void
   */
  async function search(query, maxResults, onProgress) {
    // 階段1：esearch 獲取總數
    onProgress('esearch', 0, 1);
    const { total, webEnv, queryKey, actualMax } = await esearch(query, maxResults);
    onProgress('esearch', 1, 1);

    // 階段2：efetch 分批獲取
    const records = await efetchAll(
      webEnv, queryKey, actualMax,
      (fetched, total) => onProgress('efetch', fetched, total)
    );

    return {
      total,         // 數據庫中實際總數
      fetched: records.length,
      records
    };
  }

  // 暴露公開接口
  return { search };

})();
