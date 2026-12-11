---
title: LLM 多卡并行
description: 整理 LLM 推理中的张量并行、上下文并行、数据并行与专家并行，以及 KV Cache 和模型权重的显存估算。
date: 2026-12-12
slug: llm-multi-gpu
---

# TP（张量并行）

## 切分 Attention

Attention 层的张量并行通常按**注意力头（Head）维度**进行切分。在模型加载阶段，各张 GPU 便已按 TP 规则切分并持有所属的 $W_Q$、$W_K$、$W_V$（列切分）及输出投影 $W_O$（行切分）权重；前向推理时，各卡只需使用本地权重独立计算对应的注意力头，无需在 Attention 内部跨卡通信。

由于不同注意力架构中 Q 头与 KV 头的映射关系不同，TP 切分下的显存冗余情况也存在明显差异：

- **MHA（Multi-Head Attention）**：每个 Q 头拥有独立的 KV 头（$N_Q = N_{KV}$）。按头数均匀切分后，每张卡仅保存自己负责的 Q/KV 权重以及对应的 KV Cache，卡间无任何冗余存储，显存利用率最高。
- **GQA（Grouped-Query Attention）**：多组 Q 头共享较少的 KV 头（$1 < N_{KV} < N_Q$）。
  - 当 $\text{TP} \le N_{KV}$ 时，KV 头仍可均匀切分，无冗余存储；
  - 当 $\text{TP} > N_{KV}$ 时，多个负责同组 Q 头的 GPU 必须复制同一份 KV 权重，并各自维护一份相同的 KV Cache，从而产生显存冗余（冗余倍数为 $\text{TP} / N_{KV}$）。
- **MQA（Multi-Query Attention）**：所有 Q 头共用唯一一组 KV 头（$N_{KV} = 1$）。在任意 TP 规模下，每张卡都需完整复制该组 KV 权重与 KV Cache。
- **MLA（Multi-Head Latent Attention）**：所有注意力头共享压缩后的低维 KV 潜向量。由于对应的 KV 压缩矩阵无法按头切分，因此无论 TP 如何切分，每张卡都需要完整保存该部分 KV 权重以及对应的 KV Cache。

各卡完成本地注意力头的计算后，会先与本地行切分的 $W_O$ 相乘得到输出的**部分和**，最后在子层出口执行一次 **AllReduce** 将各卡的部分和相加，汇总得到完整的 Attention 层输出。

GDN只能使用TP。

![alt text](image-5.png)

---

## DCP（Decode 上下文并行 / 按历史 KV 切分）

DCP 主要是为了解决 **MLA、MQA 或 $\text{TP} > N_{KV}$ 时 KV Cache 无法按头切分、导致多卡重复存储** 的问题。它的核心思路是：**不再按 Head 切，而是按历史序列（KV 页）切分 KV Cache**，每张卡只存一部分历史 KV。

但按历史切分 KV 会带来一个数学问题：如果每张卡只拿局部 KV 算 Attention，Softmax 的分母缺了其他卡的历史信息，直接算会出错。因此 DCP 的标准做法是：
1. **完整 Q + 局部 KV**：每张卡拿到当前 token 的**完整 Q 头**（可以直接保存完整 $W_Q$ 权重，也可以平时按 TP 分片存 $W_Q$、算 Attention 前做一次 **AllGather** 拼出完整 Q），只与本卡存的那部分历史 KV 页算局部 Attention，并额外记录局部的 **LSE（Log-Sum-Exp）**；
2. **跨卡合并**：最后跨卡通信，利用各卡的局部输出和 LSE 还原出精确的全局 Softmax 结果。

这就是它和普通 TP 的核心区别：
- **普通 TP**：切分 Q 头，但在 MLA/MQA 场景下被迫存**完整 KV Cache**；
- **DCP**：保留（或临时拼出）**完整 Q 头**，把**历史 KV Cache 按页分片**存到各卡，彻底消除 KV 冗余并降低 Decode 阶段的显存读取延迟。

### 不同注意力架构下的取舍（TP vs DCP）

