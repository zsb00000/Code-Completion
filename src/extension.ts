import * as vscode from 'vscode';
import * as path from 'path';

const STORAGE_KEY = 'cppCodeTemplates';

export function activate(context: vscode.ExtensionContext) {
	console.log('C++ Code Templates 已激活');

	const saveCommand = vscode.commands.registerCommand('code-completion.saveTemplate', () => {
		createTemplatePanel(context);
	});
	const listCommand = vscode.commands.registerCommand('code-completion.listTemplates', () => {
		createListTemplatePanel(context);
	});
	const deleteCommand = vscode.commands.registerCommand('code-completion.deleteTemplate', () => {
		deleteTemplatePanel(context);
	});
	const exportCommand = vscode.commands.registerCommand('code-completion.exportTemplates', () => {
		exportTemplates(context);
	});
	const importCommand = vscode.commands.registerCommand('code-completion.importTemplates', () => {
		importTemplates(context);
	});
	const editCommand = vscode.commands.registerCommand('code-completion.editTemplate', () => {
		editTemplatePanel(context);
	});

	const provider = new CodeTemplateCompletionProvider(context);
	const providerDisposable = vscode.languages.registerCompletionItemProvider(
		[
			{ language: 'cpp', scheme: 'file' },
			{ language: 'cpp', scheme: 'untitled' }
		],
		provider
	);

	context.subscriptions.push(
		saveCommand, listCommand, deleteCommand, exportCommand,
		importCommand, editCommand, providerDisposable
	);
}

// ==================== 面板创建函数 ====================
function createTemplatePanel(context: vscode.ExtensionContext, editKeyword?: string, editCode?: string) {
	const panel = vscode.window.createWebviewPanel(
		'cppTemplateSaver',
		editKeyword ? '编辑代码模板' : '保存代码模板',
		vscode.ViewColumn.One,
		{ enableScripts: true, retainContextWhenHidden: true }
	);

	panel.webview.html = getWebviewContent(editKeyword, editCode);

	panel.webview.onDidReceiveMessage(async message => {
		if (message.command === 'save') {
			const { keyword, code, originalKeyword } = message;
			if (!keyword || !code) {
				vscode.window.showErrorMessage('关键词和模板代码不能为空');
				return;
			}

			const templates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});

			if (originalKeyword && originalKeyword !== keyword && templates.hasOwnProperty(originalKeyword)) {
				delete templates[originalKeyword];
			}

			if (templates.hasOwnProperty(keyword) && (!originalKeyword || originalKeyword !== keyword)) {
				const overwrite = await vscode.window.showQuickPick(['是', '否'], {
					placeHolder: `关键词 "${keyword}" 已存在，是否覆盖？`
				});
				if (overwrite !== '是') {
					return;
				}
			}

			templates[keyword] = code;
			await context.globalState.update(STORAGE_KEY, templates);
			vscode.window.showInformationMessage(`模板已${editKeyword ? '更新' : '保存'}，关键词: ${keyword}`);
			panel.dispose();
		} else if (message.command === 'cancel') {
			panel.dispose();
		}
	}, undefined, context.subscriptions);
}

function createListTemplatePanel(context: vscode.ExtensionContext) {
	const templates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});
	if (Object.keys(templates).length === 0) {
		vscode.window.showInformationMessage('没有保存的模板');
		return;
	}

	const panel = vscode.window.createWebviewPanel(
		'cppTemplateList',
		'代码模板列表',
		vscode.ViewColumn.One,
		{ enableScripts: true, retainContextWhenHidden: true }
	);

	panel.webview.html = getListWebviewContent(templates);

	panel.webview.onDidReceiveMessage(async message => {
		if (message.command === 'view') {
			const code = message.code;
			vscode.workspace.openTextDocument({ content: code, language: 'cpp' }).then(doc => {
				vscode.window.showTextDocument(doc);
			});
		} else if (message.command === 'close') {
			panel.dispose();
		}
	}, undefined, context.subscriptions);
}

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
		{ enableScripts: true, retainContextWhenHidden: true }
	);

	panel.webview.html = getDeleteWebviewContent(templates);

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

