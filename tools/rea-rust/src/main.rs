// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
// REA-rust: fast, native, read-only static triage for Axiom's REA workflow.
// Standard library only; no network, no execution of the inspected artifact.
use std::env;
use std::fmt::Write as _;
use std::fs;
use std::path::Path;
use std::process::ExitCode;

const VERSION: &str = "0.1.0";
const MAX_QUICK_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Clone)]
enum J { Null, Bool(bool), Num(u64), Float(f64), Str(String), Arr(Vec<J>), Obj(Vec<(String, J)>) }

fn js(v: &str) -> J { J::Str(v.to_string()) }
fn jo(v: Vec<(&str, J)>) -> J { J::Obj(v.into_iter().map(|(k, x)| (k.to_string(), x)).collect()) }
fn set(f: &mut Vec<(String, J)>, k: &str, v: J) { f.push((k.to_string(), v)); }
fn esc(s: &str, out: &mut String) {
    out.push('"');
    for c in s.chars() {
        match c { '"' => out.push_str("\\\""), '\\' => out.push_str("\\\\"), '\n' => out.push_str("\\n"), '\r' => out.push_str("\\r"), '\t' => out.push_str("\\t"), c if (c as u32) < 0x20 => { let _ = write!(out, "\\u{:04x}", c as u32); }, c => out.push(c) }
    }
    out.push('"');
}
fn dump(j: &J, out: &mut String) {
    match j {
        J::Null => out.push_str("null"),
        J::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        J::Num(n) => { let _ = write!(out, "{}", n); },
        J::Float(v) => { if v.is_finite() { let _ = write!(out, "{:.4}", v); } else { out.push_str("null"); } },
        J::Str(s) => esc(s, out),
        J::Arr(a) => { out.push('['); for (i, v) in a.iter().enumerate() { if i > 0 { out.push(','); } dump(v, out); } out.push(']'); },
        J::Obj(o) => { out.push('{'); for (i, (k, v)) in o.iter().enumerate() { if i > 0 { out.push(','); } esc(k, out); out.push(':'); dump(v, out); } out.push('}'); },
    }
}
fn render(j: &J) -> String { let mut s = String::new(); dump(j, &mut s); s }

const K: [u32; 64] = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
];
fn sha_compress(h: &mut [u32; 8], block: &[u8]) {
    let mut w = [0u32; 64];
    for i in 0..16 { w[i] = u32::from_be_bytes([block[i*4],block[i*4+1],block[i*4+2],block[i*4+3]]); }
    for i in 16..64 { let s0 = w[i-15].rotate_right(7) ^ w[i-15].rotate_right(18) ^ (w[i-15] >> 3); let s1 = w[i-2].rotate_right(17) ^ w[i-2].rotate_right(19) ^ (w[i-2] >> 10); w[i] = w[i-16].wrapping_add(s0).wrapping_add(w[i-7]).wrapping_add(s1); }
    let (mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh) = (h[0],h[1],h[2],h[3],h[4],h[5],h[6],h[7]);
    for i in 0..64 { let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25); let ch = (e & f) ^ ((!e) & g); let t1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]); let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22); let maj = (a & b) ^ (a & c) ^ (b & c); let t2 = s0.wrapping_add(maj); hh = g; g = f; f = e; e = d.wrapping_add(t1); d = c; c = b; b = a; a = t1.wrapping_add(t2); }
    h[0] = h[0].wrapping_add(a); h[1] = h[1].wrapping_add(b); h[2] = h[2].wrapping_add(c); h[3] = h[3].wrapping_add(d); h[4] = h[4].wrapping_add(e); h[5] = h[5].wrapping_add(f); h[6] = h[6].wrapping_add(g); h[7] = h[7].wrapping_add(hh);
}
fn sha256_hex(data: &[u8]) -> String {
    let mut h: [u32; 8] = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    let full = data.len() / 64 * 64;
    for chunk in data[..full].chunks_exact(64) { sha_compress(&mut h, chunk); }
    let rem = &data[full..]; let mut tail = [0u8; 128]; tail[..rem.len()].copy_from_slice(rem); tail[rem.len()] = 0x80;
    let total = if rem.len() < 56 { 64usize } else { 128usize }; let bits = (data.len() as u64).wrapping_mul(8); tail[total-8..total].copy_from_slice(&bits.to_be_bytes());
    for chunk in tail[..total].chunks_exact(64) { sha_compress(&mut h, chunk); }
    let mut out = String::with_capacity(64); for x in h { let _ = write!(out, "{:08x}", x); } out
}

