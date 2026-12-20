// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// Mock lceda-pro CLI used only by tests/easyeda-pro.test.mjs. Never touches a real editor.
import fs from "node:fs";
import path from "node:path";
const stateFile = process.env.AXIOM_EASYEDA_MOCK_STATE;
const argv = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state), "utf8");
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
let result;
let exitCode = 0;
const command = argv[0];
if (command === "--help") {
  process.stdout.write("JLCEDA Pro CLI 4.1.126.mock\nUsage: lceda-pro <command>\n");
} else if (command === "doctor") {
  result = { ok: true, value: { connected: true, bridgeVersion: "4.1.126.mock", versionMatch: true, resultChannel: "mock" } };
} else if (command === "session") {
  const sub = argv[1];
  if (sub === "list") {
    result = { ok: true, value: Object.values(state.sessions) };
  } else if (sub === "close" || sub === "abort") {
    const sid = flag("--session");
    const existed = !!state.sessions[sid];
    if (existed) delete state.sessions[sid];
    save();
    result = { ok: true, value: sub === "close" ? { status: "closed", sessionId: sid } : { status: "aborted", existed } };
  } else { result = { ok: false, error: { code: "MOCK_BAD_SESSION_SUB", message: sub || "missing" } }; exitCode = 1; }
} else if (command === "open") {
  const p = flag("--path");
  if (!p || !fs.existsSync(p)) {
    result = { ok: false, error: { code: "PATH_NOT_FOUND", message: "mock path not found: " + p } }; exitCode = 1;
  } else {
    state.counter = (state.counter || 0) + 1;
    const sid = "mock-session-" + state.counter;
    let projectName = path.basename(p).replace(/\.eprj3$/i, "");
    try { projectName = JSON.parse(fs.readFileSync(p, "utf8")).name || projectName; } catch {}
    state.sessions[sid] = { sessionId: sid, renderId: "render-" + sid, status: "alive", headless: true, origin: "cli", path: p, title: projectName + " | 嘉立创EDA专业版", projectName };
    save();
    result = { ok: true, value: { sessionId: sid, renderId: "render-" + sid, path: p, headless: true } };
  }
} else if (command === "invoke") {
  const sid = flag("--session");
  const codeFile = flag("--code-file");
  const code = fs.readFileSync(codeFile, "utf8");
  const rawArgs = flag("--args");
  const passed = rawArgs ? JSON.parse(rawArgs) : null;
  state.invocations = state.invocations || [];
  state.invocations.push({ sessionId: sid, code, args: passed, timeoutMs: Number(flag("--timeout") || 0) });
  save();
  if (!state.sessions[sid]) {
    result = { ok: false, error: { code: "SESSION_NOT_FOUND", message: "mock session not found: " + sid } }; exitCode = 1;
  } else if (code.includes("AXIOM_EASYEDA_WAIT_READY")) {
    result = { ok: true, value: { ready: true, friendlyName: state.sessions[sid].projectName || "Mock board", uuid: "mock-project-uuid" }, logs: ["waited"], durationMs: 2 };
  } else if (code.includes("AXIOM_EASYEDA_SNAPSHOT")) {
    result = { ok: true, value: {
      project: { friendlyName: "Mock 测试板", uuid: "mock-project-uuid" },
      boards: [{ name: "Board1", uuid: "board-1", schematicUuid: "sch-1", pcbUuid: "pcb-1" }],
      schematics: [{ name: "Schematic1", uuid: "sch-1", pageCount: 1 }],
      pages: [{ name: "P1", uuid: "page-1", parentSchematicUuid: "sch-1" }],
      pcbs: [{ name: "PCB1", uuid: "pcb-1" }],
      schematic: { primitiveCount: 3, byType: { part: 2, netflag: 1 }, partCount: 2, listedPartCount: 2, wireCount: 2,
        parts: [{ designator: "R1", name: "RES-10K", value: "10k", footprint: "R0402", net: "NET_A", x: 1, y: 2, rotation: 0 },
          { designator: "C1", name: "CAP-100N", value: "100n", footprint: "C0402", net: "GND", x: 3, y: 4, rotation: 90 }],
        netHints: { source: "sch_PrimitiveComponent.net", authoritative: false, counts: [{ net: "GND", count: 1 }, { net: "NET_A", count: 1 }] } },
      pcb: { componentCount: 2, netCount: 1, nets: [{ net: "GND", length: 100.5 }] },
      warnings: ["pcb_Net.getAllNets: TypeError: Cannot read properties of null (reading 'map')"],
      note: "图纸仅已加载页；netHints 非权威网表"
    }, logs: ["snapshot"], durationMs: 3 };
  } else if (code.includes("AXIOM_EASYEDA_EXPORT")) {
    const m = code.match(/const a = (\{[^\n]+\});/);
    if (!m) { result = { ok: false, error: { code: "MOCK_BAD_EXPORT", message: "missing export args" } }; exitCode = 1; }
    else {
      const a = JSON.parse(m[1]);
      fs.writeFileSync(a.outputPath, "mock-" + a.kind + "-bytes\n", "utf8");
      result = { ok: true, value: { saved: true, kind: a.kind }, logs: ["export"], durationMs: 1 };
    }
  } else {
    result = { ok: true, value: { echoArgs: passed, codeLength: code.length, marker: "AXIOM_MOCK_GENERIC" }, logs: ["mock invoke ran"], durationMs: 1 };
  }
} else if (command === "doc") {
  if (argv[1] !== "api") { result = { ok: false, error: { code: "MOCK_BAD_DOC", message: "expected doc api" } }; exitCode = 1; }
  else {
    const iSearch = argv.indexOf("--search");
    const iClass = argv.indexOf("--class-name");
    const iMethod = argv.indexOf("--method-name");
    if (iSearch >= 0) {
      const query = argv[iSearch + 1];
      result = { ok: true, value: { query, total: 1, matches: [{ name: "SCH_PrimitiveComponent", comment: query === "LARGE" ? "x".repeat(1500) : "mock search hit", visibility: "public", matchedMethods: ["getAll"] }] } };
    } else if (iClass >= 0) {
      const cls = argv[iClass + 1];
      if (iMethod >= 0) result = { ok: true, value: { title: argv[iMethod + 1], remarks: "mock method remarks", params: [{ name: "arg", type: "string", required: false, description: "mock" }], returns: { type: "Promise", description: "mock" }, isAsync: true, example: "return await eda." + cls + "." + argv[iMethod + 1] + "();" } };
      else result = { ok: true, value: { methods: [{ name: "getAll", comment: "mock method", visibility: "public" }] } };
    } else { result = { ok: false, error: { code: "MOCK_BAD_DOC", message: "no query" } }; exitCode = 1; }
  }
} else {
  result = { ok: false, error: { code: "MOCK_UNKNOWN_COMMAND", message: command || "" } };
  exitCode = 1;
}
if (result !== undefined) process.stdout.write(JSON.stringify(result) + "\n");
if (exitCode) process.exitCode = exitCode;