function editTemplatePanel(context: vscode.ExtensionContext) {
	const templates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});
	const entries = Object.entries(templates);

	if (entries.length === 0) {
		vscode.window.showInformationMessage('没有保存的模板可编辑');
		return;
	}

	const items: vscode.QuickPickItem[] = entries.map(([keyword, code]) => {
		const firstLine = code.split('\n')[0].trim();
		const detail = firstLine.length > 50 ? firstLine.substring(0, 50) + '…' : firstLine;
		return { label: keyword, detail };
	});

	vscode.window.showQuickPick(items, { placeHolder: '选择一个要编辑的模板' }).then(selected => {
		if (selected) {
			const keyword = selected.label;
			const code = templates[keyword];
			createTemplatePanel(context, keyword, code);
		}
	});
}

// ==================== Webview HTML 生成 ====================
function getWebviewContent(editKeyword?: string, editCode?: string): string {
	const initialKeyword = editKeyword || '';
	const initialCode = editCode || '';
	return `<!DOCTYPE html>
<html lang="zh">
<head>
    <meta charset="UTF-8">
    <style>
        body { font-family: var(--vscode-font-family); padding: 20px; color: var(--vscode-editor-foreground); background-color: var(--vscode-editor-background); }
        .form-group { margin-bottom: 20px; }
        label { display: block; margin-bottom: 5px; font-weight: bold; }
        input, textarea { width: 100%; padding: 8px; box-sizing: border-box; background-color: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); }
        textarea { min-height: 300px; resize: vertical; }
        .button-group { display: flex; gap: 10px; justify-content: flex-end; }
        button { padding: 8px 16px; cursor: pointer; background-color: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 2px; }
        button:hover { background-color: var(--vscode-button-hoverBackground); }
        button.secondary { background-color: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
        button.secondary:hover { background-color: var(--vscode-button-secondaryHoverBackground); }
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
        <button onclick="save()">${editKeyword ? '更新' : '保存'}</button>
    </div>

    <script>
        const vscode = acquireVsCodeApi();
        const initialKeyword = ${JSON.stringify(initialKeyword)};
        const initialCode = ${JSON.stringify(initialCode)};
        const originalKeyword = initialKeyword;

        window.addEventListener('load', function() {
            document.getElementById('keyword').value = initialKeyword;
            document.getElementById('code').value = initialCode;
        });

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
                code: code,
                originalKeyword: originalKeyword
            });
        }

        function cancel() {
            vscode.postMessage({ command: 'cancel' });
        }
    </script>
</body>
</html>`;
}

