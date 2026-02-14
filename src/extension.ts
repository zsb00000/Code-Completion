import * as vscode from 'vscode';

const STORAGE_KEY = 'cppCodeTemplates';

export function activate(context: vscode.ExtensionContext) {
	console.log('C++ Code Templates 已激活');

	// 注册保存模板命令（打开 Webview）
	const saveCommand = vscode.commands.registerCommand('code-completion.saveTemplate', () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor || editor.document.languageId !== 'cpp') {
			vscode.window.showWarningMessage('该命令只能在 .cpp 文件中使用');
			return;
		}
		createTemplatePanel(context);
	});

	// 注册查看模板列表命令
	const listCommand = vscode.commands.registerCommand('code-completion.listTemplates', () => {
		const templates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});
		const entries = Object.entries(templates);
		if (entries.length === 0) {
			vscode.window.showInformationMessage('没有保存的模板');
			return;
		}

		const items: vscode.QuickPickItem[] = entries.map(([keyword, code]) => {
			const firstLine = code.split('\n')[0].trim();
			const detail = firstLine.length > 50 ? firstLine.substring(0, 50) + '…' : firstLine;
			return {
				label: keyword,
				detail: detail
			};
		});

		vscode.window.showQuickPick(items, {
			placeHolder: '选择一个模板关键词，将在新文档中打开代码'
		}).then(selected => {
			if (selected) {
				const keyword = selected.label;
				const code = templates[keyword];
				vscode.workspace.openTextDocument({ content: code, language: 'cpp' }).then(doc => {
					vscode.window.showTextDocument(doc);
				});
			}
		});
	});

	// 注册删除模板命令
	const deleteCommand = vscode.commands.registerCommand('code-completion.deleteTemplate', () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor || editor.document.languageId !== 'cpp') {
			vscode.window.showWarningMessage('该命令只能在 .cpp 文件中使用');
			return;
		}
		deleteTemplatePanel(context);
	});

	// 注册补全提供者
	const provider = new CodeTemplateCompletionProvider(context);
	const providerDisposable = vscode.languages.registerCompletionItemProvider(
		{ language: 'cpp', scheme: 'file' },
		provider
	);

	context.subscriptions.push(saveCommand, listCommand, deleteCommand, providerDisposable);
}

/**
 * 创建保存模板的 Webview 面板
 */
function createTemplatePanel(context: vscode.ExtensionContext) {
	const panel = vscode.window.createWebviewPanel(
		'cppTemplateSaver',
		'保存代码模板',
		vscode.ViewColumn.One,
		{
			enableScripts: true,
			retainContextWhenHidden: true
		}
	);

	panel.webview.html = getWebviewContent();

	panel.webview.onDidReceiveMessage(async message => {
		if (message.command === 'save') {
			const { keyword, code } = message;
			if (!keyword || !code) {
				vscode.window.showErrorMessage('关键词和模板代码不能为空');
				return;
			}

			const templates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});

			if (templates.hasOwnProperty(keyword)) {
				const overwrite = await vscode.window.showQuickPick(['是', '否'], {
					placeHolder: `关键词 "${keyword}" 已存在，是否覆盖？`
				});
				if (overwrite !== '是') {
					panel.dispose();
					return;
				}
			}

			templates[keyword] = code;
			await context.globalState.update(STORAGE_KEY, templates);
			vscode.window.showInformationMessage(`模板已保存，关键词: ${keyword}`);
			panel.dispose();
		} else if (message.command === 'cancel') {
			panel.dispose();
		}
	}, undefined, context.subscriptions);
}

/**
 * 生成保存模板 Webview 的 HTML 内容
 */
