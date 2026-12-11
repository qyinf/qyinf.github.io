---
title: LLM 推理优化
description: 记录 LLM 推理的性能指标，以及 MoE、GDN、QSA、PLE 和 Hyper-Connections 等模块的算子优化思路。
date: 2026-12-12
slug: llm-inference-optimization
---

# LLM 优化记录

优化的本质是充分利用 GPU 的计算能力，主要看下面两个指标（下面是推理公式；如果是训练，把公式里的 **2** 换成 **6** 即可，2 和 6 是按矩阵乘法估算出来的，这里略去推导）：

$$\text{MFU} = \frac{\text{FLOPs}}{t \cdot F_{\text{peak}}} \approx \frac{2 \cdot B \cdot P}{t \cdot N \cdot F_{\text{peak}}}$$

$$\text{AI} = \frac{\text{FLOPs}}{\text{Bytes}} = \frac{2B}{b_w} \quad (\text{FLOPs/Byte})$$

* **$B$**：`batch_size`
* **$P$**：一次前向需要加载的参数量（对固定模型来说是常数）
* **$b_w$**：模型权重存储的数据格式（每参数字节数，如 BF16 为 2，FP8 为 1）
* **$N$**：使用的卡数，$t$ 为单步耗时
* **$F_{\text{peak}}$**：单卡硬件理论峰值算力，只和硬件有关，取决于 **SM** 数量、每个 **SM** 里的 **Tensor Core** 数量以及单个 **Tensor Core** 每时钟周期可完成的浮点计算量（直接查官方文档即可）

怎么理解 **MFU**？对于确定 $F_{\text{peak}}$ 的芯片，模型参数量 $P$ 是固定的，想让算力不浪费，核心就是从**降低耗时 $t$、减少卡数 $N$ 或提高批次 $B$** 入手。

---

## 算子优化

算子侧主要就两件事：**融合**和**调优**。

* **算子融合的本质**：本来一个算子算完得把结果写回显存（HBM），下一个算子再从显存读回来，显存往返开销很大。融合就是让上一个算子算完后，结果直接留在片上寄存器/缓存里给下一个算子用。
* 理论上所有算子都能融，但并不是融了就一定更快：如果下一步需要等很多 block 同步，或者片上缓存（SRAM/寄存器）装不下，融合效果反而会变差。
* 要做好算子融合，必须对模型每一层具体算什么非常熟悉。


* **算子调优**：针对单个算子做底层性能调优，属于写算子层面的活，回头再专门总结。

---

### 1. MoE

#### 数据流向

![alt text](image.png)

#### 核心计算公式

* **选专家（Router）**：$p = \text{Softmax}(X W_r), \quad (g_k, e_k) = \text{TopK}(p)$
* **专家计算（路由 / 共享同构）**：$E_e(x) = \left(\text{SiLU}(x W_{\text{gate}}^{(e)}) \odot (x W_{\text{up}}^{(e)})\right) W_{\text{down}}^{(e)}$
* **收回输出**：$Y = \sum_{k \in \text{TopK}} g_k E_{e_k}(x) + \alpha_{\text{shared}} E_{\text{shared}}(x)$

#### 各环节与优化点

1. **选专家**
`token -> router 打分 -> softmax -> topk`
* **优化**：融合 `softmax` 和 `topk`。


2. **排路由**
* 格式转换：`(token, 专家) -> (专家, token)`
* 开 `EP` 时每张 GPU 只负责特定专家，需要找到对应专家的槽位位置
* 为后续分组 `GEMM` 生成索引
* **优化**：这三个步骤可以融合成一个算子完成。


3. **路由专家上下投影**
`量化 -> 上投影 -> [gate | up] -> SiLU(gate[i]) * up[i] -> 量化 -> 下投影`
* 上下投影本质都是矩阵乘，可以做 GEMM 调优。
* **优化**：融合 `SiLU * up` 和下投影前的量化。
* **量化说明**：MoE 常见把上下投影权重和激活量化到 FP8，不过拿到新模型时仍需核实具体量化方案。