fn entropy(data: &[u8]) -> f64 {
    if data.is_empty() { return 0.0; }
    let mut counts = [0usize; 256]; for &b in data { counts[b as usize] += 1; }
    let n = data.len() as f64; let mut e = 0.0f64; for &c in &counts { if c > 0 { let p = c as f64 / n; e -= p * p.log2(); } } e
}
fn entropy_label(e: f64) -> &'static str { if e < 4.5 { "low" } else if e < 6.5 { "moderate" } else if e < 7.2 { "high" } else { "very-high" } }
fn hex_prefix(data: &[u8], n: usize) -> String { let mut s = String::new(); for &b in data.iter().take(n) { let _ = write!(s, "{:02x}", b); } s }
fn cstr_lossy(b: &[u8]) -> String { let end = b.iter().position(|&c| c == 0).unwrap_or(b.len()); String::from_utf8_lossy(&b[..end]).trim().to_string() }
fn cstr_at(data: &[u8], start: usize, limit: usize) -> Option<String> { if start >= data.len() { return None; } let end = data[start..].iter().take(limit).position(|&c| c == 0).map(|x| start + x).unwrap_or_else(|| (start + limit).min(data.len())); Some(String::from_utf8_lossy(&data[start..end]).trim().to_string()) }
fn u16le(d: &[u8], o: usize) -> Option<u16> { Some(u16::from_le_bytes(d.get(o..o.checked_add(2)?)?.try_into().ok()?)) }
fn u32le(d: &[u8], o: usize) -> Option<u32> { Some(u32::from_le_bytes(d.get(o..o.checked_add(4)?)?.try_into().ok()?)) }
fn u64le(d: &[u8], o: usize) -> Option<u64> { Some(u64::from_le_bytes(d.get(o..o.checked_add(8)?)?.try_into().ok()?)) }

