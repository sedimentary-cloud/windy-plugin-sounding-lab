# Sounding Lab 探空台

一个 Windy 插件：在地图上点一个点，同时给出 **Skew-T** 和 **hodograph**，以及
CAPE/CIN、LCL、切变、SRH、Bunkers 风暴移动、临界角、湿球温度、探空指数和自定义气块。
桌面浏览器与手机 Safari 都可用；Windy 原生 App 目前不支持按 URL 安装第三方插件。

## 功能

- **Skew-T**：竖版（600×760 viewBox），坐标字号加大（13.5/12 px）；等温线、干绝热线、湿绝热线、
  混合比线，T / Td / **Tw 湿球温度（灰虚线）**，LCL 标记，**SB / MU / ML 三条气团状态曲线**
  （下方有显示开关）；横轴 -40…40 °C；**右侧一列风羽**（长划 4 m/s、短划 2 m/s、
  三角旗 20 m/s，中国天气图惯例），按气压层对齐、过密层自动抽稀。鼠标悬停或手机点击
  可钉住最近层的 T/Td/RH 读数；桌面单击、手机长按放置自定义气块。
- **Hodograph**：0–12 km 风矢端轨迹（按高度着色），0.5/1/3/6/9/12 km 彩色圆点，
  **左上角高度色标图例**，0–6 km 切变矢量，Bunkers RM/LM；**拖动 C 标记**移动风暴
  （拖动后 SRH 与临界角实时重算）。视图按轨迹自动平移 + 放大，不再固定以 (0,0) 为中心；
  鼠标悬停或手机点击轨迹附近可钉住最近样本的高度/风速/风向。
- **派生量**：SB/MU/ML 的 CAPE/CIN、LCL 高度/气压、0–1/0–6 km 切变、SRH 0–1/0–3 km、
  Bunkers 右移风暴、临界角；以及 LI/SI/K/TT/SWEAT/BRN/SHIP/STP/EHI、PWAT、
  0 °C/−20 °C 层高度、700–500 hPa 递减率。
- **时间直接跟随 Windy 底部时间轴**（含动画播放），插件内不再有独立滑块。
- 模型切换（按当前地点动态列出，如美国会出现 HRRR）、单点单击换点、右键菜单打开、URL 直达。
- **逐小时探空**（`step: 1` + 服务端插值），跟随 Windy 时间轴；图表上方显示当前有效时间。

## 运行

```bash
npm install
npm start
```

启动后会同时监听：

- `https://localhost:9997/plugin.js`（自签名证书，主入口）
- `http://localhost:9996/plugin.js`（**无证书备用入口**，自签名证书出问题时用）

```bash
# 1. 浏览器打开 https://localhost:9997/plugin.js 接受自签名证书
# 2. 打开 https://www.windy.com/developer-mode，加载该 URL
# 3. 点击地图任意位置
```

端口 9997 是为了避开模板（9999）和 Point Peek（9998）。

### dev server 的请求日志

`npm start` 的终端会为每个请求打印一行：

```
[dev 18:39:16] GET /plugin.js -> 200  origin=https://www.windy.com  ua=Mozilla/5.0 ...
```

这是排查“Windy 说服务器没起来”的关键：

| 现象 | 含义 | 下一步 |
| --- | --- | --- |
| 完全没有日志 | 请求没到服务器 | TLS/证书、浏览器本地网络权限、URL 写错 |
| 只有 `OPTIONS` 没有 `GET` | 预检失败 | 已内置 `Access-Control-Allow-Private-Network`，若仍失败看 Console 的 CORS 报错 |
| 有 `GET`（带 windy 的 origin） | 服务器正常返回 | 问题在插件 JS 运行时，看 Console |

服务器还会返回完整的 CORS/preflight 头：`Access-Control-Allow-Private-Network: true`、
`Cross-Origin-Resource-Policy: cross-origin`、`Cache-Control: no-store`。

## 结构

