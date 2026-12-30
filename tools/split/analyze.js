/**
 * 拆大文件用的分析器。**在浏览器里跑**（没有 Node 的机器上唯一靠谱的办法）：
 *
 *   1. 内置浏览器打开 https://www.typescriptlang.org/play（页面上有全局的 `ts` 编译器）
 *   2. 把这个文件的内容贴进 javascript_tool 执行一次（定义 window.SPLIT / window.fnv）
 *   3. await SPLIT("<已推送的 commit sha>", "src/modules/<模块>", { 顶层名字: "目标文件.tsx", ... })
 *      没写进 plan 的顶层声明留在 index.tsx。目标文件必须和 index.tsx 同目录。
 *   4. 看返回值：problems / cyc（两个文件互相引用）/ diags（预检的编译报错）都得是空的，
 *      然后把 spec 存成文件，交给同目录的 split.pl 落盘（它会逐文件核对校验和）。
 *
 * 它做的事：用类型检查器找出每个顶层声明真正引用了哪些名字（不是按字面搜，所以注释、字符串、
 * 同名的局部变量都不会误判），据此给每个新文件生成 import、给被别的文件用到的声明补 export，
 * 再把拆完的结果当成一个虚拟工程预检一遍（没用到的导入、找不到的名字、没导出的成员）。
 *
 * 局限：只搬**顶层声明**（连同它上面的注释）；import 语句之间的注释会丢；
 * 组件函数体内部的拆分（比如把 Page 的一个 tab 抽成组件）它帮不上，那得手写。
 */
