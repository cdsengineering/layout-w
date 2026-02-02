"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const iconv = __importStar(require("iconv-lite"));
const SUPPORTED_WIDGETS = new Set([
    "BUTTON",
    "RECTANGLE",
    "BROWSE",
    "FRAME",
    "IMAGE",
    "COMBO-BOX",
    "RADIO-SET",
    "SELECTION-LIST",
    "EDITOR",
    "SLIDER",
    "TOGGLE-BOX",
    "TEXT",
]);
let panel;
let currentFile;
let outputChannel;
function activate(context) {
    outputChannel = vscode.window.createOutputChannel("AppBuilder Visualizer");
    outputChannel.show(true);
    const openCommand = vscode.commands.registerCommand("appbuilderVisualizer.open", async () => {
        const filePath = await pickWFile();
        if (!filePath) {
            return;
        }
        openOrUpdatePanel(context, filePath);
    });
    context.subscriptions.push(openCommand);
    if (outputChannel) {
        context.subscriptions.push(outputChannel);
    }
    // Auto-open when a .w file becomes active
    const maybeOpenActive = (editor) => {
        if (!editor) {
            return;
        }
        const filePath = editor.document.fileName;
        if (filePath.toLowerCase().endsWith(".w")) {
            openOrUpdatePanel(context, filePath);
        }
    };
    context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor((editor) => {
        maybeOpenActive(editor);
    }));
    context.subscriptions.push(vscode.workspace.onDidOpenTextDocument((doc) => {
        if (doc.fileName.toLowerCase().endsWith(".w")) {
            openOrUpdatePanel(context, doc.fileName);
        }
    }));
    // If a .w file is already open on startup
    if (vscode.window.activeTextEditor) {
        maybeOpenActive(vscode.window.activeTextEditor);
    }
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((doc) => {
        if (panel && currentFile && path.normalize(doc.fileName) === path.normalize(currentFile)) {
            openOrUpdatePanel(context, currentFile, true);
        }
    }));
}
function deactivate() {
    // No-op.
}
function getNonce() {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let value = "";
    for (let i = 0; i < 16; i += 1) {
        value += chars[Math.floor(Math.random() * chars.length)];
    }
    return value;
}
async function pickWFile() {
    const active = vscode.window.activeTextEditor?.document;
    if (active && active.fileName.toLowerCase().endsWith(".w")) {
        return active.fileName;
    }
    const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        openLabel: "Open .w file",
        filters: {
            "AppBuilder": ["w"],
        },
    });
    if (!picked || picked.length === 0) {
        return undefined;
    }
    return picked[0].fsPath;
}
function openOrUpdatePanel(context, filePath, isRefresh = false) {
    currentFile = filePath;
    const title = `AppBuilder Visualizer: ${path.basename(filePath)}`;
    if (!panel) {
        panel = vscode.window.createWebviewPanel("appbuilderVisualizer", title, vscode.ViewColumn.Beside, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "media")],
        });
        panel.webview.onDidReceiveMessage(async (message) => {
            if (!message || typeof message !== "object") {
                return;
            }
            if (message.type === "openFile") {
                const picked = await vscode.window.showOpenDialog({
                    canSelectMany: false,
                    openLabel: "Open .w file",
                    filters: {
                        AppBuilder: ["w"],
                    },
                });
                if (picked && picked.length > 0) {
                    openOrUpdatePanel(context, picked[0].fsPath, false);
                }
            }
            if (message.type === "refreshFile" && currentFile) {
                openOrUpdatePanel(context, currentFile, true);
            }
            if (message.type === "reveal" && currentFile && typeof message.line === "number") {
                const doc = await vscode.workspace.openTextDocument(currentFile);
                const editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
                const pos = new vscode.Position(Math.max(message.line - 1, 0), 0);
                editor.selection = new vscode.Selection(pos, pos);
                editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
            }
        });
        panel.onDidDispose(() => {
            panel = undefined;
            currentFile = undefined;
        });
    }
    else {
        panel.title = title;
    }
    const encoding = vscode.workspace
        .getConfiguration("appbuilderVisualizer")
        .get("fileEncoding", "iso-8859-1");
    const dictionaryFile = vscode.workspace
        .getConfiguration("appbuilderVisualizer")
        .get("dictionary_file", "");
    const defaultLanguage = vscode.workspace
        .getConfiguration("appbuilderVisualizer")
        .get("default_language", "fr");
    const buffer = fs.readFileSync(filePath);
    let content = iconv.decode(buffer, encoding);
    const encLower = encoding.toLowerCase();
    if (encLower === "iso-8859-1" || encLower === "latin1") {
        const utf8 = buffer.toString("utf8");
        const mojibake = /Ã./.test(content);
        const utf8LooksBetter = utf8.includes("§") && !/Ã./.test(utf8);
        if (mojibake && utf8LooksBetter) {
            content = utf8;
        }
    }
    const dictionary = loadTranslationDictionary(dictionaryFile, filePath);
    const translateLabel = buildLabelTranslator(dictionary, defaultLanguage);
    const parsed = parseAppBuilder(content, translateLabel);
    panel.webview.html = renderWebview(panel.webview, context, parsed, filePath, isRefresh);
}
function parseAppBuilder(content, translateLabel) {
    const lines = content.split(/\r?\n/);
    const typeByName = {};
    const fillInByName = new Set();
    const sizeByName = {};
    const labelByName = {};
    const browseColumnsByName = {};
    const widgets = [];
    const triggersByObject = {};
    const procedures = [];
    const procedureBlocks = [];
    const procedureLineByName = {};
    let enableUIBlock = "";
    let rowMatches = 0;
    const atRowCount = (content.match(/\bAT\s+ROW\b/gi) || []).length;
    const defineRegex = /^\s*DEFINE\s+(\w[\w-]*)\s+([A-Za-z0-9_.-]+)/i;
    const defineVarRegex = /^\s*DEFINE\s+VARIABLE\s+([A-Za-z0-9_.-]+)/i;
    const viewAsRegex = /\bVIEW-AS\s+([A-Za-z-]+)/i;
    const labelRegex = /\bLABEL\s+"([^"]*)"/i;
    const sizeRegex = /\bSIZE\s+([0-9.]+)\s+BY\s+([0-9.]+)/i;
    const columnLabelRegex = /\bCOLUMN-LABEL\s+"([^"]*)"/gi;
    const fillInSettingsRegex = /SETTINGS FOR FILL-IN\s+([A-Za-z0-9_.-]+)/i;
    const normalizeLabel = (value) => value.replace(/Ãµ/g, "\u00A7");
    let inDefine = false;
    let defineName = null;
    let defineType = null;
    let defineLines = [];
    const flushDefine = () => {
        if (!defineName) {
            inDefine = false;
            defineType = null;
            defineLines = [];
            return;
        }
        const block = defineLines.join(" ");
        const viewAsMatch = block.match(viewAsRegex);
        let widgetType = defineType ? defineType.toUpperCase() : "";
        if (viewAsMatch) {
            widgetType = viewAsMatch[1].toUpperCase();
        }
        if (widgetType === "FILL-IN") {
            typeByName[defineName] = "FIELD";
        }
        else if (SUPPORTED_WIDGETS.has(widgetType)) {
            typeByName[defineName] = widgetType;
        }
        const sizeMatch = block.match(sizeRegex);
        if (sizeMatch) {
            sizeByName[defineName] = {
                width: parseFloat(sizeMatch[1]),
                height: parseFloat(sizeMatch[2]),
            };
        }
        const labelMatch = block.match(labelRegex);
        if (labelMatch) {
            labelByName[defineName] = normalizeLabel(labelMatch[1]);
        }
        inDefine = false;
        defineName = null;
        defineType = null;
        defineLines = [];
    };
    let inBrowse = false;
    let browseName = "";
    let browseLines = [];
    const flushBrowse = () => {
        if (!browseName) {
            inBrowse = false;
            browseLines = [];
            return;
        }
        const labels = [];
        let inDisplay = false;
        for (const line of browseLines) {
            if (!inDisplay) {
                if (/\bDISPLAY\b/i.test(line)) {
                    inDisplay = true;
                }
                continue;
            }
            if (/\bENABLE\b/i.test(line)) {
                break;
            }
            const match = line.match(/^\s*([A-Za-z0-9_.-]+)(?:\s+@\s*[A-Za-z0-9_.-]+)?[\s\S]*?\bCOLUMN-LABEL\s+"([^"]*)"/i);
            if (match) {
                const name = match[1];
                const raw = normalizeLabel(match[2]);
                labels.push({ name, label: raw, raw });
            }
        }
        if (labels.length > 0) {
            browseColumnsByName[browseName] = labels;
        }
        inBrowse = false;
        browseName = "";
        browseLines = [];
    };
    for (const line of lines) {
        const fillInMatch = line.match(fillInSettingsRegex);
        if (fillInMatch) {
            fillInByName.add(fillInMatch[1]);
        }
        const browseMatch = line.match(/^\s*DEFINE\s+BROWSE\s+([A-Za-z0-9_.-]+)/i);
        if (browseMatch) {
            if (inBrowse) {
                flushBrowse();
            }
            inBrowse = true;
            browseName = browseMatch[1];
            browseLines = [line];
            if (line.trim().endsWith(".")) {
                flushBrowse();
            }
        }
        if (inBrowse) {
            browseLines.push(line);
            if (line.trim().endsWith(".")) {
                flushBrowse();
            }
        }
        const defineMatch = line.match(defineRegex);
        if (defineMatch) {
            if (inDefine) {
                flushDefine();
            }
            inDefine = true;
            defineType = defineMatch[1];
            defineName = defineMatch[2];
            defineLines = [line];
            if (line.trim().endsWith(".")) {
                flushDefine();
            }
            continue;
        }
        const defineVarMatch = line.match(defineVarRegex);
        if (defineVarMatch) {
            if (inDefine) {
                flushDefine();
            }
            inDefine = true;
            defineType = "VARIABLE";
            defineName = defineVarMatch[1];
            defineLines = [line];
            if (line.trim().endsWith(".")) {
                flushDefine();
            }
            continue;
        }
        if (inDefine) {
            defineLines.push(line);
            if (line.trim().endsWith(".")) {
                flushDefine();
            }
        }
    }
    if (inDefine) {
        flushDefine();
    }
    const widgetStartRegex = /^\s*([A-Za-z0-9_.-]+)\s+AT\s+ROW\s+([0-9.]+)\s+COL\s+([0-9.]+)/i;
    let current;
    function pushCurrent() {
        if (!current) {
            return;
        }
        widgets.push(current);
        current = undefined;
    }
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const widgetMatch = line.match(widgetStartRegex);
        if (widgetMatch) {
            rowMatches += 1;
            pushCurrent();
            const name = widgetMatch[1];
            const row = parseFloat(widgetMatch[2]);
            const col = parseFloat(widgetMatch[3]);
            const type = resolveType(name, typeByName, fillInByName);
            current = {
                name,
                type,
                row,
                col,
                width: 8,
                height: 1,
                label: labelByName[name],
                line: i + 1,
            };
            const sizeMatch = line.match(sizeRegex);
            if (sizeMatch) {
                current.width = parseFloat(sizeMatch[1]);
                current.height = parseFloat(sizeMatch[2]);
            }
            else if (sizeByName[name]) {
                current.width = sizeByName[name].width;
                current.height = sizeByName[name].height;
            }
            const labelMatch = line.match(labelRegex);
            if (labelMatch) {
                current.label = normalizeLabel(labelMatch[1]);
            }
            continue;
        }
        if (current) {
            const sizeMatch = line.match(sizeRegex);
            if (sizeMatch) {
                current.width = parseFloat(sizeMatch[1]);
                current.height = parseFloat(sizeMatch[2]);
            }
            else if (sizeByName[current.name]) {
                current.width = sizeByName[current.name].width;
                current.height = sizeByName[current.name].height;
            }
            const labelMatch = line.match(labelRegex);
            if (labelMatch) {
                current.label = normalizeLabel(labelMatch[1]);
            }
            if (/^\s*WITH\b/i.test(line)) {
                pushCurrent();
            }
        }
    }
    pushCurrent();
    if (translateLabel) {
        for (const widget of widgets) {
            if (typeof widget.label === "string" && widget.label.length > 0) {
                widget.label = translateLabel(widget.label);
            }
        }
        for (const browseName of Object.keys(browseColumnsByName)) {
            browseColumnsByName[browseName] = browseColumnsByName[browseName].map((col) => ({
                name: col.name,
                label: translateLabel(col.label),
                raw: col.raw,
            }));
        }
    }
    for (const widget of widgets) {
        if (widget.type === "BROWSE") {
            const columns = browseColumnsByName[widget.name];
            if (columns && columns.length > 0) {
                widget.columns = columns;
            }
        }
    }
    const triggerRegex = /\bON\s+([A-Za-z0-9_-]+)\s+OF\s+([A-Za-z0-9_.-]+)/i;
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const match = line.match(triggerRegex);
        if (!match) {
            continue;
        }
        const event = match[1].toUpperCase();
        const objectName = match[2];
        if (!triggersByObject[objectName]) {
            triggersByObject[objectName] = [];
        }
        if (!triggersByObject[objectName].some((t) => t.event === event)) {
            triggersByObject[objectName].push({ event, line: i + 1 });
        }
    }
    const procRegex = /^\s*PROCEDURE\s+([A-Za-z0-9_.-]+)/i;
    let inProc = false;
    let procName = "";
    let procLines = [];
    let procStartLine = 0;
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const startMatch = line.match(procRegex);
        if (startMatch) {
            if (inProc && procName) {
                const body = procLines.join("\n");
                procedureBlocks.push({ name: procName, body });
                procedures.push({ name: procName, line: procStartLine || 1 });
                procedureLineByName[procName] = procStartLine || 1;
                if (procName.toLowerCase() === "enable_ui") {
                    enableUIBlock = body;
                }
            }
            inProc = true;
            procName = startMatch[1];
            procStartLine = i + 1;
            procLines = [line];
            continue;
        }
        if (inProc) {
            procLines.push(line);
            if (/^\s*END\s+PROCEDURE\b/i.test(line)) {
                const body = procLines.join("\n");
                procedureBlocks.push({ name: procName, body });
                procedures.push({ name: procName, line: procStartLine || 1 });
                procedureLineByName[procName] = procStartLine || 1;
                if (procName.toLowerCase() === "enable_ui") {
                    enableUIBlock = body;
                }
                inProc = false;
                procName = "";
                procLines = [];
            }
        }
    }
    if (inProc && procName) {
        const body = procLines.join("\n");
        procedureBlocks.push({ name: procName, body });
        procedures.push({ name: procName, line: procStartLine || 1 });
        procedureLineByName[procName] = procStartLine || 1;
        if (procName.toLowerCase() === "enable_ui") {
            enableUIBlock = body;
        }
    }
    widgets.sort((a, b) => a.row - b.row || a.col - b.col || a.name.localeCompare(b.name));
    const proceduresByWidget = {};
    const widgetNames = widgets.map((w) => w.name);
    const columnNames = [];
    for (const cols of Object.values(browseColumnsByName)) {
        for (const col of cols) {
            columnNames.push(col.name);
        }
    }
    const namesForProcedures = Array.from(new Set([...widgetNames, ...columnNames]));
    for (const name of namesForProcedures) {
        const needle = name.toLowerCase();
        const matched = [];
        for (const proc of procedureBlocks) {
            if (proc.body.toLowerCase().includes(needle)) {
                matched.push(proc.name);
            }
        }
        proceduresByWidget[name] = matched;
    }
    const enableSet = new Set();
    if (enableUIBlock) {
        const widgetNameByLower = new Map();
        for (const name of widgetNames) {
            widgetNameByLower.set(name.toLowerCase(), name);
        }
        const statements = [];
        const blockLines = enableUIBlock.split(/\r?\n/);
        let collecting = false;
        let buffer = "";
        for (const line of blockLines) {
            if (!collecting) {
                if (/^\s*ENABLE\b/i.test(line)) {
                    collecting = true;
                    buffer = line;
                }
            }
            else {
                buffer += " " + line;
            }
            if (collecting && line.trim().endsWith(".")) {
                statements.push(buffer);
                collecting = false;
                buffer = "";
            }
        }
        if (collecting && buffer.trim()) {
            statements.push(buffer);
        }
        if (outputChannel) {
            const hasEnableAll = /\bENABLE\s+ALL\b/i.test(enableUIBlock);
            outputChannel.appendLine(`[enable_ui] statements=${statements.length} enable_all=${hasEnableAll}`);
            for (const statement of statements) {
                outputChannel.appendLine(`[enable_ui] statement: ${statement.replace(/\s+/g, " ").trim()}`);
            }
        }
        for (const statement of statements) {
            const cut = statement.replace(/\bWITH\b[\s\S]*$/i, "");
            const tokens = cut.split(/[,\s]+/).filter(Boolean);
            if (/^\s*ENABLE\s+ALL\b/i.test(cut)) {
                for (const name of widgetNames) {
                    enableSet.add(name);
                }
                continue;
            }
            for (const token of tokens) {
                const upper = token.toUpperCase();
                if (upper === "ENABLE") {
                    continue;
                }
                if (token.startsWith("{&") && token.endsWith("}")) {
                    continue;
                }
                const cleaned = token.replace(/\.$/, "");
                const key = cleaned.toLowerCase();
                const match = widgetNameByLower.get(key);
                if (outputChannel && key === "rect_") {
                    outputChannel.appendLine(`[enable_ui] rect_ token in: ${statement.replace(/\s+/g, " ").trim()}`);
                }
                if (match) {
                    enableSet.add(match);
                    if (outputChannel && key === "rect_") {
                        outputChannel.appendLine(`[enable_ui] rect_ matched from: ${statement.replace(/\s+/g, " ").trim()}`);
                    }
                }
            }
        }
    }
    if (outputChannel) {
        const sample = Array.from(enableSet).slice(0, 20).join(", ");
        outputChannel.appendLine(`[enable_ui] widgets=${enableSet.size}` + (sample ? ` sample=${sample}` : ""));
        const checkName = "rect_";
        outputChannel.appendLine(`[enable_ui] contains ${checkName}: ${enableSet.has(checkName)}`);
    }
    return {
        widgets,
        triggersByObject,
        procedures,
        proceduresByWidget,
        procedureLineByName,
        enableUIWidgets: Array.from(enableSet),
        rowMatches,
        contentLength: content.length,
        lineCount: lines.length,
        atRowCount,
    };
}
function loadTranslationDictionary(dictionaryFile, filePath) {
    const trimmed = dictionaryFile ? dictionaryFile.trim() : "";
    if (!trimmed) {
        return null;
    }
    const dictPath = resolveDictionaryPath(trimmed, filePath);
    if (!fs.existsSync(dictPath)) {
        outputChannel?.appendLine(`[dictionary] file not found: ${dictPath}`);
        return null;
    }
    try {
        const raw = fs.readFileSync(dictPath, "utf8");
        const data = JSON.parse(raw);
        if (!data || typeof data !== "object") {
            outputChannel?.appendLine(`[dictionary] invalid JSON object at: ${dictPath}`);
            return null;
        }
        outputChannel?.appendLine(`[dictionary] loaded: ${dictPath}`);
        return data;
    }
    catch {
        outputChannel?.appendLine(`[dictionary] failed to read/parse: ${dictPath}`);
        return null;
    }
}
function resolveDictionaryPath(dictionaryFile, filePath) {
    if (dictionaryFile.startsWith("~/") || dictionaryFile === "~") {
        const home = process.env.HOME || "";
        if (home) {
            const suffix = dictionaryFile === "~" ? "" : dictionaryFile.slice(2);
            dictionaryFile = path.join(home, suffix);
        }
    }
    if (path.isAbsolute(dictionaryFile)) {
        return dictionaryFile;
    }
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(filePath));
    const baseDir = workspaceFolder ? workspaceFolder.uri.fsPath : path.dirname(filePath);
    return path.join(baseDir, dictionaryFile);
}
function buildLabelTranslator(dictionary, defaultLanguage) {
    const lang = defaultLanguage ? defaultLanguage.trim() : "";
    if (!dictionary || !lang) {
        return (value) => value;
    }
    const langMap = dictionary[lang];
    if (!langMap || typeof langMap !== "object") {
        return (value) => value;
    }
    const tokenRegex = /([\u00A7\u00F5\u0151])(\d+)\1/g;
    return (value) => value.replace(tokenRegex, (match, _marker, code) => {
        const translated = langMap[code];
        if (typeof translated === "string" && translated.length > 0) {
            return `\u00A7${code}\u00A7 ${translated}`;
        }
        return match;
    });
}
function resolveType(name, typeByName, fillInByName) {
    const direct = typeByName[name];
    if (direct) {
        return direct;
    }
    if (fillInByName.has(name)) {
        return "FIELD";
    }
    if (name.includes(".")) {
        return "FIELD";
    }
    return "WIDGET";
}
function renderWebview(webview, context, parsed, filePath, isRefresh) {
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "media", "main.js"));
    const data = {
        filePath,
        widgets: parsed.widgets,
        triggersByObject: parsed.triggersByObject,
        procedures: parsed.procedures,
        proceduresByWidget: parsed.proceduresByWidget,
        procedureLineByName: parsed.procedureLineByName,
        enableUIWidgets: parsed.enableUIWidgets,
        rowMatches: parsed.rowMatches,
        contentLength: parsed.contentLength,
        lineCount: parsed.lineCount,
        atRowCount: parsed.atRowCount,
        refresh: isRefresh,
    };
    const dataBase64 = Buffer.from(JSON.stringify(data), "utf8").toString("base64");
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>AppBuilder Visualizer</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src ${webview.cspSource};" />
<style>
  :root {
    --bg: #f2efe9;
    --ink: #1b1b1b;
    --accent: #1f6feb;
    --panel: #ffffff;
    --grid: #d9d2c6;
    --btn: #d7662d;
    --field: #2a9d8f;
    --browse: #6f42c1;
    --rect: #334155;
    --widget: #64748b;
    --frame: #111827;
  }
  * { box-sizing: border-box; }
  html, body {
    height: 100%;
    width: 100%;
    margin: 0;
    padding: 0;
  }
  body {
    margin: 0;
    font-family: "Fira Sans", "Segoe UI", sans-serif;
    color: var(--ink);
    background: radial-gradient(circle at top, #ffffff 0%, var(--bg) 48%, #e9e1d5 100%);
    display: flex;
    flex-direction: column;
    height: 100vh;
    width: 100%;
    position: relative;
    overflow: hidden;
  }
  body.no-selection .info {
    opacity: 0;
    pointer-events: none;
  }
  header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    background: #fef8ee;
    border-bottom: 1px solid #e3d8c9;
    height: 56px;
    flex-shrink: 0;
    position: relative;
    z-index: 2;
    width: 100%;
  }
  header h1 {
    font-size: 16px;
    margin: 0;
    font-weight: 600;
    letter-spacing: 0.2px;
  }
  .container {
    display: grid;
    grid-template-columns: minmax(420px, 1fr) 320px;
    flex: 1;
    min-height: 0;
    height: 100%;
    position: absolute;
    left: 0;
    right: 0;
    top: 56px;
    bottom: 0;
  }
  .stage {
    position: relative;
    overflow: auto;
    padding: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
    box-sizing: border-box;
  }
  .stage-inner {
    padding: 0;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
  }
  .canvas {
    position: relative;
    background: linear-gradient(90deg, rgba(255,255,255,0.6), rgba(255,255,255,0)),
                linear-gradient(0deg, rgba(255,255,255,0.6), rgba(255,255,255,0));
    border: 1px solid #e0d6c7;
    border-radius: 0;
    padding: 0;
    flex: 1;
    min-height: 360px;
    height: 100%;
    display: block;
    color: #1f2937;
    font-size: 12px;
  }
  .grid {
    position: absolute;
    inset: 8px;
    background-image: linear-gradient(to right, var(--grid) 1px, transparent 1px),
                      linear-gradient(to bottom, var(--grid) 1px, transparent 1px);
    opacity: 0.3;
    pointer-events: none;
  }
  .widget {
    position: absolute;
    border-radius: 0;
    border: 2px solid transparent;
    padding: 4px 6px;
    font-size: 11px;
    color: #fff;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    box-shadow: 0 8px 16px rgba(0,0,0,0.08);
    transition: transform 0.15s ease, border-color 0.15s ease;
  }
  .widget.bg {
    opacity: 0.38;
    box-shadow: none;
    color: rgba(255,255,255,0.7);
  }
  .widget:hover {
    transform: translateY(-2px);
    border-color: #ffffff;
  }
  .widget.selected {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px rgba(31,111,235,0.35);
  }
  .info {
    padding: 16px;
    border-left: 1px solid #e3d8c9;
    background: var(--panel);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .info-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .close-detail {
    border: none;
    background: #e2e8f0;
    color: #111827;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 12px;
    cursor: pointer;
  }
  body.no-selection .info {
    display: none;
  }
  body.no-selection .container {
    grid-template-columns: 1fr;
  }
  .info h2 {
    margin: 0;
    font-size: 18px;
  }
  .info .section {
    background: #f7f2ea;
    border-radius: 10px;
    padding: 10px 12px;
  }
  .info .label {
    font-size: 12px;
    color: #6b7280;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .pill {
    display: inline-block;
    padding: 4px 8px;
    border-radius: 999px;
    font-size: 12px;
    margin: 4px 4px 0 0;
    background: #e2e8f0;
  }
  .toolbar {
    display: flex;
    align-items: center;
    gap: 0;
    margin-left: 0;
    width: 100%;
    justify-content: flex-start;
  }
  .toggle-group {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .toggle-wrap {
    display: inline-flex;
    align-items: center;
  }
  .toolbar-spacer {
    flex: 1;
  }
  .toolbar button.active {
    background: #0f172a;
  }
  .toggle {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0;
    border-radius: 0;
    background: transparent;
    color: #111827;
    font-size: 12px;
    cursor: pointer;
    user-select: none;
  }
  .toggle input {
    margin: 0;
  }
  .toolbar button {
    border: none;
    border-radius: 999px;
    padding: 6px 12px;
    font-size: 12px;
    cursor: pointer;
    background: #1f6feb;
    color: #fff;
  }
  .badge {
    background: #f1ece4;
    color: #1f2937;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 12px;
  }
  .toolbar button.secondary {
    background: #475569;
  }
  .toolbar input {
    width: 120px;
  }
  .meta {
    font-size: 12px;
    color: #6b7280;
  }
  .list-view {
    display: none;
    padding: 16px;
    min-height: 200px;
    background: #fffaf3;
    border: 1px solid #eadfce;
    border-radius: 12px;
  }
  .list-view.active {
    display: block;
  }
  .list-group {
    margin-bottom: 16px;
  }
  .list-group h3 {
    margin: 0 0 8px 0;
    font-size: 14px;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: #475569;
  }
  .list-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 8px;
    cursor: pointer;
    font-size: 13px;
  }
  .list-item:hover {
    background: #f1ece4;
  }
  .list-item.selected {
    background: #dbeafe;
  }
  .icon-pill {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    color: #fff;
    font-weight: 600;
  }
  @media (max-width: 960px) {
    .container {
      display: flex;
      flex-direction: column;
    }
    .stage {
      flex: 1;
      min-height: 240px;
    }
    .info {
      border-left: none;
      border-top: 1px solid #e3d8c9;
      max-height: 40vh;
      overflow: auto;
    }
  }
</style>
</head>
<body class="no-selection">
  <header>
    <div class="toolbar">
      <div class="toggle-group">
        <div class="toggle-wrap">
          <label class="toggle">
            <input id="viewToggle" type="checkbox" checked />
            <span>UI</span>
          </label>
        </div>
        <div class="toggle-wrap">
          <label class="toggle">
            <input id="onlyVisibleToggle" type="checkbox" checked />
            <span>Enable UI</span>
          </label>
        </div>
      </div>
      <div class="toolbar-spacer"></div>
      <input id="widgetSearch" type="text" placeholder="Search widget name…" style="min-width: 220px;" />
    </div>
  </header>
  <div class="container" style="height: calc(100vh - 56px); min-height: 200px; overflow: auto; width: 100%;">
    <div class="stage" style="height: 100%; overflow: auto; padding: 0; min-height: 0;">
      <div class="stage-inner" style="height: 100%; min-height: 0; display: flex; flex-direction: column;">
        <div class="canvas" id="canvas" style="flex: 1; min-height: 0; height: 100%; background: #ffffff; border: 1px solid #e0d6c7; border-radius: 0; position: relative; overflow: hidden; font-family: Arial, sans-serif; font-size: 9pt;">
          <div class="grid" id="grid" style="position: absolute; inset: 8px; opacity: 0.3; pointer-events: none;"></div>
        </div>
        <div class="list-view" id="listView" style="display: none;"></div>
      </div>
    </div>
    <aside class="info">
      <div class="info-header">
        <h2 id="selectionTitle"></h2>
        <button class="close-detail" id="closeDetailBtn">Close</button>
      </div>
      <div class="section">
        <div class="label">Type</div>
        <div id="selectionType">-</div>
      </div>
      <div class="section">
        <div class="label">Label</div>
        <div id="selectionLabel">-</div>
      </div>
      <div class="section">
        <div class="label">Size</div>
        <div id="selectionSize">-</div>
      </div>
      <div class="section">
        <div class="label">Triggers</div>
        <div id="selectionTriggers">None</div>
      </div>
      <div class="section">
        <div class="label">Procedures (widget)</div>
        <div id="selectionProcedures">None</div>
      </div>
    </aside>
  </div>

<script id="appbuilder-data" type="application/json">${dataBase64}</script>
<script src="${scriptUri}"></script>
</body>
</html>`;
}
//# sourceMappingURL=extension.js.map