```
src/
├── plugin.svelte          # 状态、数据请求、布局
├── pluginConfig.ts
├── components/
│   ├── SkewT.svelte       # 纯 SVG 绘制 + 鼠标/触摸读数
│   └── Hodograph.svelte   # 纯 SVG + 拖拽 + 触摸读数
└── lib/
    ├── thermo.ts          # 纯物理：LCL、湿绝热、CAPE/CIN、SRH、Bunkers、临界角、Tw/θw
    ├── profile.ts         # 把 Windy payload 变成 ProfileLevel[]（含真实地面层）
    ├── indices.ts         # LI/SI/K/TT/SWEAT/BRN/SHIP/STP/EHI 等指数
    ├── models.ts          # 按地点解析可用模式
    ├── interaction.ts     # 最近层/最近点
    ├── skewt.ts           # Skew-T 坐标变换与背景线生成
    ├── hodograph.ts       # 视图拟合、圆环、颜色
    └── barbs.ts           # CMA 风羽几何
scripts/
├── validate.ts            # 179 项数值自检（npm test）
├── live-check.ts          # 对 Open-Meteo 的实况交叉验证（npm run check:live）
├── check-bundle.mjs       # 顶层 W/L 遮蔽检查 + stub import
├── dev-server.mjs         # HTTPS 9997 / HTTP 9996
└── publish.mjs            # 手动上传到 windy-plugins.com
```

`lib/` 不依赖 `@windy/*`，所以可以直接在 Node 里跑测试。

## 预报模式列表是随地点变化的

Windy 的点预报模式并非全局固定：HRRR 只覆盖美国、AROME 只覆盖法国/安的列斯/留尼汪等。
插件不硬编码列表，而是：

- 用 `@windy/models` 的 **`getPointProducts({ lat, lon })`** 取该点可用的气压层模式，
  它内部会做局部模式的覆盖范围判断；
- 过滤掉不可能有探空的模式（`cams`/`camsEu` 空气质量、各种海浪模式）；
- 用 `sortPointProducts` 保持 Windy 自己的排序，再分成 **global** 与 **local / high resolution**
  两组 `<optgroup>` 展示，例如美国会出现 `HRRR (CONUS)`；
- 切换地点后如果当前模式在新地区不可用，自动回退到 `ecmwf → gfs → icon → mblue → 第一个可用`，
  并在下拉框下方显示一条黄色提示（例如 “HRRR (CONUS) is not available here — switched to ECMWF”）。

兜底：如果运行时 `@windy/models` 没有暴露（`W.models` 为 undefined），会打印一次警告并退回
`ECMWF / ICON / GFS` 三个全局模式，插件不会因此加载失败。

注意：局部高分辨率模式不一定提供 `sounding` 数据。选中后若提示 “no sounding section”，
换一个全局模式即可。

## 探空指数

指标区最上方是 **Indices & parameters** 标题和 `n/a` 提示，下面按类型分组（每组两列）：
**CAPE / CIN → Levels & moisture → Wind & shear → Stability indices → Severe composites**。
指数公式按 NWS/SPC 定义实现：

| 指数 | 定义 / 公式 | 单位 |
| --- | --- | --- |
| LI | 最低 100 hPa 平均气块抬升到 500 hPa：`T_parcel − T_env` | °C |
| SI | 850 hPa 气块抬升到 500 hPa：`T_parcel − T_env` | °C |
| K | `T850 − T500 + Td850 − (T700 − Td700)` | — |
| TT | `T850 + Td850 − 2·T500` | — |
| SWEAT | USAF 公式（含 850/500 风速风向、TT、Td850） | — |
| BRN | `SBCAPE / (0.5·shear₀₋₆²)` | — |
| SHIP | `(MUCAPE · MR_MU · LR₇₀₀₋₅₀₀ · (−T500) · shear₀₋₆) / 4.4e7` | — |
| STP (fixed) | `(SBCAPE/1500)·(SRH₀₋₁/150)·(shear₀₋₆/20)·LCL项` | — |
| EHI | `MUCAPE · SRH₀₋₃ / 160000` | — |
| PWAT | 可用的整层水汽积分 `∫q dp/g` | mm |
| 0 °C 层 / −20 °C 层 | 温度剖面插值到 0 °C / −20 °C 的高度 | m（整数） |
| LR 700–500 | `(T700 − T500) / Δz` | °C/km |

来源：

