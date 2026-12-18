"""
analysis.py
在 Pyodide（瀏覽器內 Python）中運行的重計算模塊
功能：關鍵詞共現矩陣的因子分析（PCA + varimax 旋轉）
輸入輸出均為 JSON 字符串，與 JS 層解耦
"""

import json
import numpy as np


def varimax(Phi, gamma=1.0, q=100, tol=1e-6):
    """varimax 正交旋轉，讓每個關鍵詞儘量只在一個因子上有高載荷"""
    p, k = Phi.shape
    R = np.eye(k)
    d = 0.0
    for _ in range(q):
        L = Phi @ R
        u, s, vh = np.linalg.svd(
            Phi.T @ (L ** 3 - (gamma / p) * L @ np.diag(np.diag(L.T @ L)))
        )
        R = u @ vh
        d_new = float(np.sum(s))
        if d_new < d * (1 + tol):
            break
        d = d_new
    return Phi @ R


def factor_analysis(payload_json):
    """
    輸入 JSON：
    {
      "keywords": ["kw1", ...],
      "freq":     [n1, ...],          # 各關鍵詞總出現次數
      "matrix":   [[0, c, ...], ...]  # 共現次數矩陣（對稱）
    }
    輸出 JSON：
    {
      "clusters": [
        {
          "clusterId": int,
          "representative": str,   # 該因子載荷最高的關鍵詞
          "keywords": [...],      # 歸屬該因子的關鍵詞
          "loadings": {...},      # 關鍵詞 -> 最大載荷
          "centrality": float,    # 因子內平均相似度（戰略坐標 x 軸）
          "density": float,       # 因子內載荷均值（y 軸）
          "size": int
        }, ...
      ],
      "nFactors": int,
      "eigenvalues": [...],
      "varianceExplained": float
    }
    """
    payload = json.loads(payload_json)
    kws = payload["keywords"]
    freq = np.array(payload["freq"], dtype=float)
    M = np.array(payload["matrix"], dtype=float)
    n = len(kws)

    if n < 4 or M.shape[0] != n:
        return json.dumps({"error": "insufficient keywords for factor analysis"})

    # 用余弦相似度把共現矩陣歸一化為相關矩陣
    denom = np.sqrt(np.outer(freq, freq))
    denom[denom == 0] = 1.0
    S = np.clip(M / denom, 0.0, 1.0)
    # 對角線置 1（自相關）
    np.fill_diagonal(S, 1.0)

    # 特徵分解
    eigvals, eigvecs = np.linalg.eigh(S)
    # eigh 升序返回，翻轉為降序
    eigvals = eigvals[::-1]
    eigvecs = eigvecs[:, ::-1]

    # Kaiser 準則：保留特徵值 > 1 的因子，限制在 2~8 個
    kaiser = int(np.sum(eigvals > 1.0))
    n_factors = max(2, min(8, kaiser if kaiser >= 2 else 2))
    n_factors = min(n_factors, n - 1)

    total_var = float(np.sum(eigvals)) or 1.0
    variance_explained = float(np.sum(eigvals[:n_factors]) / total_var)

    # 未旋轉載荷 = 特徵向量 * sqrt(特徵值)
    L_raw = eigvecs[:, :n_factors] * np.sqrt(np.maximum(eigvals[:n_factors], 0.0))

    # 載荷截斷到合理區間後做 varimax 旋轉
    L_raw = np.clip(L_raw, -1.0, 1.0)
    L = varimax(L_raw)
    L = np.clip(L, -1.0, 1.0)

    # 每個關鍵詞歸入絕對載荷最大的因子
    assign = np.argmax(np.abs(L), axis=1)
    max_loading = np.max(np.abs(L), axis=1)

    clusters = []
    for f in range(n_factors):
        member_idx = [i for i in range(n) if assign[i] == f]
        if not member_idx:
            continue

        # 代表詞：因子內載荷最高者
        rep_local = max(member_idx, key=lambda i: max_loading[i])

        # 中心性：成員間平均余弦相似度（與網絡中心性含義對齊）
        sims = [
            float(S[i][j])
            for pos_i, i in enumerate(member_idx)
            for j in member_idx[pos_i + 1:]
        ]
        centrality = float(np.mean(sims)) if sims else 0.0

        # 密度：成員在該因子上的平均載荷
        density = float(np.mean([max_loading[i] for i in member_idx]))

        # 按載荷強度排序成員
        member_idx.sort(key=lambda i: -max_loading[i])

        clusters.append({
            "clusterId": len(clusters),
            "representative": kws[rep_local],
            "keywords": [kws[i] for i in member_idx],
            "loadings": {kws[i]: round(float(max_loading[i]), 3)
                         for i in member_idx[:20]},
            "centrality": round(centrality, 3),
            "density": round(density, 3),
            "size": len(member_idx),
        })

    return json.dumps({
        "clusters": clusters,
        "nFactors": n_factors,
        "eigenvalues": [round(float(v), 3) for v in eigvals[:n_factors]],
        "varianceExplained": round(variance_explained, 3),
    })
