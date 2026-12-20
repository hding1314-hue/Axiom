<h1 align="center"><img src="showcase/identity.svg" width="100%" alt="Sculta Rattle · Rust → Rattle · OBJ"></h1>

<p align="center">
  <strong>Sculta 是基于 Rattle 的开源三维建模工具。</strong> 通过 MCP 让 AI 生成参数化零件、检查装配干涉、导出行星齿轮动画。在离线 Studio 中查看大型 OBJ 和 STL 模型。<br>
  <strong>Sculta is an open-source 3D modeling toolkit built with Rattle.</strong> Use MCP to design parametric parts with AI, check assemblies for interference and animate planetary gears. Explore large OBJ and STL models offline in Studio.
</p>

<p align="center">
  <a href="#films">宣传片 · Films</a>　/　<a href="#build-and-run">快速开始 · Quick start</a>　/　<a href="#box-benchmarks">性能 · Benchmarks</a>　/　<a href="#gallery">模型 · Gallery</a>　/　<a href="#migration">迁移 · Migration</a>
</p>

### 让 AI 直接建模 · Local MCP server

在本机克隆仓库后执行以下命令。需要 GNU Make、rustc 和 Python 3.10+。  
Run from the repository root. The server uses local stdio and the compiled Sculta CLI.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r tools/requirements-mcp.txt
make
.venv/bin/python tests/mcp_stdio.py
```

在支持本地 stdio 的客户端配置中加入以下条目，将路径替换为实际绝对路径，重启客户端。  
For clients using `mcpServers`, replace the paths and restart the client.

```json
{
  "mcpServers": {
    "sculta": {
      "command": "/absolute/path/sculta-rattle/.venv/bin/python",
      "args": ["/absolute/path/sculta-rattle/tools/sculta_mcp.py",
               "--output-dir", "/absolute/path/sculta-models"]
    }
  }
}
```

> 用 Sculta 生成外径 24、内径 18、高 30 的空心管，96 段，导出 STL，告诉我保存位置。

The corresponding call is `sculta_pipe` with `{"outer_radius":12,"inner_radius":9,"height":30,"segments":96,"format":"stl"}`.
Other tools: `sculta_box`, `sculta_frustum`, `sculta_cylinder`, `sculta_cone`, `sculta_sphere`, `sculta_torus`, `sculta_revolve`.
All eight save unique local files (OBJ by default, binary STL on request) and return the path, byte size, XYZ extents and mesh counts. Output defaults to `build/models`. Units are chosen by the caller. Open the saved path in Studio for preview. The server can also edit local solids using the following tool.

#### 参数化机械零件 · Mechanical parts

> 生成模数 1、齿宽 6 的行星齿轮组。太阳轮 24 齿，行星轮 18 齿，共 3 个。把返回的 parts 交给 sculta_assemble，检查静态干涉并输出爆炸图和零件清单。

Each tool accepts `format` (OBJ by default, or STL). Use one length unit throughout. All bores are diameters. These are reference meshes for layout and fit studies. No manufacturing tolerances, strength ratings or standards compliance are implied.

| Tool | Example inputs |
| --- | --- |
| `sculta_gear` | `{"teeth":24,"module":2,"width":8,"bore":10}` |
| `sculta_planetary` | `{"module":1,"width":6,"sun_teeth":24,"planet_teeth":18,"planets":3}` |
| `sculta_fastener` | `{"kind":"bolt","diameter":8,"length":30,"outer":13}` |
| `sculta_flange` | `{"outer":80,"bore":20,"thickness":8,"bolt_circle":60,"hole_diameter":6,"holes":6}` |
| `sculta_coupling` | `{"outer":24,"length":35,"bore_a":10,"bore_b":12}` |
| `sculta_spring` | `{"mean_diameter":20,"wire":2,"pitch":5,"turns":6}` |
| `sculta_bearing` | `{"outer":32,"bore":12,"width":10,"balls":8}` |

- The 20° spur gear uses sampled involute flanks and simplified roots. Planetary output includes sun, planet and ring files. Pass the returned `parts` directly to `sculta_assemble`. The example gives a 60-tooth ring and a nominal 3.5:1 ratio with fixed ring, sun input and carrier output. The static meshes omit the carrier and shafts. Use `sculta_planetary_motion` for a motion preview.
- Fastener kinds are `bolt`, `nut` and `washer`. Specify shank diameter and length for bolts or through-hole diameter and thickness for nuts and washers. Outer is hex width across flats or washer diameter. Bolt head height is 0.65 times shank diameter. Threads are omitted.
- The bearing uses separate balls and straight rings without a cage or grooves. The spring has open coils and flat section caps. Flanges return hole centers for placing fasteners.

#### 行星齿轮动画 · Planetary motion

> 让太阳轮以每分钟 21 转驱动三个行星轮，固定内齿圈，导出 4 秒 MP4，并列出发生齿形干涉的帧。

Update MCP dependencies with `.venv/bin/python -m pip install -r tools/requirements-mcp.txt` and restart the server. Call `sculta_planetary_motion` with

```json
{"module":1,"width":6,"sun_teeth":24,"planet_teeth":18,"planets":3,"rpm":21,"seconds":4,"fps":24}
```

The 960 × 540 MP4 shows the carrier orbit at 6 rpm and each planet spinning at −14 rpm in the fixed frame. Negative input reverses motion. Try `phase_error_deg: 10` to offset all planets by half a tooth in this example.

每帧检查各行星轮与太阳轮、内齿圈的重叠。返回视频路径、从 0 开始的干涉帧编号和单对齿轮最大重叠体积。帧间干涉可能漏检。提高帧率或降低转速可增加每转采样数。

`interference_frames` flags sampled overlap areas above 10⁻⁶ × module². `peak_pair_volume` is the largest sampled pair area times face width, in cubic model units. This is a kinematic preview with simplified roots. It excludes loads, deformation and between-frame checks.

#### 装配、干涉检测与零件清单 · Static assemblies

> 将底座与两个端盖装配，端盖分别贴合上下表面。检查是否互相穿透，导出装配 OBJ、爆炸图和 BOM。

Call `sculta_assemble` with closed model basenames from the output folder. Replace the example names with your saved files.

```json
{
  "parts": [
    {"name":"base","filename":"housing.obj"},
    {"name":"top","filename":"cap.stl","mate_to":"base","placement":"+z"},
    {"name":"bottom","filename":"cap.stl","mate_to":"base","placement":"-z","rotate_deg":[180,0,0]}
  ],
  "explode_axis":"z",
  "explode_gap":5,
  "contact_tolerance":0.001
}
```

- Each instance needs a unique ASCII identifier. Rotate about the origin in XYZ degrees. With `mate_to`, align bounding-box centers or place outside an earlier part’s ±X, ±Y or ±Z bounding face. Apply `offset` in world coordinates last. These are static placements, not joint constraints.
- Pair checks use the assembled positions. Positive intersection volume reports `interference`. Touching or a gap within tolerance reports `contact`. Other pairs report `separate`. Always choose a tolerance appropriate for the mesh resolution and model units.
- The OBJ keeps named objects in place. The CSV groups identical source filenames. Only the four-view PNG moves parts apart, ordered by center along the explosion axis. The response includes per-instance translations, preview shifts, pair classifications, overlap volumes and all three paths.
- Limits: 2–16 instances, 100,000 triangles including repeats. Inputs stay unchanged. Interference volumes are mesh estimates, not manufacturing clearance guarantees.

#### 截面测量与矢量导出 · Cross sections

> 用 sculta_section 在管件 Z=0 处切片，测量扣除内孔后的净面积和内外轮廓总长，导出 DXF。

```json
{"filename":"pipe-example.stl","axis":"z","offset":0,"format":"dxf"}
```

Choose a closed OBJ or binary STL in the output folder. The plane uses an **absolute coordinate** strictly inside the object's range. X, Y and Z cuts return YZ, ZX and XY coordinates respectively. For a centered 40 × 24 × 12 box, Z=0 yields a 40 × 24 rectangle, area 960 and perimeter 128.

- SVG (default) uses even-odd fill to display cavities. DXF writes closed R12 polylines in model coordinates. Set the matching units when importing into CAD.
- `area` excludes holes. `perimeter` adds every boundary. `dimensions_uv` spans all contours. Curved surfaces follow the mesh facets. No kerf compensation is applied.
- The tool saves a new file without changing the solid. Pick another offset if the plane falls in a gap or coincides with a face.

#### 修复、减面与四视图 · Repair, simplification and previews

> 检查输出目录中的 part.obj。修正重复面和法线，保留设计开口。对闭合模型尝试减到 1500 个三角面，体积变化控制在 2% 内。对结果重新检查尺寸，返回正视、右视、俯视和轴测图。

Update dependencies with `.venv/bin/python -m pip install -r tools/requirements-mcp.txt` and restart the MCP client. Use only basenames in the configured output directory. OBJ inputs and repair inputs are limited to 16 MiB. Rendering, inspection and simplification also accept binary STL up to 500,000 triangles (25,000,084 bytes). Each successful operation saves a new file.

| Tool | Example arguments | Behavior |
| --- | --- | --- |
| `sculta_repair` | `{"filename":"part.obj","fill_small_holes":false}` | Weld identical coordinates, remove duplicate and zero-area triangles and fix winding on a single shell. Up to 100k triangles. Open meshes fail unless explicitly patched. |
| `sculta_simplify` | `{"filename":"part.obj","target_triangles":1500,"max_volume_change":0.02}` | Quadric reduction for closed solids up to 500k triangles. Returns actual count and relative volume change. Rejects changes in the list of shell genera. |
| `sculta_render` | `{"filename":"part.obj","view_size":384}` | Full-resolution CPU depth-buffer preview for up to 500k triangles. Each view is 128–768 pixels. Returns a PNG image and its local path. |

Repair and reduction accept `"format":"stl"` or default to OBJ. Enable `fill_small_holes` only for unintended triangular or quadrilateral openings. Recheck dimensions with `sculta_inspect` since a volume tolerance does not bound local surface error. The image helps a vision-capable client review geometry. It contains no textures.

#### 一次返回四视图和检测结果 · Preview and inspect together

> 用 sculta_render 检查 part.stl，预期尺寸为 40 × 24 × 12，公差 0.01。展示四视图，分别说明尺寸是否达标、网格是否闭合。

```json
{"filename":"part.stl","view_size":384,"expected_xyz":[40,24,12],"tolerance":0.01}
```

Providing `expected_xyz` or setting `inspect` to true adds a structured inspection report and a text copy after the PNG. The original mesh is read once and rendered without decimation. An open surface can still be previewed with a null volume. If a view exceeds 80 million candidate pixels due to overlapping geometry, reduce `view_size` or simplify a copy. Run `python3 tests/preview_bench.py` for a local timing of the rendering stage alone.

#### 模型检测与尺寸验收 · Mesh inspection

> 请生成 40 × 24 × 12 的盒体，导出 STL。取返回路径中的文件名，用 sculta_inspect 按 0.01 的绝对公差检查尺寸，报告面积、体积和是否有开口。

Call `sculta_inspect` with a basename in the configured output directory. For example, replace the filename below with the one returned by a generation tool.

```json
{"filename":"box-example.stl","expected_xyz":[40,24,12],"tolerance":0.01}
```

The box has surface area **3456** square units and volume **11520** cubic units. Check `solid_check_passed` and `dimensions_match` separately. Bounds use referenced vertices and deviations are measured minus expected. Omit `expected_xyz` to skip the dimension comparison. Measurements describe the tessellated mesh.

The inspector reports open edges, edges shared by more than two triangles, inconsistent winding and zero-area triangles. A failed solid check returns null volume. OBJ connectivity uses vertex indices and binary STL uses exact coordinate matches. These checks do not certify printability or rule out self-intersections. Read-only, up to 500,000 triangles. OBJ up to 16 MiB or binary STL up to 25,000,084 bytes.

大模型检查压测（Linux） · After building the CLI and installing MCP dependencies, run `python3 tests/bench_inspect.py --parallel`. Each worker checks a 262,144-triangle torus. The script reports three fresh-process runs per format (inspection milliseconds excluding imports, peak process RSS in MiB, volume), then checks four concurrent processes. Omit `--parallel` on memory-limited hosts. Existing per-file limits still apply.

#### 组合建模与编辑 · AI solid editing

更新依赖后重启 MCP 服务。示例提示词「制作外径 80、厚 8 的法兰，凸台直径 36、高出 11，中心通孔直径 16，在直径 60 的分度圆上均布六个直径 6 的通孔，保存 STL。」

Call `sculta_compose` with these arguments. Sculta generates the primitives and Manifold performs mesh Booleans in Python.

```json
{
  "format": "stl",
  "steps": [
    {"op":"base","shape":"cylinder","dimensions":[40,8]},
    {"op":"union","shape":"cylinder","dimensions":[18,12],"translate":[0,0,9]},
    {"op":"difference","shape":"cylinder","dimensions":[8,24],"translate":[0,0,5]},
    {"op":"difference","shape":"cylinder","dimensions":[3,12],"translate":[30,0,0],"copies":6}
  ]
}
```

编辑已有模型时，把封闭、朝外、无自交的 OBJ（三角面或凸四边形）或二进制 STL 放在专用输出目录，首步使用文件名。新结果另存，材质和参数历史不会保留。以下示例截取 Z 在 −3 到 3 之间的部分（XY 限于 100 × 100）。

```json
{"steps":[
  {"op":"base","shape":"model","filename":"flange.stl"},
  {"op":"intersection","shape":"box","dimensions":[100,100,6]}
]}
```

Use a dedicated output directory containing only models the client may read. Replace flange.stl with the actual basename. Inputs must be closed, consistently outward, non-self-intersecting solids (OBJ triangles/convex quads or binary STL, ≤16 MiB). No repair or self-intersection check. Each operand is scaled, rotated in degrees around XYZ, translated, then optionally repeated around world Z. Copies form a union before the step. Up to 64 steps, 128 instances and 500,000 triangles per operand/result. Output is a new mesh without materials or feature history. Volume is in cubic model units before STL float32 conversion. MCP rejects STL exports if rounding merges vertices or collapses a triangle. Move the model closer to the origin or export OBJ.

如果单精度舍入导致顶点重合或三角形退化，MCP 会拒绝导出 STL。请将模型移近原点，或使用 OBJ 保留坐标精度。

#### 雕刻与机械加工 · Engraving and machining

更新依赖并重启 MCP。让 AI 调用 `sculta_compose`，在 80 × 40 × 6 的铭牌上刻字、刻折线并加工四个沉孔。以下尺寸使用同一单位。

```json
{
  "format":"stl",
  "steps":[
    {"op":"base","shape":"box","dimensions":[80,40,6]},
    {"op":"difference","shape":"text","text":"SCULTA 08","dimensions":[7,0.8],"translate":[0,6,3]},
    {"op":"difference","shape":"stroke","dimensions":[0.8],"path":[[-24,0,3],[0,-3,3],[24,0,3]],"segments":32},
    {"op":"difference","shape":"counterbore","dimensions":[2,8,4,2],"translate":[-30,-11,3],"copies":4,"pitch":[20,0,0]}
  ]
}
```

For imported models use a model base and place the tool on the actual surface. Local −Z cuts inward with `difference`. Use `union` on text or outlines for +Z relief. Rotate the tool to work on a side face. Text and outlines are planar by default. Use wrap_radius for cylindrical stock. Paths specify ball centers, so a center on the surface cuts one radius deep. Use multiples of four for slot and stroke segments.

| shape | dimensions | 说明 · Placement |
|---|---|---|
| text | height, depth | `text` 居中单行，最多 64 字符 · centered by ink bounds |
| outline | depth | `contours` 多个 XY 点环，奇偶填充 · closed XY rings with holes |
| stroke | radius | `path` 球心 XYZ 折线，最多 128 点 · subtract grooves or add beads |
| hole | radius, depth | 直孔 · blind or through |
| counterbore | radius, total depth, outer radius, recess depth | 圆柱沉孔 · flat recess |
| countersink | radius, total depth, outer radius, recess depth | 锥形沉头孔 · tapered recess |
| slot | overall length, width, depth | X 向圆端槽 · centered along X |

`pitch` 指定每次复制的世界坐标增量，省略时使用环形阵列。中文字体推荐 Noto Sans CJK。缺字会报错。文字外形取决于本机字体。设置 `pitch` 时至少使用两个副本。
Use an installed font covering the whole line. Linear copies advance in world XYZ by `pitch`. The server checks the combined feature for a volume change and rejects fully detached relief. Check individual copies and letter placement before fabrication.

#### 参数化重建 · Parametric designs

升级依赖并重启服务。把下列参数传给 `sculta_parametric`，生成圆角铭牌。修改厚度时，孔深、孔口和字面位置一起更新。每次返回新的模型路径和 `recipe` 文件名。

```json
{
  "design": {
    "steps": [
      {"op":"base","shape":"round_box","dimensions":[60,40,6,1]},
      {"op":"difference","shape":"hole","dimensions":[2,7],"translate":[-20,0,3]},
      {"op":"difference","shape":"text","text":"A08","dimensions":[6,0.6],"translate":[0,0,3]}
    ],
    "values":{"thickness":6},
    "bindings":[
      {"step":0,"field":"dimensions","index":2,"parameter":"thickness"},
      {"step":1,"field":"dimensions","index":1,"parameter":"thickness","offset":1},
      {"step":1,"field":"translate","index":2,"parameter":"thickness","factor":0.5},
      {"step":2,"field":"translate","index":2,"parameter":"thickness","factor":0.5}
    ]
  }
}
```

Call again with `{"design":"design-EXAMPLE.json","changes":{"thickness":10},"format":"stl"}`, substituting the returned basename. Targets use zero-based step and component indices. Each value equals `factor × parameter + offset` (defaults 1 and 0). Bind dimensions, translate, rotate_deg, scale, pitch or wrap_radius. Recipes store references to inputs, so retain the source meshes, images and fonts. Bindings must be explicit. Imported meshes have no inferred feature history.

| sculta_compose | 参数与限制 · Parameters and limits |
|---|---|
| `round_box`, `chamfer_box` | 全边圆角或倒角毛坯 · [width, depth, height, edge], edge below half the smallest side. Rounded stock uses multiples of four segments. |
| `heightmap` | 图片浮雕 · [width, height, backing, relief], plus filename in the output directory. PNG/JPEG ≤16 MiB and ≤16 MP. Black or transparent gives backing only, white gives full relief. XY centered, bottom at Z=0. Long side sampled at up to segments pixels (default 64, max 256). |
| `wrap_radius` | 圆柱刻字或图案 · Set on text/outline to match a Z-axis cylinder centered at the origin. Local X follows the circumference from −Y, local Y becomes Z. Use matching segment counts. Rotate around Z to reposition. Designs must stay within the seam and mesh budget. |

Example cylinder engraving with `sculta_compose`:

```json
{"steps":[
  {"op":"base","shape":"cylinder","dimensions":[20,16]},
  {"op":"difference","shape":"text","text":"A8","dimensions":[5,1],"wrap_radius":20}
]}
```

### 大模型导入 · Large mesh viewer

下载下方 Studio 压缩包，解压并打开 `index.html`，点击「导入大模型」。拖入 OBJ 或二进制 STL，用双指缩放和平移，或按住 Shift 拖动平移。可切换正视、俯视、右视和轴测视角，保存透明背景 PNG，或按原坐标导出二进制 STL。所有处理均在本机完成。

Open `index.html` from the extracted ZIP and choose **Open OBJ / STL**. Drag to orbit, pinch to zoom, and use two fingers or Shift-drag to pan. Choose a standard view, save a transparent PNG or export binary STL in the original coordinate system.

- STL export preserves triangle positions in float32 with recomputed normals. It does not repair topology or convert units. OBJ faces must reference existing vertices. Use triangles or convex polygons (fan triangulation). Materials, textures, vertex normals and ASCII STL are not loaded.
- A worker reads blocks, retains OBJ positions in typed pages and transfers batches of up to 32,768 triangles. The viewer keeps all triangles at full resolution. Allow roughly 36 MB of GPU position buffers per million triangles plus driver overhead, and 12 MB of temporary CPU positions per million OBJ vertices.
- Actual capacity depends on browser memory and GPU limits. Use the cancel button to release an unfinished import. Opening another file replaces the viewer's current mesh.

### [下载离线建模工具 · Download Sculta Studio ↓](https://github.com/ShuaixinHuang/sculta-rattle/raw/refs/heads/main/downloads/Sculta-Studio.zip)

解压后用电脑浏览器打开 **index.html**。修改长方体或棱台尺寸，拖动旋转，选择 OBJ 或 STL 下载。另有 9 个固定姿态可预览，配套材质在 `models/`。  
Extract and open **index.html** in a desktop browser. Edit a box or frustum, drag to orbit and export OBJ or binary STL. Explore nine fixed poses with companion materials in `models/`.

| **28.1×** | **−14.9%** | **10/10** |
| :---: | :---: | :---: |
| 盒体生成吞吐量<br>Box throughput | OBJ 批量导出耗时<br>Batch export time | 输出逐字节一致<br>Byte-identical runs |

<p align="center"><sub>Sculta Rattle vs. Sculta 原版 · Original Sculta　/　<a href="benchmarks/box/summary.csv">10 轮中位数 · Median of 10 runs</a></sub></p>

<a name="films"></a>

## 项目演示 · Films

<p align="center"><strong>中文</strong>　·　60 秒静音循环　·　<a href="https://raw.githubusercontent.com/ShuaixinHuang/sculta-rattle/main/showcase/promo/Sculta-Rattle-Promo-ZH.mp4">1080p 有声版 ↗</a></p>
<p align="center"><img src="showcase/promo/Sculta-Rattle-Promo-ZH.webp" alt="Sculta Rattle 中文宣传片，含模型演示与盒体性能对比" width="832"></p>

<p align="center"><strong>English</strong>　·　60 s silent loop　·　<a href="https://raw.githubusercontent.com/ShuaixinHuang/sculta-rattle/main/showcase/promo/Sculta-Rattle-Promo-EN.mp4">1080p with sound ↗</a></p>
<p align="center"><img src="showcase/promo/Sculta-Rattle-Promo-EN.webp" alt="Sculta Rattle trailer with model animations and box benchmarks" width="832"></p>

<a name="build-and-run"></a>

## 快速开始 · Quick start

**离线版 · Offline**　源码中的 `studio/index.html` 用 JavaScript 独立生成两种基础几何体。安装 Python 3 和 NumPy 后运行 `make studio`，生成含机械模型的 `build/Sculta-Studio.zip`。  
The standalone JavaScript page supports two primitives. Run `make studio` with GNU Make, Bash, Python 3 and NumPy to bundle the mechanical models. STL retains individual parts without merging overlaps. For browser tests run `python3 -m pip install playwright`, `python3 -m playwright install chromium`, then `make studio-test`.

**命令行 · CLI**

安装 GNU Make、Bash、rustc 和 Python 3 后，运行以下命令生成一个长方体和一个矩形棱台。  
With GNU Make, Bash, rustc and Python 3 installed, generate a box and a rectangular frustum.

```sh
git clone https://github.com/ShuaixinHuang/sculta-rattle.git
cd sculta-rattle
make test
build/sculta-rattle box 40 24 12 > box.obj
build/sculta-rattle frustum 40 30 16 10 20 > frustum.obj
```

| 示例 · Example | 参数顺序 · Arguments |
| --- | --- |
| [长方体 · Box](examples/box.obj) | 宽、深、高 · Width, depth, height |
| [矩形棱台 · Frustum](examples/frustum.obj) | 底宽、底深、顶宽、顶深、高 · Base width, base depth, top width, top depth, height |

<details>
<summary>坐标与输入规则 · Coordinates and dimensions</summary>

两个模型都以 Z 轴为上方，包含 8 个顶点和 6 个朝外的四边形面。导入 OBJ 时选择 Z-up。  
Both meshes contain eight vertices and six outward-facing quads. Import with Z up. Coordinates use the same units as the input.

The base lies at −height/2 and the top at +height/2. Each rectangle is centered on the Z axis. The groups are `top`, `bottom`, `front`, `back`, `left` and `right`. The CLI rejects non-finite dimensions and values at or below 1e-9 with exit code 2 and no mesh on stdout.

</details>

### 旋转体 · Solids of revolution

运行 `make`，选择下方命令并把输出重定向到 OBJ 文件。所有示例都绕 Z 轴旋转。  
Build with `make`. Save each command’s output as OBJ, for example:

```sh
build/sculta-rattle pipe 12 9 30 96 > sleeve.obj
build/sculta-rattle revolve 64 8 -12 10 0 6 12 > spool.obj
```

| CLI example | 参数 · Parameters |
| --- | --- |
| `cyl 5 10 64` | 圆柱 · radius, height, segments (3–4096). Alias: `cylinder` |
| `cone 5 0 10 64` | 圆锥或圆台 · bottom radius, top radius, height, segments (3–4096). Either end may be a point |
| `pipe 12 9 30 96` | 空心管 · outer radius, inner radius, height, segments (6–4096). Radii, wall and height must exceed 1e-6 |
| `sphere 5 64 32` | 球 · radius, longitude segments (4–4096), latitude segments (3–2048) |
| `torus 8 2 64 32` | 圆环 · major radius > minor radius, major segments (6–4096), minor segments (4–2048) |
| `revolve 64 8 -12 10 0 6 12` | 自定义轮廓 · segments (6–4096), then two or more positive radius and strictly increasing Z pairs |

### 精细建模 · Precision modeling

```sh
build/sculta-rattle cyl 10 20 @0.001 > shaft.obj
build/sculta-rattle sphere 5 @0.005 @0.005 > ball.obj
build/sculta-rattle extrude 4 0 0 3 0 3 2 0 2 > plate.obj
build/sculta-rattle sweep 0 0 3 0 3 2 0 2 -- 0 0 0 2 1 4 0 0 8 > rail.obj
```

用 `@误差` 代替分段数，按输入单位控制每个方向的圆弧弦高。超出分段上限时拒绝生成。两个方向的误差分别计算，不能当作整体曲面误差。使用 FP64 坐标，按索引分块写出 OBJ。每个模型最多允许 8,388,608 个截面采样位置（极点按整圈计）。

Use `@tolerance` in any segment slot for per-arc sagitta in model units. Each axis has its own tolerance, without a global surface error guarantee. Unattainable tolerances fail. The streaming OBJ writer budgets 8,388,608 ring samples including pole slots.

- `extrude H X Y ...` 从 Z=0 拉伸到 H。Supply a positive height and 3–4096 strictly convex XY vertices in either winding, without repeating the first point.
- `sweep X Y ... -- DX DY Z ...` 沿折线平移严格凸截面，至少两站，Z 严格递增。Use the same polygon and two or more absolute offsets at increasing Z. Sections stay parallel to XY, without rotation or path-normal alignment.

Segment counts are clamped to the listed ranges. The CLI closes both ends of an open profile and shares each pole across triangles. `make test` checks edges, Euler characteristic and signed volume. These commands run in the CLI. The offline Studio has its own JavaScript geometry.

<a name="box-benchmarks"></a>

## 性能对比 · Box benchmarks

**Sculta Rattle 与原版 Sculta** 在同一台 AMD EPYC 9V74 上使用 rustc 1.85.1 编译，表中耗时取 10 轮中位数。  
**Sculta Rattle and original Sculta** were built with rustc 1.85.1 on the same AMD EPYC 9V74 host. Times are medians of ten runs.

| 每轮任务 · Workload | Sculta | Sculta Rattle | 结果 · Result |
| :--- | ---: | ---: | ---: |
| 50 万个盒体 · 500k boxes | 200.33 ms | 7.13 ms | **28.1×** throughput |
| 内存格式化 · Format 30k records | 91.38 ms | 77.25 ms | **−15.5%** |
| OBJ 写盘 · Export 30k records | 91.92 ms | 78.20 ms | **−14.9%** |
| OBJ 文件大小 · File size | 7,986,056 B | 7,986,056 B | **0 B** |

Sculta Rattle 直接把 8 个顶点和 6 个面写进定长数组，省去构建和转换通用网格的开销。加入文本格式化和写盘后，整体导出速度为原版的 **1.18 倍**。10 轮输出均逐字节一致。

Sculta Rattle writes eight vertices and six faces directly into fixed-size arrays, avoiding general mesh allocation and conversion. Including formatting and disk writes, export runs **1.18×** as fast. All ten file pairs matched byte for byte.

[296 条原始记录 · Raw data](benchmarks/box/raw.csv)　·　[汇总 · Summary](benchmarks/box/summary.csv)　·　[环境 · Environment](benchmarks/box/environment.txt)

<details>
<summary>测量方法与版本 · Method and revisions</summary>

原始数据中的 `forma` 对应原版 Sculta，`port` 对应 Sculta Rattle，`cli` 为兼容构建。  
In the CSVs, `forma` denotes original Sculta, `port` the adapted Sculta Rattle kernel and `cli` the compatibility build. Group by `test` and `variant` and take the median of `ms`.

- Linux x86-64, AMD EPYC 9V74, rustc 1.85.1, edition 2021, `-O`. Shared host with variable CPU frequency. One warm-up and ten timed rounds per variant, rotating order. Savings use unrounded medians.
- The harness extracts [the original make_box](https://github.com/ShuaixinHuang/forma/blob/bbd102391bb58932fdbcc3a5865486ccb5245487/crates/forma-core/src/primitives.rs) and adapts [Sculta Rattle’s solid and corners](https://github.com/ShuaixinHuang/sculta-rattle/blob/e9a4624c4bd988ca0eb7787ae6db9f2facbd8b25/src/main.rt) to the same array layout. Both run single-threaded.
- Each file round concatenates independent OBJ records into one file per variant using a 64 KiB buffer with flush, without fsync. All ten pairs matched byte for byte (7,986,056 bytes per file). File times ranged from 85.92–114.50 ms for Sculta and 72.82–84.11 ms for Sculta Rattle.

</details>

<a name="gallery"></a>

## 动态模型 · Motion gallery

12 段动画均可直接预览。点击模型查看 2160 × 2160 的 MP4。  
Watch all 12 loops here. Select a model to open its 2160 × 2160 MP4.

### 铠甲 · Armor

| [**Aureon**](showcase/films/Aureon.mp4) | [**Vektor**](showcase/films/Vektor.mp4) |
|:---:|:---:|
| [![Aureon](showcase/loops/Aureon.webp)](showcase/films/Aureon.mp4) | [![Vektor](showcase/loops/Vektor.webp)](showcase/films/Vektor.mp4) |

### 机械装配 · Machines

| [**Kite**](showcase/films/Kite.mp4) | [**Scarab**](showcase/films/Scarab.mp4) | [**Bastion**](showcase/films/Bastion.mp4) |
|:---:|:---:|:---:|
| [![Kite](showcase/loops/Kite.webp)](showcase/films/Kite.mp4) | [![Scarab](showcase/loops/Scarab.webp)](showcase/films/Scarab.mp4) | [![Bastion](showcase/loops/Bastion.webp)](showcase/films/Bastion.mp4) |

| [**Fist**](showcase/films/Fist.mp4) | [**Snap**](showcase/films/Snap.mp4) | [**Pulse**](showcase/films/Pulse.mp4) |
|:---:|:---:|:---:|
| [![Fist](showcase/loops/Fist.webp)](showcase/films/Fist.mp4) | [![Snap](showcase/loops/Snap.webp)](showcase/films/Snap.mp4) | [![Pulse](showcase/loops/Pulse.webp)](showcase/films/Pulse.mp4) |

### 武器与机关 · Blades and mechanisms

| [**Ember**](showcase/films/Ember.mp4) | [**Tempest**](showcase/films/Tempest.mp4) | [**Meridian**](showcase/films/Meridian.mp4) | [**Rime**](showcase/films/Rime.mp4) |
|:---:|:---:|:---:|:---:|
| [![Ember](showcase/loops/Ember.webp)](showcase/films/Ember.mp4) | [![Tempest](showcase/loops/Tempest.webp)](showcase/films/Tempest.mp4) | [![Meridian](showcase/loops/Meridian.webp)](showcase/films/Meridian.mp4) | [![Rime](showcase/loops/Rime.webp)](showcase/films/Rime.mp4) |

**2,245 个零件 · 13,470 个四边形面**　/　**2,245 parts · 13,470 quads**

[装配脚本](showcase/models.py)用长方体和矩形棱台构建六款机械模型。Grip 包含握拳和响指两段动作。两套铠甲与 Tempest、Meridian、Rime 为扩展作品。

The [assembly scripts](showcase/models.py) combine boxes and frusta into six machines. Grip appears twice as Fist and Snap. The two suits, Tempest, Meridian and Rime are additional design studies.

<details>
<summary>Pulse Squad · 24 秒双语演示 / Original 24-second demos</summary>

![Pulse Squad · English](showcase/demo.webp)

![六款机械装备中文演示](showcase/demo-zh.webp)

</details>

<details>
<summary>六款模型的零件数与复现步骤 · Parts and reproduction</summary>

[Model generator](showcase/models.py) · [Renderer](showcase/render.py) · [Snap and formation](showcase/choreography.py)

In *Pulse Squad*, a mechanical hand sends a signal to five other machines. The click lands at 4.88 seconds in both soundtracks. The two Pulse Squad README loops are silent. The snap is stylized for readability at 25 fps.

The port extends the original Rust box routine with a shared frustum path and CLI.
The six designs use only the two example meshes.

| Model | Parts | Motion |
| --- | ---: | --- |
| Kite | 398 | Wing deployment and arm lift |
| Grip | 401 | A 14-segment hand snaps its fingers and opens from a fist |
| Ember | 360 | A two-sided guard unfolds around the blade |
| Scarab | 350 | Two sets of three legs alternate |
| Bastion | 370 | Turret swivel and barrel recoil |
| Pulse | 366 | Opposing rotor spins |


The Python showcase scales, rotates and places each part.

From the repository root on Linux, use Python 3.10+ with NumPy and Pillow 10+.
Rendering also requires a C++17 compiler, FFmpeg with libx264 and AAC, and
Debian fonts-noto-cjk and fonts-dejavu-core in the default system locations.

```sh
make showcase-test      # regenerate build/*.obj and *.mtl, check exported faces
make showcase-video     # English MP4 with original music
make showcase-video-zh  # Chinese MP4
python3 showcase/preview.py  # README loops from both films
python3 showcase/pack.py     # OBJ/MTL archive including four hand poses
```


The motion tests check all 14 finger segments and the stationary palm. They also check fingertip proximity before the snap, separation after release and middle-finger travel.
Tests verify indices, reverse edge pairs and outward winding per convex part.
Parts may intersect. This is not a watertight union or a printability test.
The renderer uses a software depth buffer and screen-space shading.

</details>

<a name="migration"></a>

## 内置编译器 · Embedded compiler

可用 `make cli-musl` 构建并测试 Linux x86-64 静态兼容版，需要 rustup 安装 x86_64-unknown-linux-musl 目标。这个目标使用 rustc。

If Bazel cannot reach its registry, try `make compiler-pack RATTLE_LIBS=source`. This experimental mode packages the native compiler with seven standard library source trees. Each offline build recompiles those libraries. It still requires the initial Cargo bootstrap. The default pack uses precompiled Bazel libraries.

源码开发包自带 `vendor/rattle-source.pack`。解压后运行 `make compiler-source` 可离线还原固定版本的完整上游源码。首次自举仍需 Rust 工具链、Bazelisk 和依赖下载。普通 Git 检出不含大文件，默认从上游下载。

On a prepared x86-64 Linux AVX2 host, run `make compiler-pack` to build the compiler and seven libraries. The target copies library files out of Bazel, checks the standalone compiler against Sculta and runs geometry tests before creating `build/Sculta-Rattle-Compiler-linux-x86_64.tar.gz`. A failed build does not produce a new package.

将可信的编译器压缩包解压到项目根目录，运行 `make native-test`。存在 `vendor/rattle` 时优先使用内置工具链，无需 Bazel 或 rustup。显式指定 RATTLE_DIR 可改用外部工具链。

Extract a trusted binary pack into the project root. Run `make native` to compile locally, or `make native-test` with Python 3. The loader checks bundled files with sha256sum. Checksums detect corruption but do not authenticate a download. Use only trusted packages and source. Native compilation remains experimental and uses `--unproved`.

## 渐进迁移 · Migration

在已有 Rust 函数上方声明方言。默认构建只移除首行，交给 rustc 编译。原生 Rattle 目标保留首行，读取同一份源码。这样可以沿用现有测试，逐步验证迁移。

Declare the dialect above existing Rust code. The default build removes the first line for rustc. The experimental native Rattle target reads the same file with that line intact. Both paths share the geometry logic and test cases.

```rust
#![dialect(Rust)]