- LI / SI / K / TT / SWEAT / BRN 定义：[NWS “Definitions of Atmospheric Variables”](https://www.weather.gov/ffc/gloss2)
- SHIP：[SPC SHIP help](https://origin-east-www-spc.woc.noaa.gov/exper/soundings/help/ship.html)
- STP：[SPC STP help](https://origin-east-www-spc.woc.noaa.gov/exper/soundings/help/stp.html)

### 数据不足时显示 n/a

每个指数返回 `{ value: number | null, reason?: string }`。当探空缺少该指数所需的层或数据
（例如模式顶只到 600 hPa、850 hPa 在地面以下、整层没有 0 °C 交叉）时：

- 指标区显示 **`n/a`**，不会编造数值；
- 鼠标悬停 `n/a` 会显示具体原因，例如 `needs 850, 700 and 500 hPa data`、
  `no 0 °C level in this sounding`；
- 指标区标题旁有一行小字说明 `n/a = not enough levels/data · hover the value`。

注意：SHIP 是环境参数，**不是**预报冰雹尺寸；SPC 原文特别强调这一点。SCP 需要“有效入流层”
（effective inflow layer）和 EBWD，当前只实现了固定的 STP 版本。

## 交互与并发（点选切换时会发生什么）

用户在加载过程中继续点地图，是常态。这里的行为是显式设计过的：

| 场景 | 行为 |
| --- | --- |
| 快速连点多个点（<250 ms） | 250 ms 防抖，只发最后一个请求 |
| 请求进行中又点了新点 | 旧请求被 `AbortController` 取消，序号失效，旧响应永远不会写进界面 |
| 请求进行中切换模型 | 同样取消旧请求，用新模型重新加载当前点 |
| 加载中 | 标题立即显示新点坐标（地名到达后替换），图区显示等高骨架屏，**不显示上一个点的图** |
| 新请求失败 | 显示错误 + `retry`，不会回退到旧数据 |
| 20 s 仍未返回 | 超时中断，提示重试 |
| 地面海拔 | 优先 `header.elevation`；`getElevation()` 最多等 2 s 作兜底，不阻塞探空图 |
| 关闭插件 | 取消进行中的请求与防抖计时器 |
| 拖动 C 标记后换点 | 风暴移动重置为 Bunkers |
| 手动改过风暴移动 | 「reset storm motion to Bunkers」按钮独占一行、100% 宽，放在指标区上方 |
| 时间轴 | 不提供插件内滑块；订阅 `store('timestamp')`，Windy 时间轴一动就重绘 |
| 动画播放 | 每个时间步都会更新探空与派生量（纯本地计算，不再发请求） |
| 时间超出已加载范围 | 取最近的时次并显示黄色提示（例如切到 Archive、或超过 10 天） |
| 手机点击图表 | 钉住最近层/最近样本读数；长按 Skew-T 才放置自定义气块 |

关键实现：`requestSeq`（最新者胜）+ `AbortController`（真正取消网络请求）+
`sounding + elevation` 一起 `Promise.all` 并在同一时刻提交（避免 A 点的高程配 B 点的探空）。

为什么加载时清空旧图：探空图与地点强绑定，留着上一个点的曲线容易误读。骨架屏保持了
同样的高度，所以不会跳版。若更希望“旧图变暗 + 加载中覆盖”，把 `status === 'loading'` 分支
改成保留图表加半透明遮罩即可。

### 手动验收

1. DevTools → Network → Slow 3G。
2. 快速点 5 个不同位置：Network 里应只有 1 个探空请求；地图标记和标题停在最后一个点。
3. 等图出来后再点一个点，立刻再点另一个：前一个请求显示 canceled，最终图对应最后一个点。
4. 加载中切换模型：最终图与下拉框模型一致。
5. Network 设为 Offline 后点地图：出现错误与 `retry`，恢复网络后 retry 成功。
6. 加载中关闭插件：Console 无未捕获异常。

### 时间轴同步是怎么做的

- `store.get('timestamp')` 是 Windy 当前选中的预报时刻（UTC ms）。
- `store.on('timestamp', syncTimeline)` 在用户拖动时间轴、播放动画时都会触发；
  插件只做一件事：把该时间映射到探空时间网格上最近的下标，然后重算曲线和指标。
- 响应按 `step: 1` + `interpolate: true` 请求逐小时数据（默认 10 天；若账号无权请求会退回
  5 天），所以拖动时间轴**不产生新请求**。模式原生只有 3 小时的时次由服务端插值到小时。
- 图表上方始终显示 `valid <时间> · hourly`（或实际的 `3-hourly`），能直接看到当前探空对应的
  有效时间，而不是靠猜。
- 若时间轴落在数据范围之外（Archive 模式、超过 10 天），会取最近的时次并显示：
  `Windy timeline <时间> · nearest sounding step <时间>`。
- 订阅在 `onMount` 注册、`onDestroy` 注销，和 `singleclick` 一样成对管理。

> 雷达/卫星图层用的是 `radarTimestamp` / `satelliteTimestamp`，探空始终跟随预报时间轴
> `timestamp`，这是刻意的。

### 气团状态曲线（SB / MU / ML）

| 曲线 | 定义 | 颜色 |
| --- | --- | --- |
| SB | 地面气块 | 橙 `#ffb84d`，实线 |
| MU | 0–3000 m AGL 内 θe 最高的**探空实有层**，不做密集高度插值 | 紫 `#d17bff`，虚线 |
| ML | 最低 100 hPa 的 θ 与混合比按气压加权平均 | 绿 `#7ee787`，点线 |
| Tw | 湿球温度：同气压下与气块 θe 相同的饱和温度（绝热饱和温度） | 灰 `#9aa0a6`，虚线 |

- 三条气块曲线各自从起始层画到图顶；MU 的起始层画一个小圆点。Tw 是环境曲线，逐层计算。
- 只画轨迹，**不填充**正/负面积。
- Skew-T 下方有 **SB / MU / ML** 三个切换按钮，默认只显示 **MU + ML**（SB 关闭）；
  指标区的 `SBCAPE/SBCIN`、`MUCAPE/MUCIN`、`MLCAPE/MLCIN` 也跟随切换，全部关闭时整组隐藏。
- Tw 曲线对每个环境层计算，画在对应气压处，是真实温度，位于 T 和 Td 之间；饱和时与 T 重合。
- 所有曲线都裁剪在图区矩形内，不会压到右侧风羽或轴标签。

### 点击生成自定义气块

在 Skew-T 图区点击（桌面）或长按约 0.55 s（触摸）会生成一条自定义气块曲线；触摸短按只钉住读数：

- 起始层：点击所在的气压 `p`；温度 `T` 用点击位置的温度。
- 水汽：取该气压上的**环境露点** `Td_env`（不是点击温度），因此气块在起始层是未饱和的。
- 抬升：从 `(p, T)` 沿干绝热到 LCL，再沿湿绝热到图顶。
- 地面端：温度沿干绝热、露点沿等混合比线 `w = w_s(Td_env, p)` 延伸到地面；同一条等混合比线
  继续向上穿过起始层露点，**一直画到 LCL**，在 LCL 与气块温度线相交。
- 它不是 MLCAPE：ML 气块用最低 100 hPa 的平均 T/Td 并从平均气压抬升；这里用的是用户指定的
  T 和该层的环境 Td，属于“自定义气块”。信息盒里的数值不是 ML 气块。

### Hodograph 视图与图例

- 视图不再固定以 (0,0) 为中心：先取 0–12 km 轨迹 + RM/LM + **真实原点**的包围盒，居中后按
  0.72 的填充系数放大，元素之间因此拉开。
- 虽然视图平移到数据中心，**风速圆环仍然以真实原点为圆心**（保留绝对风速语义）；原点在
  视野内时会画一个小十字。
- 圆环标签只在圆环的 45° 位置落进绘图圆内时才显示，避免文字堆在角落。
- 左上角是高度色标（0–12 km 连续渐变）；轨迹上的高度标记改成同色实心圆点，不再逐个写
  “6 km” 之类的文字，拥挤问题随之消失。
- 拖动 C 标记时视图不重算（motion 不参与包围盒），所以拖动过程稳定；点击轨迹附近会钉住最近样本读数。

### 地面点取的是真实站点值，不是海平面换算值

Windy 的 v3 点预报里 `data.temperature` / `data.pressure` 是**海平面换算**过的（压力层
本身就是 MSL 意义），不能直接当作地面点。现在地面点这样构造：

- **温度 / 露点 / 相对湿度 / 风**：优先使用 sounding 里的 `temp-surface`、`dewPoint-surface`、
  `rh-surface`、`wind-surface`、`windDir-surface`（模型地面层的真实气团）；`data.*` 只作兜底。
- **地面海拔**：优先用 `header.elevation`（模型地形高度，与 `gh-<level>` 同一套坐标系）；
  `getElevation()` 的 DEM 结果只作兜底。所有 AGL 高度都用它换算。
- **地面气压**：`data.pressure` 是 MSL，**不再直接使用**。改为从最低的、地面以上的气压层
  （`p₁, z₁, T₁, Td₁`）用测高公式外推到 `z=0`：

  `p_sfc = p₁ · exp(g·z₁ / (Rd·Tv_mean))`

  其中 `Tv_mean` 取地面与最低层的虚温平均。只有在完全没有可用层时才退回 `data.pressure`。
- 地面点加入后，再用这个 `p_sfc` 过滤掉“比地面还低”的气压层。

指标区新增 **Surface p** 一行，方便核对推导出的站点气压。

### 高原站点：不画地面以下的气压层

Windy 现在会为**地面以下**的气压层也返回外插的温度/露点（以前没有）。这些层不能出现在
探空图上，否则廓线会从半空往下多出一截。处理方式：

- 以推导出的站点气压 `p_sfc`（见上一节）为硬边界，**任何 `p > p_sfc − 0.5 hPa` 的模式层都丢弃**；
- 同时丢弃 `z < −1 m`（低于站点）的层，防止模式地形平滑造成的边缘情况；
- 地面点（`z = 0`）始终单独加入，所以曲线从真正的地面开始；
- 气压轴本身不变（仍从 1050 hPa 画起，高海拔站点下方留白是正常的）。

### 数值精度约定

- **高度（km）**：2 位小数——Skew-T 左侧高度刻度、Skew-T 悬停/点击、Hodograph 悬停/点击、
  指标区 LCL。例如 `1.23k`、`6.00 km`。
- **0 °C / −20 °C 层高度**：用米、取整数，例如 `3650 m`。
- **风速 / 风向**：1 位小数——Hodograph 悬停/点击、圆环刻度、指标区切变/风暴移动。
  例如 `18.0 km/h`、`245.0°`。
- Hodograph 左上角的高度色标是连续色带，刻度保持 `0 / 6 / 12 km` 的示意值，不做小数展开。
- 温度/露点/湿球温度 1 位小数，气压取整，CAPE/SRH 取整。

### 移动端：点击读数

手机没有 hover，所以图表增加了点击钉住读数：

- **Skew-T**：在图区点一下，会钉住离该气压最近的真实层，提示内容和鼠标悬停一致（`p·z`、`T/Td/RH`）；再点别处或点图外清除。
- **长按 Skew-T**（约 0.55 s）才会放置自定义气块；短按只读数，避免误触。
- **Hodograph**：点轨迹附近（28 px 内）会钉住最近样本的高度、风速、风向；点空白处清除。
- **拖动 C 标记**才会移动风暴点，避免和“点击读数”冲突。
- 鼠标端行为不变：悬停读数、点击放置自定义气块。
- 手机 Safari 必须先登录 Windy；未登录时打开 `/plugin/sounding-lab` 会被重定向回
  `windy.com/?lat/lon`。Windy 原生 App 目前没有 “install from URL”，也不支持 private 插件。

### 邻近悬停读数

不需要精确压在元素上，靠近即可：

| 图 | 触发 | 显示 |
| --- | --- | --- |
| Skew-T | 鼠标在图区内悬停，或手机点击 | 按**对数气压**吸附到最近的**实际探空层**（不插值到任意高度），画一条水平虚线 + T/Td 圆点，tooltip 显示 `气压 · 高度`、`T · Td · RH` |
| Hodograph | 鼠标距轨迹 ≤ 28 px，或手机点击轨迹附近 | 高亮最近的轨迹点，tooltip 显示 `高度 · 风速（用户单位）· 风向(来向)` |

- 鼠标离开图区清除悬停；点击钉住的读数会保留到下一次点击或点图外。风羽、指标等不受影响。
- Hodograph 拖动 C 标记时悬停读数会自动关闭，松开后再靠近/点击轨迹即可恢复。
- Skew-T 的数值严格来自探空实有层；Hodograph 用的是画出来的 0–12 km、250 m 间隔采样点。

### 风羽

- 单位固定为 **m/s**，不跟随用户的风速单位：长划 = 4 m/s，短划 = 2 m/s，三角旗 = 20 m/s
  （中国天气图惯例）。想改成 5 m/s 长划，改 `src/lib/barbs.ts` 顶部的
  `BARB_FULL = 5`、`BARB_HALF = 2.5`、`BARB_FLAG = 25` 即可。
- 杆指向风的**来向**；北半球风羽画在“从站点看向来向”的右侧。
- 近地面模式层很密（1000/950/925/900 hPa 只差几像素），会自动抽稀到最小 18 px 间距，
  避免风羽叠在一起；抽稀只影响绘制，不影响廓线和派生量。
- 高空急流用的旗/杠间距比常规压缩了约 35%（旗 4.5 px、杠 3.25 px），杆长随元素数量
  自动增长（18–34 px），所以 **100 m/s（5 面旗）也能全部落在杆上**，不会越过锚点被边缘裁掉。
  测试对 40/60/80/100/120 m/s 逐一验证了所有顶点都落在杆的 `0..staff` 范围内。

## 数据与公式约定

- 数据：`getPointForecastData(model, { lat, lon, step: 1, days: 10, interpolate: true },
  { header: true, sounding: true })`；账号无权请求 10 天时退回 5 天。
- 层：`header.availableLevels` 中后缀为 `h` 的项，`850h` → 850 hPa。
- 高度：`gh-<lvl>`（ASL）减去 `header.elevation`（模型地形，AGL）；地面点用 `-surface`
  键，地面气压由最低可用层外推。
- 温度 K → °C；风 m/s；风向是**来向**。
- `u = -spd·sin(dir)`，`v = -spd·cos(dir)`。
- CAPE：SB/MU/ML 气块，干绝热到 LCL，再沿湿绝热；对 `Rd·(Tv_p − Tv_e)·d(ln p)` 积分。
- SRH：Davies-Jones 离散形式，顺时针（veering）为正。
- Bunkers：`V̄₀₋₆ ± 7.5 m/s`（垂直于 0–6 km 切变，指向右侧）。
- 临界角（Esterheld & Giuliano 2008）：`storm motion − surface wind` 的**风暴相对入流**
  与 **0–500 m 切变矢量**的夹角，范围 0–180°。接近 90° 表示低层入流几乎与切变正交，
  streamwise vorticity 最强；用当前风暴移动（默认 Bunkers RM）计算，拖动 C 标记会同步变化。

## 数值验证

```bash
npm test              # 179 项：解析恒等式、独立公式交叉验证、合成廓线已知答案
npm run check:bundle  # 防止顶层 W/L 遮蔽 Windy 全局 + 用 stub 真实 import 一遍 bundle
npm run check:live    # 真实数据：与 Open-Meteo 的 CAPE 对比（需外网）
npm run verify        # build + check:bundle + test
```

> ⚠️ 这条最容易踩：Svelte 会把组件里的常量提升到模块顶层。`const W = 520` 会遮蔽
> Windy 的全局 `W`，导致 `Cannot access 'W' before initialization`，而 Windy 把它
> 显示成“服务器未运行/证书无效”。用 `VIEW_W` 这类名字，或跑 `check:bundle`。

结果（2026-11-30 的实况交叉验证，对比的是 SBCAPE）：

| 站点 | 本插件 SBCAPE | Open-Meteo CAPE | 比值 |
| --- | --- | --- | --- |
| Darwin | 4108 | 4490 | 0.91 |
| Manaus | 2750 | 2770 | 0.99 |
| Singapore | 2679 | 2180 | 1.23 |
| Guilin | 0 | 140 | —（对方为 MU CAPE） |
| Oklahoma / Prague | 0 | 0 | —（稳定层结） |

解析验证要点（当前 179 项）：湿绝热递减率 4.46 K/km（教科书 ~4.4）；LCL 与独立迭代法一致到 1 hPa；
人工 3 K 浮力层 CAPE 与 `Rd·ΔT·ln(p₁/p₂)` 相差 < 1%；顺时针半圆 hodograph 的 SRH =
`πR²`（313.6 vs 314.2）；Bunkers 几何、风向→u/v 均逐位校验；临界角用
0°/90°/180° 三个构造用例，并复现 MetPy 文档示例 67.094°（实测 67.118°）。

详见 [../docs/05-数值验证报告.md](../docs/05-数值验证报告.md)。

## 发布（私有，仅分享 URL）

`pluginConfig.ts` 已设置 `private: true`：插件不会出现在 Windy 的插件库里，但仍托管在
`windy-plugins.com`。拿到 URL 的人可以安装；Windy 不接受把插件放在自己的服务器上。

### 当前状态

- 仓库：`https://github.com/sedimentary-cloud/windy-plugin-sounding-lab`（可改回 private）
- `author` / `repository` 已填，`version` 当前是 **1.0.2**
- `.github/workflows/publish-plugin.yml` 已就绪，secret `WINDY_API_KEY` 已配置
- 1.0.0 / 1.0.1 已验证可安装；当前配置版本是 1.0.2，重新跑 workflow 后 URL 中的版本号
  会变成 1.0.2（以日志为准）

### 发布新版本

1. 改 `pluginConfig.ts` 和 `package.json` 的 `version`（必须一致）
2. commit + push
3. Actions → `publish-plugin` → Run workflow
4. 在 `Publish Plugin` 日志里复制 URL：

```
https://windy-plugins.com/<你的 Windy userId>/windy-plugin-sounding-lab/<version>/plugin.min.js
```

### 一条命令手动发布（不走 GitHub Actions）

在能访问 `node.windy.com` 的机器上：

```bash
WINDY_API_KEY=... WINDY_PLUGIN_REPO=sedimentary-cloud/windy-plugin-sounding-lab npm run release
```

- 会先 `npm run build`，再合并 `plugin-info.json`、打包 `dist` 并上传；
- 上传成功后终端会打印插件 URL；
- 只打包不上传：加 `WINDY_PUBLISH_DRY_RUN=1`；
- 需要 Node 18+ 和 `tar`。

> WSL/这个开发沙箱直连 `node.windy.com` 会超时；用 GitHub Actions 最稳。
> Windows PowerShell 的 `curl.exe -4` 能连到上传端点，但大文件上传不一定稳定。

### 让别人安装

1. 用浏览器打开 https://www.windy.com/plugins，**先登录 Windy**
2. 找到 **Load plugin directly from URL**
3. 粘贴上面的 `plugin.min.js` URL，点 **install untrusted plugin**
4. 安装后打开 https://www.windy.com/plugin/sounding-lab （就是 `routerPath`），或从插件菜单进入

手机浏览器同样可用，但**必须登录**；未登录时打开 `/plugin/...` 会被重定向回
`windy.com/?lat/lon`。Windy 原生 App 没有 “install from URL”，也不支持 private 插件；
官方计划只对未来已审核的公开插件开放 App。

### 更新

重新发布后，已安装用户会收到更新提示，发布超过 7 天后由 Windy 自动更新。每次发布的新 URL
都带版本号，分享新版时用新 URL。

### 注意

`private` 只是“不在插件库中列出”，不是访问控制：拿到 URL 的人都能下载 `plugin.min.js` 并阅读代码。
如果需要真正的权限控制，敏感数据必须放在自己的后端并鉴权，不能把密钥写进插件。

## 首次在 Windy 里运行时的检查清单

`npm test` 覆盖的是物理与数据整形；**真实的 Windy `sounding` 响应**只能在浏览器里验证：

1. 打开插件，Console 里应出现一行 `[sounding-lab] response { keys, headerLevels, soundingKeys, derivedLevels }`。
   `soundingKeys > 0` 且 `derivedLevels > 2` 就说明数据侧正常。
2. 850/500 hPa 的温度应在气候合理范围（中纬 850：−10…15 °C，500：−35…−10 °C）。
3. 如果提示 “response has no sounding section”，在 error 状态点 **log payload** 按钮，
   确认 `sounding` 与 `wind-*` 键是否存在；换模型再试。
4. 点地图换点，两张图应同时更新；拖动 **C 标记**，SRH 数字应变化。
5. 拖动 Windy 底部时间轴：探空与 hodograph 应实时跟着变，控制台不再发新请求。
6. 点播放：曲线随动画逐帧更新；暂停后停在当前时刻。
7. 手机 Safari：点 Skew-T 应钉住最近层读数；长按放置自定义气块；点 hodograph 轨迹应钉住样本读数。

## 故障排查：Windy 说“服务器未运行 / 证书无效”

Windy 的这条提示是**通用兜底文案**，真实原因可能是网络、证书、CORS 或插件 JS 报错。
在 **windy.com 页面的 Console** 里执行这两行，能直接看到真正的错误：

```js
// 1) 能读到配置说明 HTTPS/CORS 基本 OK
await fetch('https://localhost:9997/plugin.json').then(r => r.json())

// 2) 模拟 Windy 真正的加载方式
await import('https://localhost:9997/plugin.js')
```

常见原因：

| Console 报错 | 原因 | 处理 |
| --- | --- | --- |
| `ERR_CERT_AUTHORITY_INVALID` / `ERR_CERT_*` | 证书没被**当前浏览器配置文件**接受，或接受的是 `127.0.0.1` 而加载的是 `localhost` | 在同一浏览器、非无痕窗口里打开完全相同的 URL 并接受；或导入 `tools/windy-dev-cert.pem`；或改用 `http://localhost:9996/plugin.js` |
| `blocked by CORS policy` / `Private Network Access` | 预检缺少 `Access-Control-Allow-Private-Network` | 用本仓库的新 dev server（已带该头）；仍不行就在站点设置里允许“本地网络访问” |
| `ERR_CONNECTION_REFUSED` / `ERR_CONNECTION_RESET` | 端口没转发、服务未启动、或用了 `http` 访问 https 端口 | 确认 `npm start` 在跑、端口映射一致 |
| `Failed to fetch dynamically imported module` + 404 | dev-mode 里粘贴的 URL 路径不对 | 必须精确到 `/plugin.js`，不能是根路径或 `plugin.min.js` 之外的拼写 |
| `Cannot access 'W' before initialization` | 顶层变量 `W` 遮蔽了 Windy 的全局 `W` | 改名（如 `VIEW_W`），跑 `npm run check:bundle` |
| `Cannot destructure ... of undefined` / `W.xxx is not defined` | 插件运行时依赖的 Windy 模块不存在 | 看 Console 具体行号，反馈给开发者 |
| 手机打开 `/plugin/...` 被重定向到 `/?lat/lon` | 浏览器未登录，或该浏览器没装插件 | 登录 Windy，在 windy.com/plugins 用 **Load plugin directly from URL** 安装；装完再打开 |

其他容易忽略的点：

- 浏览器把“继续前往”的例外记在**当前配置文件**里，换浏览器/无痕窗口要重新接受。
- Firefox 的例外是 **host:port** 粒度，换端口要重新接受。
- Safari 对子资源更严格，建议把证书装进系统钥匙串并信任。
- 如果 dev-mode 里还挂着旧 URL 的同名插件，先卸载再加载。
- 插件加载失败后，刷新 windy.com 再点一次，避免缓存失败状态。
- Windy App 里没有 “install from URL”；不要用 App 的插件图标判断网页插件是否可用。

## 已知限制

- 气块只有 SB / MU / ML；没有 effective inflow layer，所以 SCP 和 effective 版 STP 未实现，
  STP 用的是 fixed 版。
- 没有填充 CAPE 正/负面积；T 与 Td 之间填充的是湿度区。
- 指数缺层时显示 `n/a`；`n/a` 的具体原因目前靠 `title` 展示，触屏上看不到详细原因。
- 风暴移动默认 Bunkers，手动拖动后不写回 URL。
- 手机端只支持浏览器（Safari/Chrome）与添加到主屏幕；Windy 原生 App 不支持 URL 安装，
  也不支持 private 插件。
- `private` 插件不在插件库中，只能通过分享的 `plugin.min.js` URL 安装。
- Hodograph 设了 `touch-action: none`，在图表上滑动不会滚动页面；从图表外区域滚动。
- `src/screenshot.jpg` 仍是模板占位图，公开上架前需要替换。