4. **共享专家**
* 路由专家按 `topk` 选中，共享专家是所有 token 都要参与计算，内部计算步骤与路由专家完全一致。


5. **收回专家输出**
* 每个专家的输出都要乘一个系数再加回主干，这个系数只和输入 $X$ 以及门控权重有关，和上下投影无关。
* 路由专家的系数在 `topk` 前就已经算出来了，下投影完直接加权汇总即可；共享专家的门控系数可以新开一个 CUDA stream 并行算。
* **常见融合**：出口做 **AR + HC**（`AllReduce` 把多卡的部分结果汇集后，直接写回四路残差并做分组 RMSNorm）。



#### 可以抄的算子库

* **DeepEP**：高效完成 token 的分发与收回
* **MegaMoE**：把分发 + 专家上下投影激活 + 结果归并整体组织起来，让通信和计算互相掩盖
* **MoonEP**：解决热门专家挤在一张卡上、负载不均的问题
* **HybridEP**：多机多卡场景（兼顾机内 NVLink 与机间通信；区别于偏单机/常规路径的 DeepEP）
* **DeepGEMM**：FP8 矩阵乘调优可以直接参考
* **CUTLASS**：英伟达官方高性能 GEMM 算子模板库

---

### 2. GDN

#### 数据流向

![alt text](image-1.png)

#### 核心计算公式

* **输入投影**：$[Q, K, V, Z, b, a] = X W_{\text{in}}$（随后对 $Q, K$ 做归一化）
* **短卷积与门控准备**：$\tilde{u}_t = \sum_{i=0}^{3} w_i \odot u_{t-i}$，由 $a, b$ 计算衰减率 $g$ 与更新步长 $\beta = \text{sigmoid}(b)$
* **状态递推**：
* 衰减旧状态：$S_{\text{先}} = e^{g} \cdot S_{\text{旧}}$
* 用 $k, v$ 写入更新：$S_{\text{新}} = S_{\text{先}} + \beta (v - S_{\text{先}} k) k^\top$
* 用 $q$ 读出输出：$y = S_{\text{新}} q$


* **输出投影**：$Y = \left(\text{RMSNorm}(y) \odot \text{sigmoid}(z)\right) W_{\text{out}}$

#### 各环节与优化点

1. **输入投影**
`对 X 量化 -> QKVZBA 做 GEMM -> 结果拆开重排 + QK 归一化`
* 把 `QKVZ` 和 `BA` 两次投影合并成一次 GEMM，并视情况把量化与矩阵乘融合（前面模块同理）。
* 合并投影完之后的**拆开重排 + QK 归一化**也可以融合成一个算子。


2. **短卷积**
* 把当前 token 和前 3 个历史 token 的信息做加权求和，计算量很小。
* Prefill 阶段直接取前 3 个 token；Decode 阶段靠 `conv_state` 保存历史，更新完后滚动窗口。
* **优化**：将**卷积计算**和**门控准备**（为下一步状态递推算衰减率 $g$ 和更新步长 $\beta$）融合在一起。


3. **状态递推**
* 这部分可直接抄 **FlashInfer**；带历史状态的递推如果开了 **MTP**，需要专门做回退适配。
* **MTP 双 Bank（LinearReplay）**：验证 3 个草稿 token（加上当前 token 共 4 个）时，会依次推演出 $S_1, S_2, S_3, S_4$，没全接受就要回退。LinearReplay 不在显存里存 4 份大状态矩阵，而是开辟两块交替使用的轻量日志缓冲区（双 Bank）：每轮在同一个验证 kernel 里，先从一块区域读上轮日志把 $S$ 还原到实际接受位置，直接拿来验证本轮新 token，并把本轮日志写进另一块区域；下轮读写互换。既省显存，又省掉单独做状态重建的 kernel。


4. **输出投影**
* 把 `RMSNorm(y) * sigmoid(z) + FP8 量化` 三步融合，最后直接送给输出投影矩阵乘。



