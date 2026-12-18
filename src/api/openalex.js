/**
 * openalex.js
 * 負責所有 OpenAlex API 的調用
 * 功能：
 * 1. 根據 DOI/PMID 批量補充引用數、國家信息
 * 2. 補充 PubMed 未收錄的交叉學科文獻
 * 3. 與 PubMed 結果去重合併
 */

const OpenAlexAPI = (() => {

  const BASE = 'https://api.openalex.org';
  // 填入郵箱可進入 polite pool，速率更穩定（強烈建議填）
  const EMAIL = 'hughietao@gmail.com';
  const BATCH_SIZE = 50;   // OpenAlex filter 每批最多 50 個 DOI
  const DELAY_MS = 200;

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function fetchWithRetry(url, retries = 3) {
    for (let i = 0; i < retries; i++) {
      try {
        const res = await fetch(url);
        if (res.status === 429) {
          // 被限速，等待後重試
          await sleep(2000 * (i + 1));
          continue;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res;
      } catch (e) {
        if (i === retries - 1) throw e;
        await sleep(1000 * (i + 1));
      }
    }
  }

  /** 構造帶 mailto 的請求 URL */
  function buildUrl(path, params = {}) {
    const p = new URLSearchParams({
      ...params,
      mailto: EMAIL
    });
    return `${BASE}${path}?${p}`;
  }

  /**
   * 將 OpenAlex work 對象轉換為統一的文獻格式
   * 與 PubMed 解析出的結構保持一致
   */
  function normalizeWork(work) {
    // 作者列表
    const authors = (work.authorships || []).map((a, idx) => {
      const name = a.author?.display_name || '';
      const parts = name.split(' ');
      const lastName = parts[parts.length - 1] || '';
      const firstName = parts.slice(0, -1).join(' ');

      // 機構
      const instName = a.institutions?.[0]?.display_name || '';
      const country = a.institutions?.[0]?.country_code || '';

      // OpenAlex 中通信作者用 is_corresponding 標記
      const isCorresponding = a.is_corresponding === true;

      return {
        lastName,
        firstName,
        fullName: name,
        affiliation: instName,
        country,
        isCorresponding
      };
    });

    // 機構去重
    const affiliations = [...new Set(
      (work.authorships || [])
        .flatMap(a => a.institutions || [])
        .map(i => i.display_name)
        .filter(Boolean)
    )];

    // 通信作者國家
    const corrAuthor = authors.find(a => a.isCorresponding);
    const corrCountry = corrAuthor?.country ||
      authors[authors.length - 1]?.country || '';

    // 關鍵詞（OpenAlex concepts 作為關鍵詞補充）
    const keywords = (work.keywords || [])
      .map(k => k.display_name || k.keyword)
      .filter(Boolean);

    const concepts = (work.concepts || [])
      .filter(c => c.score > 0.3)
      .map(c => c.display_name)
      .filter(Boolean);

    // 年份
    const year = work.publication_year || null;

    // DOI 標準化
    const doi = work.doi
      ? work.doi.replace('https://doi.org/', '').toLowerCase().trim()
      : '';

    // PMID
    const pmid = work.ids?.pmid
      ? String(work.ids.pmid).replace('https://pubmed.ncbi.nlm.nih.gov/', '')
      : '';

    return {
      pmid,
      doi,
      title: work.display_name || work.title || '',
      abstract: work.abstract || '',
      year,
      journal: work.primary_location?.source?.display_name || '',
      issn: work.primary_location?.source?.issn_l || '',
      authors,
      affiliations,
      meshTerms: [],
      keywords: [...new Set([...keywords, ...concepts])],
      pubTypes: [work.type || ''],
      language: work.language || '',
      citationCount: work.cited_by_count ?? null,
      correspondingCountry: corrCountry,
      openAlexId: work.id || '',
      source: 'openalex'
    };
  }

  /**
   * 批量補充引用數和國家信息
   * 輸入：PubMed 解析出的 records 數組
   * 輸出：records 數組，citationCount 和 correspondingCountry 已填充
   */
  async function enrichRecords(records, onProgress) {
    // 只處理有 DOI 的記錄
    const withDoi = records.filter(r => r.doi);
    const withoutDoi = records.filter(r => !r.doi);

    const enriched = [...withoutDoi];
    let processed = 0;

    for (let i = 0; i < withDoi.length; i += BATCH_SIZE) {
      const batch = withDoi.slice(i, i + BATCH_SIZE);
      const dois = batch.map(r => r.doi);

      try {
        const filter = `doi:${dois.join('|doi:')}`;
        const url = buildUrl('/works', {
          filter,
          select: 'doi,ids,cited_by_count,authorships',
          per_page: BATCH_SIZE
        });

        const res = await fetchWithRetry(url);
        const data = await res.json();
        const works = data.results || [];

        // 建立 doi → work 的映射
        const workMap = {};
        works.forEach(w => {
          if (w.doi) {
            const normDoi = w.doi.replace('https://doi.org/', '').toLowerCase().trim();
            workMap[normDoi] = w;
          }
        });

        // 將 OpenAlex 數據合併回 PubMed 記錄
        batch.forEach(record => {
          const work = workMap[record.doi];
          if (work) {
            record.citationCount = work.cited_by_count ?? 0;
            record.openAlexId = work.id || '';

            // 補充通信作者國家
            const authorships = work.authorships || [];
            const corrA = authorships.find(a => a.is_corresponding);
            const targetA = corrA || authorships[authorships.length - 1];
            if (targetA?.institutions?.[0]?.country_code) {
              record.correspondingCountry = targetA.institutions[0].country_code;
            }
          }
          enriched.push(record);
        });

      } catch (e) {
        console.warn(`OpenAlex 批量查詢失敗 (batch ${i}):`, e);
        // 失敗的批次直接原樣保留
        enriched.push(...batch);
      }

      processed += batch.length;
      onProgress(processed, withDoi.length);

      if (i + BATCH_SIZE < withDoi.length) await sleep(DELAY_MS);
    }

    return enriched;
  }

  /**
   * 用 OpenAlex 檢索補充 PubMed 未收錄的文獻
   * 把 PubMed 檢索式的核心關鍵詞轉換為 OpenAlex 的 search 參數
   */
  async function searchSupplementary(query, existingDois, maxSupp, onProgress) {
    // 從 PubMed 檢索式中提取核心關鍵詞（去掉 MeSH 標記和邏輯符）
    const coreKeywords = extractCoreKeywords(query);
    if (!coreKeywords) return [];

    const suppRecords = [];
    let cursor = '*';
    let fetched = 0;
    const perPage = 200;

    // 建立已有 DOI 集合用於去重
    const existingDoiSet = new Set(existingDois.map(d => d.toLowerCase().trim()));

    while (fetched < maxSupp) {
      try {
        const url = buildUrl('/works', {
          search: coreKeywords,
          filter: 'type:article',
          select: [
            'id', 'doi', 'ids', 'display_name', 'publication_year',
            'cited_by_count', 'authorships', 'primary_location',
            'keywords', 'concepts', 'abstract_inverted_index',
            'language', 'type'
          ].join(','),
          sort: 'cited_by_count:desc',
          per_page: perPage,
          cursor
        });

        const res = await fetchWithRetry(url);
        const data = await res.json();
        const works = data.results || [];

        if (works.length === 0) break;

        works.forEach(work => {
          const normDoi = work.doi
            ? work.doi.replace('https://doi.org/', '').toLowerCase().trim()
            : '';

          // 跳過已有的文獻
          if (normDoi && existingDoiSet.has(normDoi)) return;
          if (normDoi) existingDoiSet.add(normDoi);

          const record = normalizeWork(work);
          // 補充摘要（OpenAlex 用倒排索引存摘要，需要重建）
          record.abstract = reconstructAbstract(work.abstract_inverted_index);
          suppRecords.push(record);
        });

        fetched += works.length;
        onProgress(fetched, maxSupp);

        // 翻頁
        cursor = data.meta?.next_cursor;
        if (!cursor) break;

        await sleep(DELAY_MS);

      } catch (e) {
        console.warn('OpenAlex 補充檢索失敗:', e);
        break;
      }
    }

    return suppRecords;
  }

  /**
   * 重建摘要
   * OpenAlex 的 abstract_inverted_index 格式：
   * { "word": [position1, position2, ...], ... }
   */
  function reconstructAbstract(invertedIndex) {
    if (!invertedIndex) return '';
    try {
      const positions = [];
      Object.entries(invertedIndex).forEach(([word, locs]) => {
        locs.forEach(pos => positions.push({ pos, word }));
      });
      positions.sort((a, b) => a.pos - b.pos);
      return positions.map(p => p.word).join(' ');
    } catch {
      return '';
    }
  }

  /**
   * 從 PubMed 檢索式中提取核心關鍵詞
   * 用於 OpenAlex 的 search 參數
   * 例如：
   * ("machine learning"[Title/Abstract]) AND "cancer"[MeSH Terms]
   * → machine learning cancer
   */
  function extractCoreKeywords(query) {
    return query
      // 去掉字段標記
      .replace(/\[[\w\/\s]+\]/g, '')
      // 去掉括號
      .replace(/[()]/g, '')
      // 去掉邏輯運算符
      .replace(/\b(AND|OR|NOT)\b/g, '')
      // 去掉日期範圍
      .replace(/"\d{4}":\s*"\d{4}"/g, '')
      // 去掉多餘引號和空格
      .replace(/"/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200); // OpenAlex search 建議不超過200字符
  }

  /**
   * 去重合併
   * 優先保留 PubMed 記錄（MeSH 詞更完整），
   * OpenAlex 的引用數和國家信息合併進來
   */
  function mergeRecords(pubmedRecords, openAlexRecords) {
    const merged = [...pubmedRecords];
    const doiSet = new Set(pubmedRecords.map(r => r.doi).filter(Boolean));
    const pmidSet = new Set(pubmedRecords.map(r => r.pmid).filter(Boolean));

    openAlexRecords.forEach(oaRecord => {
      const doiDup = oaRecord.doi && doiSet.has(oaRecord.doi);
      const pmidDup = oaRecord.pmid && pmidSet.has(oaRecord.pmid);

      if (!doiDup && !pmidDup) {
        merged.push(oaRecord);
        if (oaRecord.doi) doiSet.add(oaRecord.doi);
        if (oaRecord.pmid) pmidSet.add(oaRecord.pmid);
      }
    });

    return merged;
  }

  /**
   * 國家代碼轉中文名
   * 覆蓋文獻計量分析中最常見的國家
   */
  const COUNTRY_NAMES = {
    US: '美國', CN: '中國', GB: '英國', DE: '德國', JP: '日本',
    FR: '法國', IT: '意大利', CA: '加拿大', AU: '澳大利亞', KR: '韓國',
    NL: '荷蘭', ES: '西班牙', IN: '印度', BR: '巴西', CH: '瑞士',
    SE: '瑞典', TR: '土耳其', PL: '波蘭', BE: '比利時', DK: '丹麥',
    FI: '芬蘭', NO: '挪威', AT: '奧地利', PT: '葡萄牙', GR: '希臘',
    CZ: '捷克', HU: '匈牙利', RO: '羅馬尼亞', RU: '俄羅斯', IL: '以色列',
    SG: '新加坡', TW: '台灣', HK: '香港', MX: '墨西哥', AR: '阿根廷',
    ZA: '南非', EG: '埃及', SA: '沙特阿拉伯', IR: '伊朗', PK: '巴基斯坦',
    NZ: '新西蘭', MY: '馬來西亞', TH: '泰國', ID: '印度尼西亞',
    NG: '尼日利亞', CL: '智利', CO: '哥倫比亞', UA: '烏克蘭'
  };

  function getCountryName(code) {
    if (!code) return '未知';
    return COUNTRY_NAMES[code.toUpperCase()] || code;
  }

  // 暴露公開接口
  return {
    enrichRecords,
    searchSupplementary,
    mergeRecords,
    getCountryName,
    normalizeWork
  };

})();
