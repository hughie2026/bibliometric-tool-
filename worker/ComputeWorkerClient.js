/**
 * ComputeWorkerClient.js
 * 主線程側的 Worker 通信封裝
 * 把 Worker 的消息回調包裝成 Promise，方便在 async 函數中使用
 */

const ComputeWorker = (() => {

  let worker = null;
  let pendingTasks = {};
  let taskIdCounter = 0;

  /** 懶加載 Worker（首次調用時初始化） */
  function getWorker() {
    if (worker) return worker;

    try {
      worker = new Worker('worker/compute.worker.js');
    } catch (e) {
      console.warn('Web Worker 加載失敗，回退到主線程計算：', e);
      return null;
    }

    worker.onmessage = function (e) {
      const { id, result, error, progress } = e.data;

      // 進度消息（NMF 計算中途上報）
      if (progress !== undefined && !id) {
        return;
      }

      const pending = pendingTasks[id];
      if (!pending) return;

      delete pendingTasks[id];

      if (error) {
        pending.reject(new Error(error));
      } else {
        pending.resolve(result);
      }
    };

    worker.onerror = function (e) {
      console.error('Worker 錯誤：', e);
      // 把所有等待中的任務標記為失敗
      Object.entries(pendingTasks).forEach(([id, pending]) => {
        delete pendingTasks[id];
        pending.reject(new Error('Worker 崩潰：' + e.message));
      });
      worker = null;
    };

    return worker;
  }

  /**
   * 發送任務到 Worker
   * 返回 Promise，resolve 時得到計算結果
   * 若 Worker 不可用，返回 null 讓調用方回退到主線程計算
   */
  function run(task, payload) {
    const w = getWorker();
    if (!w) return Promise.resolve(null);

    const id = ++taskIdCounter;

    return new Promise((resolve, reject) => {
      pendingTasks[id] = { resolve, reject };
      w.postMessage({ id, task, payload });
    });
  }

  /** 超時包裝，避免 Worker 無限掛起 */
  function runWithTimeout(task, payload, timeoutMs) {
    const timeout = timeoutMs || 30000;
    return Promise.race([
      run(task, payload),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Worker 任務超時：' + task)), timeout)
      )
    ]);
  }

  /* ============================================================
     語義化接口：每個任務類型一個函數
  ============================================================ */

  async function louvain(nodes, edges) {
    const result = await runWithTimeout('louvain', { nodes, edges }, 10000);
    return result;
  }

  async function forceLayout(nodes, edges, width, height, iterations) {
    const result = await runWithTimeout(
      'forceLayout',
      { nodes, edges, width, height, iterations },
      20000
    );
    return result;
  }

  async function nmf(matrix, keywords, freqMap, nTopics) {
    const result = await runWithTimeout(
      'nmf',
      { matrix, keywords, freqMap, nTopics },
      60000
    );
    return result;
  }

  async function buildCoMatrix(kwByDoc, freqMap, topN) {
    const result = await runWithTimeout(
      'buildCoMatrix',
      { kwByDoc, freqMap, topN },
      15000
    );
    return result;
  }

  /** 終止 Worker（頁面卸載時調用） */
  function terminate() {
    if (worker) {
      worker.terminate();
      worker = null;
      pendingTasks = {};
    }
  }

  window.addEventListener('beforeunload', terminate);

  return { louvain, forceLayout, nmf, buildCoMatrix, terminate };

})();