---

### 3. QSA

#### 数据流向


![alt text](image-2.png)

#### 核心计算公式

* **Indexer 打分与挑块**：$\text{score}_j = \sum_{h} w_h \cdot \text{ReLU}(Q_{\text{idx}, h} \cdot K_{\text{idx}, h, j}), \quad \mathcal{I} = \text{TopK}(\text{score})$
* **主 Attention（仅算选中块 $\mathcal{I}$）**：$O = \text{Softmax}\!\left(\frac{Q K_{\mathcal{I}}^\top}{\sqrt{d}}\right) V_{\mathcal{I}}$
* **输出投影**：$Y = \left(O \odot \text{sigmoid}(\text{gate})\right) W_O$

#### 各环节与优化点

1. **输入投影**
* 每个 token 需要算出：`QKV`、`Indexer Q/K`、`Attention gate`。
* 同样可以合并 GEMM（目前实现里未必全合并）；若用到 FP8 量化，可共用 $X$ 的最大值，减少量化结果的显存往返。


2. **QK 归一化和 RoPE**
* QK 归一化与 RoPE 两步做算子融合。


3. **Indexer 准备和缓存**
* 每个 token 生成的 `Indexer Q` 用来和历史 `Indexer K` 算分，`Indexer K` 则要写入本层的历史缓存（每层各自维护缓存）。
* **优化 1**：该 token 的 `Indexer K` 写到哪一页、哪些位置，只在第一个 QSA 层统一算一次，后面的层直接复用这份地址信息。
* **优化 2**：前缀命中更新缓存前，一次性把可能被覆盖的历史块 K 和残留状态快照读完，避免分两趟读显存。


4. **给历史块打分与挑块**
* `Indexer Q · 历史 Indexer K 点积 + ReLU + 各 head 加权汇总` 做算子融合。
* `TopK + 按下游需要的顺序写出块号` 做算子融合。


5. **主 Attention 计算**
* 根据上面选出的块号算 Attention，可抄 **FlashAttention** 做算子调优。
* **优化**：直接按页表查页读 K/V 开算，省掉先把分散选中的 K/V 搬运拼进一块连续临时显存的过程。


6. **输出投影**
`合并各段 Attention 结果 -> sigmoid(gate) -> FP8 量化 -> 输出投影`
* **优化**：`合并各段结果 + sigmoid(gate) + FP8 量化` 做算子融合，输出直接喂给输出投影矩阵乘。



---

### 4. PLE

#### 数据流向

![alt text](image-3.png)

#### 核心计算公式

* **n-gram 哈希查表**：$r = \text{hash}(\text{id}_{t-n+1}, \dots, \text{id}_t) \bmod V_{\text{table}}$，查表拼接得到 $e_t$
* **K/V 线性投影**：$[k_t, v_t] = e_t [W_K \mid W_V]$
* **门控缩放**：$\alpha = \text{sigmoid}\!\left(\frac{\text{RMSNorm}(x) \cdot \text{RMSNorm}(k_t)}{\sqrt{d}}\right), \quad \tilde{v}_t = \alpha \cdot v_t$
* **短卷积 + 激活**：$u_t = \text{SiLU}\!\left(w_0 \odot \tilde{v}_{t-9} + w_1 \odot \tilde{v}_{t-6} + w_2 \odot \tilde{v}_{t-3} + w_3 \odot \tilde{v}_t\right)$
* **残差加回**：$x_{\text{新}} = x + u_t$（部分实现为 $x + \tilde{v}_t + u_t$）

#### 各环节与优化点