function getWebviewContent(): string {
	return `<!DOCTYPE html>
<html lang="zh">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        body {
            font-family: var(--vscode-font-family);
            padding: 20px;
            color: var(--vscode-editor-foreground);
            background-color: var(--vscode-editor-background);
        }
        .form-group {
            margin-bottom: 20px;
        }
        label {
            display: block;
            margin-bottom: 5px;
            font-weight: bold;
        }
        input, textarea {
            width: 100%;
            padding: 8px;
            box-sizing: border-box;
            background-color: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            font-family: var(--vscode-editor-font-family);
            font-size: var(--vscode-editor-font-size);
        }
        textarea {
            min-height: 150px;
            resize: vertical;
        }
        .button-group {
            display: flex;
            gap: 10px;
            justify-content: flex-end;
        }
        button {
            padding: 8px 16px;
            cursor: pointer;
            background-color: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            border-radius: 2px;
        }
        button:hover {
            background-color: var(--vscode-button-hoverBackground);
        }
        button.secondary {
            background-color: var(--vscode-button-secondaryBackground);
            color: var(--vscode-button-secondaryForeground);
        }
        button.secondary:hover {
            background-color: var(--vscode-button-secondaryHoverBackground);
        }
    </style>
</head>
<body>
    <div class="form-group">
        <label for="keyword">关键词：</label>
        <input type="text" id="keyword" placeholder="例如：log" />
    </div>
    <div class="form-group">
        <label for="code">模板代码：</label>
        <textarea id="code" placeholder="输入你的 C++ 代码片段，换行直接输入即可"></textarea>
    </div>
    <div class="button-group">
        <button class="secondary" onclick="cancel()">取消</button>
        <button onclick="save()">保存</button>
    </div>

    <script>
        const vscode = acquireVsCodeApi();

        function save() {
            const keyword = document.getElementById('keyword').value.trim();
            const code = document.getElementById('code').value;
            if (!keyword || !code) {
                alert('关键词和模板代码不能为空');
                return;
            }
            vscode.postMessage({
                command: 'save',
                keyword: keyword,
                code: code
            });
        }

        function cancel() {
            vscode.postMessage({ command: 'cancel' });
        }
    </script>
</body>
</html>`;
}

/**
 * 创建删除模板的 Webview 面板
 */
function deleteTemplatePanel(context: vscode.ExtensionContext) {
	const templates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});
	if (Object.keys(templates).length === 0) {
		vscode.window.showInformationMessage('没有保存的模板可删除');
		return;
	}

	const panel = vscode.window.createWebviewPanel(
		'cppTemplateDeleter',
		'删除代码模板',
		vscode.ViewColumn.One,
		{
			enableScripts: true,
			retainContextWhenHidden: true
		}
	);

	// 初始渲染
	panel.webview.html = getDeleteWebviewContent(templates);

	// 处理来自 Webview 的消息
	panel.webview.onDidReceiveMessage(async message => {
		if (message.command === 'delete') {
			const keyword = message.keyword;
			if (!keyword) return;

			const templates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});
			if (templates.hasOwnProperty(keyword)) {
				delete templates[keyword];
				await context.globalState.update(STORAGE_KEY, templates);
				vscode.window.showInformationMessage(`模板 "${keyword}" 已删除`);

				const updatedTemplates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});
				if (Object.keys(updatedTemplates).length === 0) {
					vscode.window.showInformationMessage('所有模板已删除，面板将关闭');
					panel.dispose();
				} else {
					// 发送更新后的模板列表到 Webview
					panel.webview.postMessage({ command: 'update', templates: updatedTemplates });
				}
			} else {
				vscode.window.showErrorMessage(`模板 "${keyword}" 不存在`);
			}
		} else if (message.command === 'cancel') {
			panel.dispose();
		}
	}, undefined, context.subscriptions);
}

/**
 * 生成删除模板 Webview 的 HTML 内容
 */