function getListWebviewContent(templates: Record<string, string>): string {
	const templateList = Object.entries(templates).map(([keyword, code]) => ({ keyword, code }));
	const templateListJson = JSON.stringify(templateList).replace(/</g, '\\u003c');
	return `<!DOCTYPE html>
<html lang="zh">
<head>
    <meta charset="UTF-8">
    <style>
        body { font-family: var(--vscode-font-family); padding: 20px; color: var(--vscode-editor-foreground); background-color: var(--vscode-editor-background); }
        h2 { margin-top: 0; }
        .search-box { width: 100%; padding: 8px; margin-bottom: 15px; box-sizing: border-box; background-color: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); }
        #template-list { margin-bottom: 20px; }
        .template-item { display: flex; align-items: center; justify-content: space-between; padding: 12px; border: 1px solid var(--vscode-panel-border); margin-bottom: 8px; background-color: var(--vscode-input-background); border-radius: 3px; transition: background-color 0.2s; }
        .template-item:hover { background-color: var(--vscode-list-hoverBackground); }
        .template-info { display: flex; flex-direction: column; flex-grow: 1; margin-right: 10px; overflow: hidden; }
        .keyword { font-weight: bold; color: var(--vscode-symbolIcon-variableForeground); font-size: 1.1em; margin-bottom: 4px; }
        .preview { font-size: 0.9em; color: var(--vscode-descriptionForeground); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: var(--vscode-editor-font-family); }
        .button-group { display: flex; gap: 8px; }
        .action-btn { background-color: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 6px 12px; border-radius: 2px; cursor: pointer; font-size: 0.9em; }
        .action-btn:hover { background-color: var(--vscode-button-hoverBackground); }
        .view-btn { background-color: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
        .view-btn:hover { background-color: var(--vscode-button-secondaryHoverBackground); }
        .close-btn { background-color: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; padding: 8px 16px; border-radius: 2px; cursor: pointer; margin-top: 10px; }
        .close-btn:hover { background-color: var(--vscode-button-secondaryHoverBackground); }
        .empty-message { padding: 20px; text-align: center; color: var(--vscode-descriptionForeground); }
    </style>
</head>
<body>
    <h2>代码模板列表</h2>
    <input type="text" class="search-box" id="searchBox" placeholder="搜索模板关键词..." />
    <div id="template-list"></div>
    <button class="close-btn" id="closeBtn">关闭</button>

    <script>
        const vscode = acquireVsCodeApi();
        const templateList = ${templateListJson};

        // 预计算转义后的keyword到原始项的映射
        const escapedToItem = new Map();
        templateList.forEach(item => {
            const escapedKeyword = escapeHtml(item.keyword);
            escapedToItem.set(escapedKeyword, item);
        });

        function escapeHtml(text) {
            return text
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#039;');
        }

        function renderTemplates(filter = '') {
            const container = document.getElementById('template-list');
            if (!container) return;

            const filteredList = templateList.filter(item => 
                item.keyword.toLowerCase().includes(filter.toLowerCase())
            );

            if (filteredList.length === 0) {
                container.innerHTML = '<div class="empty-message">没有找到匹配的模板</div>';
                return;
            }

            let html = '';
            filteredList.forEach(item => {
                const firstLine = item.code.split('\\n')[0].trim() || '空代码';
                const preview = firstLine.length > 50 ? firstLine.substring(0, 50) + '…' : firstLine;
                const escapedKeyword = escapeHtml(item.keyword);
                const escapedPreview = escapeHtml(preview);
                html += \`
                    <div class="template-item" data-keyword="\${escapedKeyword}">
                        <div class="template-info">
                            <span class="keyword">\${escapedKeyword}</span>
                            <span class="preview">\${escapedPreview}</span>
                        </div>
                        <div class="button-group">
                            <button class="action-btn view-btn" data-action="view">查看</button>
                        </div>
                    </div>
                \`;
            });
            container.innerHTML = html;
        }

        // 事件委托处理按钮点击
        document.addEventListener('click', (e) => {
            const target = e.target;
            if (target.tagName !== 'BUTTON') return;
            const action = target.getAttribute('data-action');
            if (!action) return;

            const templateItem = target.closest('.template-item');
            if (!templateItem) return;

            const escapedKeyword = templateItem.getAttribute('data-keyword');
            const item = escapedToItem.get(escapedKeyword);
            if (!item) return;

            if (action === 'view') {
                vscode.postMessage({ command: 'view', code: item.code });
            } 
        });

        document.getElementById('searchBox').addEventListener('input', (e) => {
            renderTemplates(e.target.value);
        });

        document.getElementById('closeBtn').addEventListener('click', () => {
            vscode.postMessage({ command: 'close' });
        });

        renderTemplates();
    </script>
</body>
</html>`;
}