1. **查词表（n-gram 哈希 + 查 Embedding 表）**
* **算什么**：把当前 token 和前几个 token 的 ID 拼成词组做哈希取余算行号，去只读 Embedding 表抠向量拼成 $e_t$。每个 token 会算出 $N \times K$ 个行号（常见 8～16 个）：$N$ 为 n-gram 种类数（如同时查 2-gram、3-gram 则 $N=2$），$K$ 为每种词组的哈希函数个数（hash heads，如 $K=4$ 或 $8$，用来缓解哈希冲突）。
* **慢在哪**：拆成 2 个 kernel，先写一张临时 ID 表到显存，再读回来查大表，白多一次启动和 HBM 往返。
* **优化**：**哈希计算 + 查表二合一**，片上寄存器算出行号直接取值，临时 ID 表不落显存。


2. **K/V 线性投影（$e_t \to k_t, v_t$）**
* **算什么**：$e_t$ 分别乘 $W_K$ 和 $W_V$，得到比对语境的 $k_t$ 和语义内容 $v_t$。
* **慢在哪**：对同一输入跑 2 次小矩阵乘，$e_t$ 重复读两遍且算力吃不满。
* **优化**：**合并权重**，把 $W_K, W_V$ 两份 BF16 权重拼成宽矩阵，读一遍 $e_t$ 做一次 GEMM。


3. **门控 + 短卷积（顺手更新历史）+ 激活 + 残差相加**
* **算什么（全程只算 1 次卷积）**：先用 $x$ 和 $k_t$ 做门控算出 $\tilde{v}_t$；再读显存 9 行历史隔 3 步取 3 行加上 $\tilde{v}_t$ 做短卷积并过 SiLU 得 $u_t$；顺手踢掉最老一行、写入 $\tilde{v}_t$ 更新历史；最后残差加回主干 $x$。
* **慢在哪**：
* 普通 Decode：碎算子拆开跑，尤其是“读 9 行算卷积”和“挪 9 行写新行”分两趟，9 行历史白搬两遍。
* MTP 投机解码：不敢直接覆写 9 行历史，先写临时区，验证完再单独跑一次 `commit`。


* **优化**：
* **算子融合（普通 Decode）**：读一次 9 行历史算完卷积顺手滚窗写回，并把前后门控、激活、残差一起塞进去（全融成 1 个 kernel，或拆成“门控”+“卷积与历史更新”2 个 kernel）。
* **16 槽环形缓冲（MTP 场景）**：取消挪动 9 行和临时区，固定划 16 个槽位，第 $t$ 个字直接按 `t & 15` 写入；下轮按实际接受位置往前倒查，猜错的字等后续新字自然覆盖，彻底干掉单独的 `commit`。





---

### 5. HC（Hyper-Connections）

HC 就是普通残差连接 `x = x + 子层输出` 的升级版——把主干的 1 条残差流扩成了 **4 条并行残差流**（形状从 `[M, D]` 变成 `[M, 4, D]`），包在每个子层的入口和出口。

#### 数据流向

![alt text](image-4.png)

#### 核心计算公式

* **入口（4 路合 1 路）**：

$$X_{\text{in}} = \sum_{i=0}^{3} w_i X_i \in \mathbb{R}^{M \times D}$$



（其中 $w_i$ 由输入经小投影和 `sigmoid` 门控动态算出）
* **出口（1 路写回 4 路）**：

$$X_i^{\text{new}} = \text{RMSNorm}\!\left(\sum_{j=0}^{3} m_{ij} X_j + \beta_i Y\right), \quad i \in \{0, 1, 2, 3\}$$



（多卡 TP 下，先对各卡部分输出做 AllReduce 得到完整 $Y$，再就地注入四路并做分组 RMSNorm）

#### 优化点

* **入口**：`sigmoid 门控 + 乘四路残差 + 四路归并` 做算子融合；下一层需要 FP8 时，顺手把 FP8 预量化（或算分块最大值）融进去。
* **出口**：
* 单卡：`按门控把子层输出加回四路残差 + 分组 RMSNorm` 做融合（部分版本顺手收集最大值或算 FP8 scale）。
* 多卡 TP：**AR + HC**，把 `AllReduce + 四路残差注入 + 分组 RMSNorm` 融成一个 kernel，减少完整输出 $Y$ 往返 HBM。
