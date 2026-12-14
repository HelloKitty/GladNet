"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const os = require("node:os");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const cfg = ts.readConfigFile(path.join(root, "tsconfig.json"), ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent({ ...cfg.config, include: ["tests/types.ts"] }, ts.sys, root,
	{ rootDir: root, noEmit: true, declaration: false });
const errors = [...parsed.errors, ...ts.getPreEmitDiagnostics(ts.createProgram(parsed.fileNames, parsed.options))];
if (errors.length) throw Error(ts.formatDiagnostics(errors, {
	getCurrentDirectory: () => root, getCanonicalFileName: p => p, getNewLine: () => "\n",
}));
console.log("PASS TypeScript contracts");

// The package uses only TS.import. Match its sibling resolution and cache.
// Studio tests exercise the real loader, RemoteEvent and Heartbeat.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gladnet4-"));
try {
	const local = path.join(root, ".tools", process.platform === "win32" ? "luau.exe" : "luau");
	const exe = process.env.LUAU_EXE || (fs.existsSync(local) ? local : "luau");
	let code = "local factories, loaded = {}, {}\nlocal script = {}\nscript.Parent = script\nlocal _G = {[script]={}}\n";
	code += "_G[script].import = function(context, parent, name) if not loaded[name] then loaded[name] = factories[name]() end return loaded[name] end\n";
	for (const name of fs.readdirSync(path.join(root, "out")).filter(n => n.endsWith(".luau")).sort()) {
		code += "factories[" + JSON.stringify(name.slice(0, -5)) + "] = function()\n" +
			fs.readFileSync(path.join(root, "out", name), "utf8") + "\nend\n";
	}
	code += "local net = factories.init()\n" + fs.readFileSync(path.join(__dirname, "session.luau"), "utf8");
	const test = path.join(dir, "session.luau");
	fs.writeFileSync(test, code);
	execFileSync(exe, [test], { cwd: dir, stdio: "inherit" });
} finally {
	fs.rmSync(dir, { recursive: true, force: true });
}