function getDeleteWebviewContent(templates: Record<string, string>): string {
	const templateList = Object.entries(templates).map(([keyword, code]) => ({ keyword, code }));
	const templateListJson = JSON.stringify(templateList).replace(/</g, '\\u003c');
	return `<!DOCTYPE html>
<html lang="zh">
<head>
    <meta charset="UTF-8">
    <style>
        body { font-family: var(--vscode-font-family); padding: 20px; color: var(--vscode-editor-foreground); background-color: var(--vscode-editor-background); }
        h2 { margin-top: 0; }
        .search-box { width: 100%; padding: 8px; margin-bottom: 15px; box-sizing: border-box; background-color: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border); }
        #template-list { margin-bottom: 20px; }
        .template-item { display: flex; align-items: center; justify-content: space-between; padding: 10px; border: 1px solid var(--vscode-panel-border); margin-bottom: 8px; background-color: var(--vscode-input-background); border-radius: 3px; }
        .template-info { display: flex; flex-direction: column; flex-grow: 1; margin-right: 10px; overflow: hidden; }
        .keyword { font-weight: bold; color: var(--vscode-symbolIcon-variableForeground); }
        .preview { font-size: 0.9em; color: var(--vscode-descriptionForeground); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: var(--vscode-editor-font-family); }
        .delete-btn { background-color: var(--vscode-errorForeground); color: white; border: none; padding: 6px 12px; border-radius: 2px; cursor: pointer; font-size: 0.9em; }
        .delete-btn:hover { filter: brightness(1.2); }
        .button-group { display: flex; justify-content: flex-end; margin-top: 20px; }
        button.secondary { background-color: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; padding: 8px 16px; border-radius: 2px; cursor: pointer; }
        button.secondary:hover { background-color: var(--vscode-button-secondaryHoverBackground); }
        .empty-message { padding: 20px; text-align: center; color: var(--vscode-descriptionForeground); }
    </style>
</head>
<body>
    <h2>删除代码模板</h2>
    <p>点击模板旁边的删除按钮即可移除该模板。</p>
    <input type="text" class="search-box" id="searchBox" placeholder="搜索模板关键词..." />
    <div id="template-list"></div>
    <div class="button-group">
        <button class="secondary" id="closeBtn">关闭</button>
    </div>

    <script>
        const vscode = acquireVsCodeApi();
        let templateList = ${templateListJson};

        const escapedToItem = new Map();
        function rebuildMap() {
            escapedToItem.clear();
            templateList.forEach(item => {
                const escapedKeyword = escapeHtml(item.keyword);
                escapedToItem.set(escapedKeyword, item);
            });
        }
        rebuildMap();

        function escapeHtml(text) {
            return text
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#039;');
        }

        function renderTemplates(filter = '') {
            const container = document.getElementById('template-list');
            if (!container) return;

            const filteredList = templateList.filter(item => 
                item.keyword.toLowerCase().includes(filter.toLowerCase())
            );

            if (filteredList.length === 0) {
                container.innerHTML = '<div class="empty-message">没有找到匹配的模板</div>';
                return;
            }

            let html = '';
            filteredList.forEach(item => {
                const firstLine = item.code.split('\\n')[0].trim() || '空代码';
                const preview = firstLine.length > 50 ? firstLine.substring(0, 50) + '…' : firstLine;
                const escapedKeyword = escapeHtml(item.keyword);
                const escapedPreview = escapeHtml(preview);
                html += \`
                    <div class="template-item" data-keyword="\${escapedKeyword}">
                        <div class="template-info">
                            <span class="keyword">\${escapedKeyword}</span>
                            <span class="preview">\${escapedPreview}</span>
                        </div>
                        <button class="delete-btn" data-action="delete">删除</button>
                    </div>
                \`;
            });
            container.innerHTML = html;
        }

        document.addEventListener('click', (e) => {
            const target = e.target;
            if (target.tagName !== 'BUTTON') return;
            const action = target.getAttribute('data-action');
            if (!action) return;

            const templateItem = target.closest('.template-item');
            if (!templateItem) return;

            const escapedKeyword = templateItem.getAttribute('data-keyword');
            const item = escapedToItem.get(escapedKeyword);
            if (!item) return;

            if (action === 'delete') {
                vscode.postMessage({ command: 'delete', keyword: item.keyword });
            }
        });

        document.getElementById('searchBox').addEventListener('input', (e) => {
            renderTemplates(e.target.value);
        });

        document.getElementById('closeBtn').addEventListener('click', () => {
            vscode.postMessage({ command: 'cancel' });
        });

        window.addEventListener('message', event => {
            const message = event.data;
            if (message.command === 'update') {
                const newTemplates = message.templates;
                templateList = Object.entries(newTemplates).map(([k, v]) => ({ keyword: k, code: v }));
                rebuildMap();
                renderTemplates(document.getElementById('searchBox').value);
            }
        });

        renderTemplates();
    </script>
</body>
</html>`;
}