- **MHA**：纯 TP 已经能让 Q 和 KV 都完全不冗余，且出口只需一次 AllReduce，通常不需要上 DCP（除非单条序列极长、单卡塞不下）。
- **GQA**（以 $N_{KV}=4, N_Q=8$ 为例）：
  - **2 卡 / 4 卡（$\text{TP} \le N_{KV}$）**：纯 TP 时每卡分别拿 4Q+2KV 或 2Q+1KV，**已经零冗余**且无需 LSE 合并，直接用纯 TP 即可；
  - **8 卡（$\text{TP} > N_{KV}$）**：纯 TP 下每卡 1Q+1KV，KV Cache 会重复存 **2 份**（$8/4=2$）。此时可以采用 **TP4 × DCP2** 混合切分：按头切 4 组（零重复），组内 2 卡再按历史 KV 页对半切，既消除了 KV 冗余，又降低了单卡读 KV 的延迟。
- **MQA / MLA**：两者特性很像，KV 都无法按头切分，开纯 TP 必然导致 KV Cache 在所有卡上完整复制，因此**最适合用 DCP** 来拆解 KV 显存和访存带宽瓶颈。

---

## DP（数据并行）

DP 为几，就需要维护几份完全相同的模型副本，各副本独立处理不同的用户请求，彼此之间不需要通信，相当于直接按请求维度做并行。

DP 可以和 TP 混合使用。例如在 8 卡上配置 `DP=2, TP=4`，就相当于部署了 2 个完全一致的 4 卡 TP 副本。

但在总卡数固定的前提下，提高 DP 会压缩单个副本可用的 TP 并行数（单卡分摊的权重也会变多），因此实际速度并不一定比纯 TP 更好。

---

## EP（专家并行）

前面讨论的都是 Attention 层的切分方式，但进入 MoE 专家层后，切分逻辑与 Attention **完全解耦**——EP 可以独立决定怎么分配专家，与前面 Attention 用的是 TP 还是 DP 互不影响。

- **路由专家（Routed Experts）**：无论当前卡在 Attention 阶段负责哪些头，在 MoE 阶段既可以把不同专家均匀分散到各张卡上（纯 EP，最常见），也可以让多张卡共同切分同一个大专家（即 **ETP**，专家内张量并行）。
- **共享专家（Shared Experts）**：因为所有 token 都要经过共享专家、且参数量通常不大，工程上一般直接**在每张卡上各存一份副本**（本地直接算，零通信），或者随全局 TP 切分。

---

## CP 上下文并行
用于超长上下文（32K / 64K / 128K+）的 Prefill 降 TTFT，以及长序列训练分摊激活值显存防 OOM。

- 非 Attention 层（FFN / MoE / RMSNorm）：token 间独立，各卡只算自己那 $S/P$ 个 token，零通信。
- Attention 层：各卡必须拿到其他卡的 KV，常见两种实现：
  - Ring Attention：卡间成环，一边算局部 Attention 一边传 KV 给下一张卡，通信计算重叠，最后用 LSE 合并。
  - All-Gather KV：全量或按 chunk 分批拉取各卡 KV 后再算。
- Zigzag（之字形）负载均衡：因果注意力是下三角矩阵（开头字算得快、末尾字算得慢）。设 $P$ 张卡，将序列切成 $2P$ 段，rank $r$ 负责第 $r$ 段和第 $2P-1-r$ 段（开头配末尾），强行把各卡计算量拉成 1:1 均衡。

# 显存估计
记录一些可以拿来估计占用的数据

## KV Cache
BF16：每 token 占 16,320 B（约 16 KB） $\rightarrow$ 1 条 64K 请求需要 $65536 \times 16\text{ KB} \approx \mathbf{1.0\text{ GB}}$；同时跑 20 条 64K 就是 20 GB。

FP8 KV Cache：每 token 降到 8,640 B（约 8.4 KB）（QSA 索引保持 BF16）$\rightarrow$ 1 条 64K 请求降到 ~0.54 GB，同样显存并发直接翻近 1.9 倍。

## GDN
不存历史状态的话GDN特别小，暂时可以忽略不计，存历史状态需要单独计算

## 模型权重
阿巴阿巴，就是一些量化方面的事情，但是现在不想写了，晚安喵