window.fnv = (s) => {
  const b = new TextEncoder().encode(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
};

window.SPLIT = async (sha, dir, plan, remap = {}) => {
  const url = `https://raw.githubusercontent.com/BingBing908/life-dashboard/${sha}/${dir}/index.tsx`;
  const src = (await (await fetch(url)).text()).replace(/\r\n/g, "\n");
  const fn = "/m/index.tsx";
  const mkHost = (files) => ({
    getSourceFile: (n, lv) => files[n] !== undefined ? ts.createSourceFile(n, files[n], lv, true, n.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS) : undefined,
    getDefaultLibFileName: () => "lib.d.ts", writeFile() {}, getCurrentDirectory: () => "/", getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true, getNewLine: () => "\n", fileExists: (f) => files[f] !== undefined, readFile: (f) => files[f],
    resolveModuleNames: (names) => names.map((n) => {
      if (!n.startsWith("./")) return undefined;
      for (const ext of [".ts", ".tsx"]) { const p = "/m/" + n.slice(2) + ext; if (files[p] !== undefined) return { resolvedFileName: p, extension: ext }; }
      return undefined;
    }),
  });
  const opts = { noLib: true, jsx: ts.JsxEmit.Preserve, target: 99, module: 99, strict: true, noUnusedLocals: true, noUnusedParameters: true };
  const prog = ts.createProgram([fn], opts, mkHost({ [fn]: src }));
  const sf = prog.getSourceFile(fn), ck = prog.getTypeChecker();
  const lineOf = (p) => sf.getLineAndCharacterOfPosition(p).line + 1;
  const lines = src.split("\n");

  // ① 原文件的 import：本地名 → 来自哪个模块、是不是 type
  const imp = {};
  const stmts = [];
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st)) {
      const mod = st.moduleSpecifier.text;
      const c = st.importClause; if (!c) throw new Error("side-effect import " + mod);
      const allType = !!c.isTypeOnly;
      if (c.name) imp[c.name.text] = { mod, kind: "default", local: c.name.text, isType: allType };
      if (c.namedBindings) {
        if (ts.isNamespaceImport(c.namedBindings)) imp[c.namedBindings.name.text] = { mod, kind: "ns", local: c.namedBindings.name.text, isType: allType };
        else for (const e of c.namedBindings.elements) imp[e.name.text] = { mod, kind: "named", local: e.name.text, imported: (e.propertyName || e.name).text, isType: allType || !!e.isTypeOnly };
      }
      continue;
    }
    // ② 其余顶层语句：名字、行范围（a＝连同上方注释的起点，d＝声明那一行，b＝结束）
    const names = []; let isType = false;
    if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) { if (!ts.isIdentifier(d.name)) throw new Error("pattern decl"); names.push(d.name.text); }
    else if (st.name && ts.isIdentifier(st.name)) { names.push(st.name.text); isType = ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st); }
    const cr = ts.getLeadingCommentRanges(src, st.getFullStart()) || [];
    const startPos = cr.length ? Math.min(cr[0].pos, st.getStart()) : st.getStart();
    const exported = !!(st.modifiers && st.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
    stmts.push({ st, names, isType, a: lineOf(startPos), d: lineOf(st.getStart()), b: lineOf(st.getEnd()), exported, uses: new Set(), impUses: new Set() });
  }
  const topOf = new Map(); stmts.forEach((s) => s.names.forEach((n) => topOf.set(n, s)));

  // ③ 语句之间只能是空行，否则按行搬会丢东西
  const problems = [];
  let prevEnd = 0;
  stmts.forEach((s, i) => {
    if (i && s.a <= prevEnd) problems.push(`overlap at line ${s.a}`);
    for (let l = prevEnd + 1; i && l < s.a; l++) if (lines[l - 1].trim() !== "") problems.push(`non-blank gap line ${l}: ${lines[l - 1].slice(0, 60)}`);
    prevEnd = s.b;
  });
  for (let l = prevEnd + 1; l <= lines.length; l++) if (lines[l - 1].trim() !== "") problems.push(`tail line ${l}`);

  // ④ 每个语句引用了哪些 import、哪些别的顶层声明（靠符号解析，不靠字面）
  const isTopDecl = (d) => (d.parent === sf && (ts.isFunctionDeclaration(d) || ts.isInterfaceDeclaration(d) || ts.isTypeAliasDeclaration(d) || ts.isClassDeclaration(d) || ts.isEnumDeclaration(d))) || (ts.isVariableDeclaration(d) && d.parent.parent.parent === sf);
  for (const s of stmts) {
    const visit = (n) => {
      if (ts.isIdentifier(n)) {
        const sym = n.parent && ts.isShorthandPropertyAssignment(n.parent) ? ck.getShorthandAssignmentValueSymbol(n.parent) : ck.getSymbolAtLocation(n);
        if (sym && sym.declarations) for (const d of sym.declarations) {
          if (ts.isImportSpecifier(d) || ts.isImportClause(d) || ts.isNamespaceImport(d)) { const ln = d.name.text; if (imp[ln]) s.impUses.add(ln); }
          else if (isTopDecl(d)) { const nm = d.name.text; const t = topOf.get(nm); if (t && t !== s) s.uses.add(nm); }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(s.st);
  }

  // ⑤ 按 plan 分到各个文件，算出跨文件引用
  const fileOf = (s) => { for (const n of s.names) if (plan[n]) return plan[n]; return "index.tsx"; };
  const unknownPlan = Object.keys(plan).filter((n) => !topOf.has(n));
  if (unknownPlan.length) problems.push("plan names not found: " + unknownPlan.join(","));
  const files = {}; for (const s of stmts) { s.file = fileOf(s); (files[s.file] ||= []).push(s); }
  const needExport = new Set(); const edges = {};
  for (const s of stmts) for (const u of s.uses) { const t = topOf.get(u); if (t.file !== s.file) { needExport.add(t); ((edges[s.file] ||= {})[t.file] ||= new Set()).add(u); } }

  // ⑥ 生成每个文件的文本 + 给 split.pl 用的 spec
  const out = {}; const spec = [];
  const fmt = (parts, mod, def) => {
    const head = def ? def + (parts.length ? ", " : "") : "";
    if (!parts.length) return `import ${head} from "${mod}";`.replace("  ", " ");
    const one = `import ${head}{ ${parts.join(", ")} } from "${mod}";`;
    return one.length <= 100 ? one : `import ${head}{\n${parts.map((p) => "  " + p + ",").join("\n")}\n} from "${mod}";`;
  };
  for (const [f, ss] of Object.entries(files)) {
    const used = new Set(); ss.forEach((s) => s.impUses.forEach((u) => used.add(u)));
    const byMod = new Map();
    for (const ln of Object.keys(imp)) if (used.has(ln)) { const i = imp[ln]; const mod = remap[i.mod + "|" + ln] || i.mod; if (!byMod.has(mod)) byMod.set(mod, []); byMod.get(mod).push(i); }
    const il = [];
    for (const [mod, is] of byMod) {
      const ns = is.find((i) => i.kind === "ns"); if (ns) { il.push(`import * as ${ns.local} from "${mod}";`); continue; }
      const def = is.find((i) => i.kind === "default");
      const parts = is.filter((i) => i.kind === "named").map((i) => (i.isType ? "type " : "") + (i.imported !== i.local ? `${i.imported} as ${i.local}` : i.local));
      il.push(fmt(parts, mod, def ? (def.isType ? "type " : "") + def.local : ""));
    }
    for (const [tf, nms] of Object.entries(edges[f] || {})) il.push(fmt([...nms].sort().map((n) => (topOf.get(n).isType ? "type " : "") + n), "./" + tf.replace(/\.tsx?$/, ""), ""));
    const body = ss.map((s) => {
      const ls = lines.slice(s.a - 1, s.b);
      if (needExport.has(s) && !s.exported) {
        const k = s.d - s.a;
        if (!/^(async function|function|const|let|type|interface|class|enum) /.test(ls[k])) problems.push(`cannot export line ${s.d}: ${ls[k].slice(0, 50)}`);
        ls[k] = "export " + ls[k];
      }
      return ls.join("\n");
    }).join("\n\n");
    const text = il.join("\n") + "\n\n" + body + "\n";
    out["/m/" + f] = text;
    spec.push(`F ${f} ${fnv(text)} ${text.split("\n").length - 1}`);
    // 行范围用冒号不用连字符：一长串「数字-数字」在工具输出里会被当成卡号打码
    spec.push("R " + ss.map((s) => `${s.a}:${s.b}`).join(" "));
    const xs = ss.filter((s) => needExport.has(s) && !s.exported).map((s) => s.d); if (xs.length) spec.push("X " + xs.join(" "));
    il.forEach((l) => l.split("\n").forEach((x) => spec.push("I " + x)));
  }

  // ⑦ 体检：原来的 import 有没有谁都不用的、有没有两个文件互相引用
  const allUsed = new Set(); stmts.forEach((s) => s.impUses.forEach((u) => allUsed.add(u)));
  const dead = Object.keys(imp).filter((n) => !allUsed.has(n)); if (dead.length) problems.push("orig imports unused: " + dead.join(","));
  const fe = Object.fromEntries(Object.entries(edges).map(([k, v]) => [k, Object.keys(v)]));
  const cyc = []; for (const a of Object.keys(fe)) for (const b of fe[a]) if ((fe[b] || []).includes(a) && a < b) cyc.push(`${a}<->${b}: ${[...edges[a][b]].join(",")} / ${[...edges[b][a]].join(",")}`);

  // ⑧ 把拆完的结果当一个虚拟工程预检（没有 lib 和 node_modules，所以只留和拆分有关的报错）
  const p2 = ts.createProgram(Object.keys(out), opts, mkHost(out));
  const known = new Set([...topOf.keys(), ...Object.keys(imp)]);
  const diags = [];
  for (const sf2 of p2.getSourceFiles()) for (const d of [...p2.getSyntacticDiagnostics(sf2), ...p2.getSemanticDiagnostics(sf2)]) {
    const msg = ts.flattenDiagnosticMessageText(d.messageText, " ");
    const keep = [6133, 6192, 6196, 2305, 2459, 2614, 2724, 1361, 1484].includes(d.code)
      || ([2304, 2552, 2503].includes(d.code) && [...known].some((k) => msg.includes(`'${k}'`)))
      || (d.category === 1 && d.code < 2000);
    if (keep) diags.push(`${sf2.fileName.slice(3)}:${sf2.getLineAndCharacterOfPosition(d.start).line + 1} TS${d.code} ${msg.slice(0, 90)}`);
  }
  window.OUT = out;
  return { problems, cyc, diags, files: Object.fromEntries(Object.entries(out).map(([k, v]) => [k.slice(3), v.split("\n").length - 1])), spec: `D ${dir}\n` + spec.join("\n") };
};