fn as_text(data: &[u8]) -> Option<&str> {
    let s = std::str::from_utf8(data).ok()?; let ctrl = s.chars().filter(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t')).count(); if ctrl * 20 > s.chars().count().max(1) { return None; } Some(s.strip_prefix('\u{feff}').unwrap_or(s))
}

fn arch_pe(machine: u16) -> &'static str { match machine { 0x8664 => "x86_64", 0x14c => "x86", 0xaa64 => "arm64", 0x1c0 | 0x1c4 => "arm", 0x200 => "ia64", _ => "unknown" } }
fn arch_elf(machine: u16) -> &'static str { match machine { 62 => "x86_64", 3 => "x86", 183 => "aarch64", 40 | 41 => "arm", 243 => "riscv", 8 | 10 => "mips", _ => "unknown" } }

struct Quick { format: String, architecture: Option<String>, headline: String, details: J, observations: Vec<String>, fallback_reasons: Vec<String> }

fn inspect_pe(data: &[u8]) -> Result<Quick, String> {
    let pe_off = u32le(data, 0x3c).ok_or_else(|| "PE: DOS 头截断 (e_lfanew 不可读)".to_string())? as usize;
    if data.get(pe_off..pe_off.saturating_add(4)) != Some(b"PE\0\0".as_slice()) { return Err("PE: MZ 但 PE 签名无效".into()); }
    let coff = pe_off.checked_add(4).ok_or("PE: 头偏移溢出")?;
    let machine = u16le(data, coff).ok_or("PE: COFF 头截断")?; let nsec = u16le(data, coff + 2).ok_or("PE: COFF 头截断")? as usize; let stamp = u32le(data, coff + 4).unwrap_or(0); let optsz = u16le(data, coff + 16).ok_or("PE: 可选头长度缺失")? as usize; let chars = u16le(data, coff + 18).unwrap_or(0);
    let oh = coff + 20; let magic = u16le(data, oh).ok_or("PE: 可选头缺失")?; let (bits, image_base) = match magic { 0x20b => (64u32, u64le(data, oh + 24).ok_or("PE: 可选头截断")?), 0x10b => (32u32, u32le(data, oh + 28).ok_or("PE: 可选头截断")? as u64), _ => return Err(format!("PE: 未知可选头 magic 0x{:04x}", magic)) };
    let entry = u32le(data, oh + 16).ok_or("PE: 入口 RVA 不可读")? as u64; let subsystem = u16le(data, oh + 68).unwrap_or(0); let arch = arch_pe(machine);
    let st = oh.checked_add(optsz).ok_or("PE: 节表偏移溢出")?; if nsec > 128 { return Err(format!("PE: 节区数量异常 ({})", nsec)); } if nsec > 0 && st.checked_add(nsec.saturating_mul(40)).map(|x| x > data.len()).unwrap_or(true) { return Err("PE: 节表越界".into()); }
    let mut sections = Vec::<J>::new(); let mut obs = Vec::<String>::new(); let mut bad = 0usize; let mut max_sec_entropy = 0.0f64; let mut max_sec_name = String::new();
    for i in 0..nsec { let off = st + i * 40; let name = cstr_lossy(&data[off..off + 8]); let vsize = u32le(data, off + 8).unwrap_or(0); let vaddr = u32le(data, off + 12).unwrap_or(0); let rsize = u32le(data, off + 16).unwrap_or(0) as usize; let roff = u32le(data, off + 20).unwrap_or(0) as usize; let sc = u32le(data, off + 36).unwrap_or(0);
        let mut ent: Option<f64> = None; if rsize > 0 { if roff.checked_add(rsize).map(|x| x <= data.len()).unwrap_or(false) { let e = entropy(&data[roff..roff + rsize]); ent = Some(e); if e > max_sec_entropy { max_sec_entropy = e; max_sec_name = name.clone(); } } else { bad += 1; } }
        let ej = match ent { Some(v) => J::Float(v), None => J::Null };
        sections.push(jo(vec![("name", js(&name)), ("virtualSize", J::Num(vsize as u64)), ("virtualAddressHex", js(&format!("0x{:x}", vaddr))), ("rawSize", J::Num(rsize as u64)), ("rawOffset", J::Num(roff as u64)), ("entropy", ej), ("executable", J::Bool(sc & 0x20000000 != 0)), ("writable", J::Bool(sc & 0x80000000 != 0))]));
    }
    obs.push(format!("PE{} {}，{} 个节区，EntryPoint RVA 0x{:x}，ImageBase 0x{:x}，Subsystem {}。", bits, arch, nsec, entry, image_base, subsystem));
    if bad > 0 { obs.push(format!("{} 个节区的原始数据范围越界；可能被截断或 PE 布局异常。", bad)); }
    if max_sec_entropy >= 7.2 && !max_sec_name.is_empty() { obs.push(format!("最高节区熵 {:.4} bits/byte（节区 {}）；高熵可能是压缩/加密或丰富资源，不是恶意证明。", max_sec_entropy, max_sec_name)); }
    let d = jo(vec![("optionalMagic", js(if magic == 0x20b { "PE32+" } else { "PE32" })), ("bits", J::Num(bits as u64)), ("machine", js(&format!("0x{:04x}", machine))), ("architecture", js(arch)), ("entryPointRva", js(&format!("0x{:x}", entry))), ("imageBase", js(&format!("0x{:x}", image_base))), ("subsystem", J::Num(subsystem as u64)), ("characteristics", js(&format!("0x{:04x}", chars))), ("isDll", J::Bool(chars & 0x2000 != 0)), ("coffTimestamp", J::Num(stamp as u64)), ("sectionCount", J::Num(nsec as u64)), ("sections", J::Arr(sections)), ("invalidSectionRanges", J::Num(bad as u64))]);
    let headline = format!("PE{} {} · {} 个节区", bits, arch, nsec);
    Ok(Quick { format: "pe".into(), architecture: Some(arch.into()), headline, details: d, observations: obs, fallback_reasons: Vec::new() })
}

fn inspect_elf(data: &[u8]) -> Result<Quick, String> {
    if data.len() < 52 { return Err("ELF: 文件头截断".into()); } let class = data[4]; let endian = data[5]; if endian != 1 { return Err("ELF: 大端字节序，快速分析不支持".into()); }
    let bits: u32 = match class { 1 => 32, 2 => 64, _ => return Err("ELF: 未知 class".into()) }; if bits == 64 && data.len() < 64 { return Err("ELF64: 文件头截断".into()); }
    let etype = u16le(data, 16).unwrap_or(0); let machine = u16le(data, 18).unwrap_or(0); let arch = arch_elf(machine);
    let (entry, _phoff, shoff, shentsize, phnum, shnum, shstrndx) = if bits == 64 { (u64le(data, 24).unwrap_or(0), u64le(data, 32).unwrap_or(0), u64le(data, 40).unwrap_or(0), u16le(data, 58).unwrap_or(0) as usize, u16le(data, 56).unwrap_or(0), u16le(data, 60).unwrap_or(0), u16le(data, 62).unwrap_or(0)) } else { (u32le(data, 24).unwrap_or(0) as u64, u32le(data, 28).unwrap_or(0) as u64, u32le(data, 32).unwrap_or(0) as u64, u16le(data, 46).unwrap_or(0) as usize, u16le(data, 44).unwrap_or(0), u16le(data, 48).unwrap_or(0), u16le(data, 50).unwrap_or(0)) };
    let mut names: Vec<J> = Vec::new(); let mut bad = 0usize;
    if shnum > 0 && shoff > 0 && shentsize >= 40 { if let Some(strtab_off)=shoff.checked_add((shstrndx as u64) * (shentsize as u64)) { if let Some(strbase)=u64le(data, strtab_off as usize + if bits==64 {24} else {16}) { let strsize=if bits==64 {u64le(data, strtab_off as usize+32).unwrap_or(0)} else {u32le(data, strtab_off as usize+20).unwrap_or(0) as u64}; if strbase.saturating_add(strsize) <= data.len() as u64 { for i in 0..shnum.min(24) as usize { let off = shoff as usize + i.saturating_mul(shentsize); let no = u32le(data, off).unwrap_or(0) as usize; if let Some(n) = cstr_at(data, strbase as usize + no, 96) { if !n.is_empty() { names.push(js(&n)); } } } } else { bad += 1; } } else { bad += 1; } } else { bad += 1; } } else if shnum > 0 { bad += 1; }
    let et = match etype { 1 => "relocatable", 2 => "executable", 3 => "shared-object", 4 => "core", _ => "other" };
    let obs = vec![format!("ELF{} {}，类型 {}，入口 0x{:x}，{} 个节区 / {} 个程序头。", bits, arch, et, entry, shnum, phnum)];
    let d = jo(vec![("bits", J::Num(bits as u64)), ("endian", js("little")), ("type", js(et)), ("eType", J::Num(etype as u64)), ("machine", js(&format!("0x{:04x}", machine))), ("architecture", js(arch)), ("entryPoint", js(&format!("0x{:x}", entry))), ("programHeaderCount", J::Num(phnum as u64)), ("sectionCount", J::Num(shnum as u64)), ("sectionNamesSample", J::Arr(names)), ("unreadableSectionTable", J::Num(bad as u64))]);
    Ok(Quick { format: "elf".into(), architecture: Some(arch.into()), headline: format!("ELF{} {} · {} 个节区", bits, arch, shnum), details: d, observations: obs, fallback_reasons: Vec::new() })
}

fn main() -> ExitCode {
    let av: Vec<String> = env::args().skip(1).collect();
    if av.is_empty() || av[0] == "--help" || av[0] == "-h" { println!("REA-rust {} — fast static triage responder for REA\nUsage: rea-rust analyze <file> [--task triage|deep] [--max-strings 1..128] [--min-string-length 4..32] [--json]\nIt hashes and classifies a file read-only: format headers, entropy, printable strings. It cannot replace REA for deep analysis.", VERSION); return ExitCode::SUCCESS; }
    if av[0] == "--version" || av[0] == "-V" { println!("rea-rust {}", VERSION); return ExitCode::SUCCESS; }
    if av[0] != "analyze" { let j = jo(vec![("ok", J::Bool(false)), ("engine", js("rea-rust")), ("error", js("未知子命令；用法: rea-rust analyze <file> [--task triage|deep] [--json]"))]); println!("{}", render(&j)); return ExitCode::from(2); }
    let mut file: Option<String> = None; let mut task = "triage".to_string(); let mut max_strings = 30usize; let mut min_len = 4usize; let mut i = 1usize;
    while i < av.len() { match av[i].as_str() { "--json" => {}, "--task" => { i += 1; if i >= av.len() || !matches!(av[i].as_str(), "triage" | "deep") { eprintln!("error: --task must be triage or deep"); return ExitCode::from(2); } task = av[i].clone(); }, "--max-strings" => { i += 1; max_strings = av.get(i).and_then(|x| x.parse::<usize>().ok()).unwrap_or(0); if max_strings < 1 || max_strings > 128 { eprintln!("error: --max-strings must be 1..128"); return ExitCode::from(2); } }, "--min-string-length" => { i += 1; min_len = av.get(i).and_then(|x| x.parse::<usize>().ok()).unwrap_or(0); if min_len < 4 || min_len > 32 { eprintln!("error: --min-string-length must be 4..32"); return ExitCode::from(2); } }, x if x.starts_with('-') => { eprintln!("error: unknown option {}", x); return ExitCode::from(2); }, x => { if file.is_some() { eprintln!("error: multiple input paths"); return ExitCode::from(2); } file = Some(x.to_string()); } } i += 1; }
    let Some(path_string) = file else { eprintln!("error: missing input file"); return ExitCode::from(2); };
    match analyze(Path::new(&path_string), &task, max_strings, min_len) { Ok(j) => { println!("{}", render(&j)); ExitCode::SUCCESS }, Err(e) => { let j = jo(vec![("ok", J::Bool(false)), ("engine", js("rea-rust")), ("version", js(VERSION)), ("error", js(&e))]); println!("{}", render(&j)); ExitCode::from(1) } }
}

fn analyze(path: &Path, task: &str, max_strings: usize, min_len: usize) -> Result<J, String> {
    let meta = fs::metadata(path).map_err(|e| format!("无法访问文件: {}", e))?; if !meta.is_file() { return Err("目标不是普通文件".into()); }
    let size = meta.len(); let mut f: Vec<(String,J)> = Vec::new(); set(&mut f, "ok", J::Bool(true)); set(&mut f, "engine", js("rea-rust")); set(&mut f, "version", js(VERSION)); set(&mut f, "task", js(task)); set(&mut f, "path", js(&path.display().to_string())); set(&mut f, "fileName", js(path.file_name().and_then(|x| x.to_str()).unwrap_or(""))); set(&mut f, "sizeBytes", J::Num(size));
    let mut limits = vec!["REA-rust 只做快速静态分诊：文件识别、头部/节区摘要、SHA-256、字节熵、可打印字符串。它不反汇编、不反编译、不模拟执行、不证明程序行为。".to_string(), "分诊完成不等于逆向拆解完成；导入表、导出、调用图、控制流、语义和恶意性判断应转 REA 本体（rea_inspect_artifact）。".to_string(), "熵和字符串都是观察线索，可能被填充/加密/混淆误导；字符串可能是数据、误报或截断。".to_string()];
    if size > MAX_QUICK_BYTES { let obs=vec![format!("文件 {} 字节，超过 REA-rust 快速扫描上限 {} 字节；未读取内容。", size, MAX_QUICK_BYTES)]; set(&mut f, "format", js("oversized")); set(&mut f, "architecture", J::Null); set(&mut f, "headline", js("超过快速扫描上限")); set(&mut f, "handled", J::Bool(false)); set(&mut f, "fallbackRequired", J::Bool(true)); set(&mut f, "fallbackReasons", J::Arr(vec![js("文件过大，REA-rust 未做快速拆解；请使用 REA 本体。")])); set(&mut f, "recommendedNext", jo(vec![("tool", js("rea_inspect_artifact")), ("args", jo(vec![("path", js(&path.display().to_string()))]))])); set(&mut f, "observations", J::Arr(obs.into_iter().map(J::Str).collect())); set(&mut f, "limitations", J::Arr(limits.into_iter().map(J::Str).collect())); return Ok(J::Obj(f)); }
    let data = fs::read(path).map_err(|e| format!("读取文件失败: {}", e))?; let sha = sha256_hex(&data); let ent = entropy(&data); let text = as_text(&data); let fmt: &str = if data.len() >= 2 && &data[..2] == b"MZ" { "pe" } else if data.starts_with(b"\x7fELF") { "elf" } else if data.len() >= 4 && matches!(&data[..4], [0xcf,0xfa,0xed,0xfe] | [0xce,0xfa,0xed,0xfe] | [0xfe,0xed,0xfa,0xcf] | [0xfe,0xed,0xfa,0xce] | [0xca,0xfe,0xba,0xbe]) { "macho" } else if data.starts_with(b"\x00asm") { "wasm" } else if data.starts_with(b"PK\x03\x04") || data.starts_with(b"PK\x05\x06") { "zip" } else if data.starts_with(b"\x1f\x8b") { "gzip" } else if data.starts_with(b"%PDF") { "pdf" } else if data.len() >= 4 && &data[..4] == b"\xca\xfe\xba\xbe" { "java-class" } else if text.is_some() { "text" } else { "unknown" };
    let q: Quick = if fmt == "pe" { match inspect_pe(&data) { Ok(q) => q, Err(e) => Quick { format:"pe".into(), architecture:None, headline:"PE 解析失败".into(), details:jo(vec![("error", js(&e))]), observations:vec![], fallback_reasons:vec![format!("PE 快速解析失败：{}", e)] } } } else if fmt == "elf" { match inspect_elf(&data) { Ok(q) => q, Err(e) => Quick { format:"elf".into(), architecture:None, headline:"ELF 解析失败".into(), details:jo(vec![("error", js(&e))]), observations:vec![], fallback_reasons:vec![format!("ELF 快速解析失败：{}", e)] } } } else if fmt == "text" { let t = text.unwrap_or(""); let lines = t.lines().count(); let chars = t.chars().count(); let preview: String = t.chars().take(1200).collect(); let obs=vec![format!("UTF-8 文本，{} 行 / {} 字符。", lines, chars)]; Quick { format:"text".into(), architecture:None, headline:format!("UTF-8 文本 · {} 行", lines), details:jo(vec![("lines", J::Num(lines as u64)), ("chars", J::Num(chars as u64)), ("preview", js(&preview))]), observations:obs, fallback_reasons:Vec::new() } } else { let reason = match fmt { "macho" | "wasm" | "zip" | "gzip" | "pdf" | "java-class" => format!("REA-rust 只识别 {} 容器/格式，不做该格式的深拆；请调用 REA 本体。", fmt), _ => "REA-rust 未识别文件格式，快速拆解无法完成；请调用 REA 本体。".to_string() }; Quick { format:fmt.into(), architecture:None, headline:format!("已识别 {}（仅快速分诊）", fmt), details:jo(vec![("leadingBytesHex", js(&hex_prefix(&data, 32))), ("recognized", J::Bool(fmt != "unknown"))]), observations:vec![format!("首 {} 字节 hex: {}", data.len().min(32), hex_prefix(&data, 32))], fallback_reasons:vec![reason] } };
    let mut reasons = q.fallback_reasons.clone(); if task == "deep" { reasons.push("task=deep 要求超出快速分诊的深度逆向；由 REA 本体继续。".to_string()); } if ent >= 7.2 { reasons.push(format!("整体字节熵 {:.4} bits/byte 偏高，可能需要脱壳/深度分析；REA-rust 不判断是否恶意。", ent)); }
    let mut strings: Vec<J> = Vec::new(); let mut found = 0usize; if !data.is_empty() { let mut i=0usize; while i < data.len() { if (32..=126).contains(&data[i]) { let st=i; while i<data.len() && (32..=126).contains(&data[i]) { i+=1; } let n=i-st; if n>=min_len { found+=1; if strings.len()<max_strings { let mut text=String::from_utf8_lossy(&data[st..st+n.min(300)]).to_string(); let mut trunc=false; if n>300 { text.push_str("…"); trunc=true; } strings.push(jo(vec![("offset", J::Num(st as u64)), ("encoding", js("ascii")), ("text", js(&text)), ("truncated", J::Bool(trunc))])); } } } else { i+=1; } } let mut i=0usize; while i+1<data.len() { let lo=data[i]; let hi=data[i+1]; if (32..=126).contains(&lo) && hi==0 { let st=i; let mut n=0usize; while i+1<data.len() && data[i+1]==0 && (32..=126).contains(&data[i]) { i+=2; n+=1; } if n>=min_len { found+=1; if strings.len()<max_strings { let text:String=data[st..i].iter().step_by(2).map(|&b| b as char).collect(); strings.push(jo(vec![("offset", J::Num(st as u64)), ("encoding", js("utf-16le")), ("text", js(&text)), ("truncated", J::Bool(false))])); } } } else { i+=1; } } }
    set(&mut f, "sha256", js(&sha)); set(&mut f, "format", js(&q.format)); set(&mut f, "architecture", q.architecture.as_deref().map(js).unwrap_or(J::Null)); set(&mut f, "headline", js(&q.headline)); set(&mut f, "details", q.details); set(&mut f, "entropy", jo(vec![("bitsPerByte", J::Float(ent)), ("label", js(entropy_label(ent)))])); set(&mut f, "strings", jo(vec![("totalFound", J::Num(found as u64)), ("returned", J::Num(strings.len() as u64)), ("minLength", J::Num(min_len as u64)), ("items", J::Arr(strings))])); set(&mut f, "observations", J::Arr(q.observations.into_iter().map(J::Str).collect()));
    let fallback = !reasons.is_empty(); set(&mut f, "handled", J::Bool(!fallback)); set(&mut f, "fallbackRequired", J::Bool(fallback)); set(&mut f, "fallbackReasons", J::Arr(reasons.into_iter().map(J::Str).collect()));
    if fallback { set(&mut f, "recommendedNext", jo(vec![("tool", js("rea_inspect_artifact")), ("reason", js("REA-rust 的快速静态分诊未覆盖该目标；请调用 REA 本体插件。")), ("args", jo(vec![("path", js(&path.display().to_string()))]))])); } else { set(&mut f, "recommendedNext", J::Null); }
    limits.push("若只需文件指纹/基本格式/字符串分诊，可把 handled=true 视为快速分诊完成；不要据此声称完整逆向或行为已核实。".into()); set(&mut f, "limitations", J::Arr(limits.into_iter().map(J::Str).collect())); Ok(J::Obj(f))
}