function getDeleteWebviewContent(templates: Record<string, string>): string {
	// 将模板数据安全地嵌入 JavaScript
	const safeTemplatesJson = JSON.stringify(templates).replace(/</g, '\\u003c');

	return `<!DOCTYPE html>
<html lang="zh">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        body {
            font-family: var(--vscode-font-family);
            padding: 20px;
            color: var(--vscode-editor-foreground);
            background-color: var(--vscode-editor-background);
        }
        h2 {
            margin-top: 0;
        }
        #template-list {
            margin-bottom: 20px;
        }
        .template-item {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 10px;
            border: 1px solid var(--vscode-panel-border);
            margin-bottom: 8px;
            background-color: var(--vscode-input-background);
            border-radius: 3px;
        }
        .template-info {
            display: flex;
            flex-direction: column;
            flex-grow: 1;
            margin-right: 10px;
            overflow: hidden;
        }
        .keyword {
            font-weight: bold;
            color: var(--vscode-symbolIcon-variableForeground);
        }
        .preview {
            font-size: 0.9em;
            color: var(--vscode-descriptionForeground);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .delete-btn {
            background-color: var(--vscode-errorForeground);
            color: white;
            border: none;
            padding: 6px 12px;
            border-radius: 2px;
            cursor: pointer;
            font-size: 0.9em;
        }
        .delete-btn:hover {
            filter: brightness(1.2);
        }
        .button-group {
            display: flex;
            justify-content: flex-end;
            margin-top: 20px;
        }
        button.secondary {
            background-color: var(--vscode-button-secondaryBackground);
            color: var(--vscode-button-secondaryForeground);
            border: none;
            padding: 8px 16px;
            border-radius: 2px;
            cursor: pointer;
        }
        button.secondary:hover {
            background-color: var(--vscode-button-secondaryHoverBackground);
        }
        .empty-message {
            padding: 20px;
            text-align: center;
            color: var(--vscode-descriptionForeground);
        }
    </style>
</head>
<body>
    <h2>删除代码模板</h2>
    <p>点击模板旁边的删除按钮即可移除该模板。</p>
    <div id="template-list"></div>
    <div class="button-group">
        <button class="secondary" onclick="cancel()">关闭</button>
    </div>

    <script>
        const vscode = acquireVsCodeApi();

        // 安全的 HTML 转义函数
        function escapeHtml(text) {
            return text
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#039;');
        }

        // 渲染模板列表
        function renderTemplates(templates) {
            const container = document.getElementById('template-list');
            if (!container) return;

            const entries = Object.entries(templates);
            if (entries.length === 0) {
                container.innerHTML = '<div class="empty-message">没有模板可显示</div>';
                return;
            }

            let html = '';
            for (const [keyword, code] of entries) {
                const preview = code.split('\\n')[0].trim() || '空代码';
                const escapedKeyword = escapeHtml(keyword);
                const escapedPreview = escapeHtml(preview.length > 50 ? preview.substring(0, 50) + '…' : preview);
                html += \`
                    <div class="template-item">
                        <div class="template-info">
                            <span class="keyword">\${escapedKeyword}</span>
                            <span class="preview">\${escapedPreview}</span>
                        </div>
                        <button class="delete-btn" onclick="deleteTemplate('\${escapedKeyword.replace(/'/g, "\\\\'")}')">删除</button>
                    </div>
                \`;
            }
            container.innerHTML = html;
        }

        function deleteTemplate(keyword) {
            vscode.postMessage({ command: 'delete', keyword: keyword });
        }

        function cancel() {
            vscode.postMessage({ command: 'cancel' });
        }

        // 监听来自扩展的消息
        window.addEventListener('message', event => {
            const message = event.data;
            if (message.command === 'update') {
                renderTemplates(message.templates);
            }
        });

        // 初始模板数据
        const initialTemplates = ${safeTemplatesJson};
        renderTemplates(initialTemplates);
    </script>
</body>
</html>`;
}

/**
 * 补全提供者
 */
class CodeTemplateCompletionProvider implements vscode.CompletionItemProvider {
	constructor(private context: vscode.ExtensionContext) { }

	provideCompletionItems(
		document: vscode.TextDocument,
		position: vscode.Position
	): vscode.ProviderResult<vscode.CompletionItem[]> {
		if (document.languageId !== 'cpp') return [];

		const wordRange = document.getWordRangeAtPosition(position);
		if (!wordRange) return [];

		const currentWord = document.getText(wordRange);
		if (!currentWord) return [];

		const templates = this.context.globalState.get<Record<string, string>>(STORAGE_KEY, {});

		const completions: vscode.CompletionItem[] = [];
		for (const [keyword, snippet] of Object.entries(templates)) {
			if (keyword.startsWith(currentWord) && keyword !== currentWord) {
				const item = new vscode.CompletionItem(keyword, vscode.CompletionItemKind.Snippet);
				item.insertText = snippet;
				item.detail = snippet.split('\n')[0] + '…';
				item.documentation = snippet;
				completions.push(item);
			}
		}
		return completions;
	}
}

export function deactivate() { }