// ==================== 导入导出 ====================
async function exportTemplates(context: vscode.ExtensionContext) {
	const templates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});
	if (Object.keys(templates).length === 0) {
		vscode.window.showWarningMessage('没有模板可导出');
		return;
	}

	const defaultUri = vscode.Uri.file(path.join(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '', 'cpp-templates.json'));
	const uri = await vscode.window.showSaveDialog({
		defaultUri,
		filters: { 'JSON': ['json'] },
		saveLabel: '导出模板'
	});

	if (uri) {
		try {
			const data = JSON.stringify(templates, null, 2);
			await vscode.workspace.fs.writeFile(uri, Buffer.from(data, 'utf8'));
			vscode.window.showInformationMessage(`模板已导出到: ${uri.fsPath}`);
		} catch (error) {
			vscode.window.showErrorMessage(`导出失败: ${error}`);
		}
	}
}

async function importTemplates(context: vscode.ExtensionContext) {
	const uri = await vscode.window.showOpenDialog({
		canSelectFiles: true,
		canSelectFolders: false,
		canSelectMany: false,
		filters: { 'JSON': ['json'] },
		openLabel: '导入模板'
	});

	if (uri && uri[0]) {
		try {
			const data = await vscode.workspace.fs.readFile(uri[0]);
			const importedTemplates = JSON.parse(data.toString());

			if (typeof importedTemplates !== 'object' || importedTemplates === null) {
				vscode.window.showErrorMessage('无效的模板文件格式');
				return;
			}

			const existingTemplates = context.globalState.get<Record<string, string>>(STORAGE_KEY, {});
			const newKeys = Object.keys(importedTemplates);
			const existingKeys = Object.keys(existingTemplates);
			const conflictKeys = newKeys.filter(key => existingKeys.includes(key));

			let mergeStrategy: string | undefined;

			if (conflictKeys.length > 0) {
				mergeStrategy = await vscode.window.showQuickPick([
					'覆盖现有模板',
					'跳过冲突模板',
					'取消导入'
				], {
					placeHolder: `发现 ${conflictKeys.length} 个冲突模板，如何处理？`
				});

				if (mergeStrategy === '取消导入' || !mergeStrategy) {
					return;
				}
			}

			let importedCount = 0;
			let skippedCount = 0;

			for (const [key, value] of Object.entries(importedTemplates)) {
				if (typeof value !== 'string') continue;

				if (existingKeys.includes(key)) {
					if (mergeStrategy === '覆盖现有模板') {
						existingTemplates[key] = value;
						importedCount++;
					} else {
						skippedCount++;
					}
				} else {
					existingTemplates[key] = value;
					importedCount++;
				}
			}

			await context.globalState.update(STORAGE_KEY, existingTemplates);
			let message = `成功导入 ${importedCount} 个模板`;
			if (skippedCount > 0) {
				message += `，跳过 ${skippedCount} 个冲突模板`;
			}
			vscode.window.showInformationMessage(message);
		} catch (error) {
			vscode.window.showErrorMessage(`导入失败: ${error}`);
		}
	}
}

// ==================== 补全提供者 ====================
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
			const item = new vscode.CompletionItem(keyword, vscode.CompletionItemKind.Snippet);
			item.insertText = snippet;
			const firstLine = snippet.split('\n')[0].trim();
			item.detail = firstLine.length > 50 ? firstLine.substring(0, 50) + '…' : firstLine;
			item.documentation = new vscode.MarkdownString().appendCodeblock(snippet, 'cpp');
			completions.push(item);
		}
		return completions;
	}
}

export function deactivate() { }