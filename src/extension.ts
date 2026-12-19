import * as vscode from "vscode";

export function activate(context: vscode.ExtensionContext) {
  let preview: ReturnType<typeof createPreview> | undefined;

  async function openPreview(resource?: vscode.Uri) {
    const uri = await resolveDocumentUri(resource);
    if (!uri) return;

    const document = await readDocument(uri);
    if (!document) return;

    if (!preview) {
      preview = createPreview(context.extensionUri);
      preview.panel.onDidDispose(() => { preview = undefined; });
    } else if (!preview.panel.visible) {
      preview.panel.reveal(vscode.ViewColumn.Beside, true);
    }

    const editor = vscode.window.visibleTextEditors.find(item => item.document === document);
    preview.show(document, editor?.selection.active);
  }

  async function followTab() {
    if (!preview) return;
    const uri = activeTabUri();
    if (!uri || !isManuscript(uri)) return;
    const editor = vscode.window.activeTextEditor;
    if (editor?.document.uri.toString() === uri.toString()) return;
    const document = await readDocument(uri);
    if (document && activeTabUri()?.toString() === uri.toString()) {
      preview?.show(document);
    }
  }

  context.subscriptions.push(
    vscode.commands.registerCommand("rainynovel.openPreview", openPreview),
    vscode.window.onDidChangeActiveTextEditor(editor => {
      if (!preview || !editor) return;
      const { document } = editor;
      if (document.languageId === "plaintext" || document.languageId === "markdown" || isManuscript(document.uri)) {
        preview.show(document, editor.selection.active);
      }
    }),
    vscode.window.tabGroups.onDidChangeTabs(followTab),
    vscode.window.tabGroups.onDidChangeTabGroups(followTab),
  );
}

function isManuscript(uri: vscode.Uri) {
  return /\.(txt|md)$/i.test(uri.path);
}

async function readDocument(uri: vscode.Uri) {
  try {
    return await vscode.workspace.openTextDocument(uri);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    vscode.window.showErrorMessage("无法读取文稿 " + uri.fsPath + "。原因是 " + reason);
  }
}

function activeTabUri() {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) {
    return input.uri;
  }
}

async function resolveDocumentUri(resource?: vscode.Uri) {
  if (resource instanceof vscode.Uri) return resource;
  const uri = activeTabUri() ?? vscode.window.activeTextEditor?.document.uri;
  if (uri) return uri;

  const files = await vscode.window.showOpenDialog({
    title: "选择要预览的文稿",
    filters: { "小说文稿": ["txt", "md"] },
  });
  return files?.[0];
}

function createPreview(root: vscode.Uri) {
  const panel = vscode.window.createWebviewPanel(
    "rainynovel.preview",
    "小说预览",
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(root, "out"), vscode.Uri.joinPath(root, "media")],
    },
  );

  let document: vscode.TextDocument | undefined;
  let target: vscode.Position | undefined;
  let timer: number | undefined;
  let ready = false;

  function show(next: vscode.TextDocument, position?: vscode.Position) {
    if (document === next) return;
    document = next;
    target = position ?? new vscode.Position(0, 0);
    panel.title = "预览 · " + filename(next);
    sendText();
  }

  function sendText() {
    clearTimeout(timer);
    if (!ready || !panel.visible || !document) return;
    const position = target && { line: target.line, character: target.character };
    panel.webview.postMessage({ name: filename(document), text: document.getText(), position });
    target = undefined;
  }

  panel.webview.onDidReceiveMessage(message => {
    if (message === "ready") {
      ready = true;
      sendText();
    }
  });
  panel.onDidChangeViewState(() => {
    if (!panel.visible) ready = false;
  });

  const changes = vscode.workspace.onDidChangeTextDocument(event => {
    if (event.document !== document) return;
    const change = event.contentChanges[0];
    if (!change) return;
    target = document.positionAt(change.rangeOffset + change.text.length);
    clearTimeout(timer);
    timer = setTimeout(sendText, 120);
  });

  panel.onDidDispose(() => {
    clearTimeout(timer);
    changes.dispose();
  });
  panel.webview.html = previewHtml(panel.webview, root);
  return { panel, show };
}

function filename(document: vscode.TextDocument) {
  return document.uri.path.split("/").pop() ?? document.fileName;
}

function previewHtml(webview: vscode.Webview, root: vscode.Uri) {
  const css = webview.asWebviewUri(vscode.Uri.joinPath(root, "media", "preview.css"));
  const script = webview.asWebviewUri(vscode.Uri.joinPath(root, "out", "preview.js"));
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource}">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="${css}">
    <title>小说预览</title>
  </head>
  <body>
    <main>
      <header><span id="name"></span></header>
      <section aria-label="小说正文"><article></article></section>
      <nav aria-label="翻页">
        <button id="previous" aria-label="上一页" title="上一页（← / Page Up）" disabled>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>
        </button>
        <output aria-live="polite"><span id="current">1</span><span class="slash">/</span><span id="total">1</span></output>
        <button id="next" aria-label="下一页" title="下一页（→ / Page Down）" disabled>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
        </button>
      </nav>
    </main>
    <script src="${script}"></script>
  </body>
</html>`;
}