// src/main.rt
struct Point {
    x: f64,
    y: f64,
    z: f64,
}
```

[`corners`](src/main.rt#L11) 返回四个顶点。上下两层使用相同尺寸即可生成盒体，改变顶层尺寸即可生成矩形棱台。两个形状共用同一段代码。

[`corners`](src/main.rt#L11) returns four vertices. Call it twice with equal dimensions for a box, or vary the top dimensions for a rectangular frustum. A single edit covers both shapes.

| 构建路径 · Build path | 命令 · Command | 源码 · Source |
| --- | --- | --- |
| 默认 · rustc | `make test` | 移除首行 · Strip the dialect line |
| 实验性 · Rattle | `make native-check` | 保留原文 · Read `src/main.rt` directly |

<details>
<summary>原生构建与输出对比 · Native build and output comparison</summary>

The source uses [Rattle's Rust dialect](https://github.com/anthropics/rattle/tree/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/tests/first_programs). The optional bootstrap follows the [upstream build](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/README.md#building-from-source).

首次运行需 x86-64 Linux、AVX2、网络、Git、GCC、rustup/Cargo、Bazelisk（命令名 bazel）、flock、Bash 4.4+、GNU coreutils 8.31+ 和 Python 3。上游估计 12 核、32 GiB 内存下首次自举约 4–6 小时，预留至少 10 GB 磁盘空间。默认 make test 不下载编译器。

On x86-64 Linux with AVX2, install Git, GCC, rustup/Cargo, Bazelisk as bazel, flock, Bash 4.4+, GNU coreutils 8.31+ and Python 3. Allow 32 GiB RAM, 10 GB of disk and network access. Bootstrap may take 4–6 hours on 12 cores.

```sh
make compiler-doctor  # host checks only
make native-check     # bootstrap if needed, build both CLIs, test and compare outputs
```

可单独执行 make compiler-source 下载固定版本，或 make compiler 构建编译器。已有编译器时可指定 RATTLE_DIR。仅使用可信源码和本地编译器。

The compiler cache defaults to `$XDG_CACHE_HOME/sculta-rattle` or `~/.cache/sculta-rattle`, outside make clean. Set RATTLE_CACHE to relocate it. RATTLE_SOURCE selects a trusted Git mirror or local repository containing the pinned revision. Cargo and Bazel may still need network access. To use a prebuilt upstream workspace without bootstrapping:

```sh
make native-test RATTLE_DIR=/absolute/path/to/rattle/rattle
build/sculta-rattle-native box 12 8 4 > part.obj
```

The native target uses `--unproved`. Version 0.1.0 was tested with rustc 1.88.0. Native Rattle compilation and formal proofs remain open.

Once both builds pass their suites, compare identical CLI workloads.

```sh
make test
make native-test RATTLE_DIR=/absolute/path/to/rattle/rattle
python3 tests/compare_cli.py build/sculta-rattle build/sculta-rattle-native --rounds 50
```

The [comparison script](tests/compare_cli.py) checks exact stdout equality, alternates execution order and reports
median wall time including startup and stdout capture. This measures two builds
of the port, not original Sculta, compiler speed or isolated geometry throughput.
Record CPU, OS, toolchain revisions and optimization flags alongside any results.

</details>

<details>
<summary>几何测试 · Geometry tests</summary>

测试覆盖反向边配对、面朝向和有向体积，并对 50 个随机棱台核对解析体积。

The suite compares OBJ examples, checks every directed edge against its reverse, tests outward winding and integrates signed volume over triangles. Fifty seeded frusta are compared with the analytic volume from the linearly interpolated cross sections.

</details>

---

[GPL-3.0-or-later](LICENSE)　·　[来源说明 · Attribution](NOTICE.md)　·　[几何源码 · Source](src/main.rt)　·　[全部视频 · Clips](showcase/films)
